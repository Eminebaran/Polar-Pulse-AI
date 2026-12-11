// AIS izi içe aktarma: MarineTraffic dışa aktarma (MMSI, SHIPNAME, LAT, LON, SPEED, COURSE, TIMESTAMP)
// ve NOAA MarineCadastre (MMSI, BaseDateTime, LAT, LON, SOG, COG, VesselName) sütun düzenlerini tanır.
import { toXY } from './proj.js'

const PICK = {
  mmsi: ['mmsi'],
  name: ['shipname', 'ship_name', 'vesselname', 'vessel_name', 'name'],
  lat: ['lat', 'latitude'],
  lon: ['lon', 'lng', 'long', 'longitude'],
  sog: ['speed', 'sog'],
  cog: ['course', 'cog', 'heading'],
  ts: ['timestamp', 'basedatetime', 'time', 'datetime', 'date'],
}

function splitLine(line, sep) {
  const out = []; let cur = '', q = false
  for (const ch of line) {
    if (ch === '"') q = !q
    else if (ch === sep && !q) { out.push(cur); cur = '' }
    else cur += ch
  }
  out.push(cur)
  return out.map((x) => x.trim())
}

/**
 * CSV metnini gemi izlerine çevirir. offsetH: ilk kaydın simülasyondaki saati.
 * Dönüş: { ships: [...], warnings: [...] }
 */
export function parseAisCsv(text, { offsetH = 1, maxHours = 32 } = {}) {
  const lines = text.replace(/\r/g, '').split('\n').filter((l) => l.trim() && !l.startsWith('#'))
  if (lines.length < 2) throw new Error('CSV boş ya da başlık satırı yok.')
  const sep = (lines[0].match(/;/g) || []).length > (lines[0].match(/,/g) || []).length ? ';' : ','
  const head = splitLine(lines[0], sep).map((h) => h.toLowerCase().replace(/[^a-z_]/g, ''))
  const col = Object.fromEntries(Object.entries(PICK).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]))
  for (const k of ['mmsi', 'lat', 'lon', 'ts']) if (col[k] < 0) throw new Error(`"${PICK[k][0].toUpperCase()}" sütunu bulunamadı.`)
  const rows = []
  for (const line of lines.slice(1)) {
    const c = splitLine(line, sep)
    const lat = parseFloat(c[col.lat]), lon = parseFloat(c[col.lon]), ts = Date.parse(c[col.ts].replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(c[col.ts]) ? '' : 'Z'))
    if (!isFinite(lat) || !isFinite(lon) || !isFinite(ts)) continue
    rows.push({ mmsi: c[col.mmsi], name: col.name >= 0 ? c[col.name] : '', lat, lon, ts,
      sog: col.sog >= 0 ? parseFloat(c[col.sog]) : NaN, cog: col.cog >= 0 ? parseFloat(c[col.cog]) : NaN })
  }
  if (!rows.length) throw new Error('Geçerli konum satırı bulunamadı.')
  const warnings = []
  // MarineTraffic API'si hızı "knot × 10" verir
  const maxSog = Math.max(...rows.map((r) => (isFinite(r.sog) ? r.sog : 0)))
  const sogScale = maxSog > 40 ? 0.1 : 1
  if (sogScale !== 1) warnings.push('Hız sütunu knot×10 olarak yorumlandı (MarineTraffic API biçimi).')
  const t0 = Math.min(...rows.map((r) => r.ts))
  const byShip = new Map()
  for (const r of rows) { if (!byShip.has(r.mmsi)) byShip.set(r.mmsi, []); byShip.get(r.mmsi).push(r) }
  let cut = 0
  const ships = [...byShip.entries()].map(([mmsi, rs], i) => {
    rs.sort((a, b) => a.ts - b.ts)
    const track = rs.map((r) => ({ t: offsetH + (r.ts - t0) / 3.6e6, xy: toXY(r.lat, r.lon), lat: r.lat, lon: r.lon,
      sog: isFinite(r.sog) ? r.sog * sogScale : NaN, cog: isFinite(r.cog) ? r.cog : 0 }))
      .filter((q) => (q.t <= maxHours ? true : (cut++, false)))
    // Hız verisi yoksa ardışık konumlardan hesapla
    for (let k = 0; k < track.length; k++) {
      if (isFinite(track[k].sog)) continue
      const a = track[Math.max(0, k - 1)], b = track[Math.min(track.length - 1, k + 1)]
      const dt = b.t - a.t
      track[k].sog = dt > 0 ? Math.hypot(b.xy[0] - a.xy[0], b.xy[1] - a.xy[1]) / 1.852 / dt : 0
    }
    const name = rs.find((r) => r.name)?.name || `MMSI ${mmsi}`
    return { id: `ais${mmsi}`, name, mmsi, flag: '—', kind: 'AIS izi (içe aktarılan)', people: `${track.length} AIS kaydı`, kn: 0, start: track[0]?.t ?? 0, track, imported: true, key: i }
  }).filter((s) => s.track.length >= 2)
  if (cut) warnings.push(`${cut} kayıt ${maxHours} saatlik simülasyon süresini aştığı için alınmadı.`)
  if (!ships.length) throw new Error('En az iki konum kaydı olan gemi bulunamadı.')
  return { ships, warnings }
}
