// Canlı harita simülasyonu: deterministik zaman çizelgesi (1 dakikalık adımlar)
import coast from './coast.json' with { type: 'json' }
import routes from './routes.json' with { type: 'json' }
import { EVENTS, MAST_SPACING_KM, MODULE_RANGE_KM, PLACES, SAFE_KM, SHIPS, SIM_HOURS } from './data.js'
import { meteo, ocean, THRESH } from './met.js'
import { LAT0, LON0, toLL, toXY } from './proj.js'

export { LAT0, LON0, toXY, toLL }

export const RINGS = coast.rings.map((r) => r.map(([lon, lat]) => toXY(lat, lon)))

// ---- Kıyı mesafesi için ızgara indeksi
const CELL = 5
const grid = new Map()
for (const ring of RINGS) {
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length]
    const x0 = Math.floor(Math.min(a[0], b[0]) / CELL), x1 = Math.floor(Math.max(a[0], b[0]) / CELL)
    const y0 = Math.floor(Math.min(a[1], b[1]) / CELL), y1 = Math.floor(Math.max(a[1], b[1]) / CELL)
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const k = gx + ',' + gy
      if (!grid.has(k)) grid.set(k, [])
      grid.get(k).push([a, b])
    }
  }
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1]
  const L = dx * dx + dy * dy
  let t = L ? ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L : 0
  t = Math.max(0, Math.min(1, t))
  const qx = a[0] + t * dx, qy = a[1] + t * dy
  return [Math.hypot(p[0] - qx, p[1] - qy), qx, qy]
}
/** Kıyıya en yakın mesafe (km) ve en yakın kıyı noktası. */
export function nearestShore(p, maxKm = 60) {
  const gx = Math.floor(p[0] / CELL), gy = Math.floor(p[1] / CELL)
  let best = [Infinity, 0, 0]
  for (let r = 0; r <= Math.ceil(maxKm / CELL); r++) {
    for (let ix = gx - r; ix <= gx + r; ix++) for (let iy = gy - r; iy <= gy + r; iy++) {
      if (Math.max(Math.abs(ix - gx), Math.abs(iy - gy)) !== r) continue
      const segs = grid.get(ix + ',' + iy)
      if (!segs) continue
      for (const [a, b] of segs) {
        const d = segDist(p, a, b)
        if (d[0] < best[0]) best = d
      }
    }
    if (best[0] <= r * CELL) break
  }
  return { km: best[0], at: [best[1], best[2]] }
}
export function onLand(p) {
  let inside = false
  for (const ring of RINGS) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j]
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
    }
  }
  return inside
}

const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Olay konumu: deniz olayları en yakın açık denize (kıyıdan ≥0,6 km), kara olayları kıyı çizgisine oturur. */
export function placeEvent(ev) {
  const p = toXY(ev.lat, ev.lon)
  if (ev.exact) return p
  if (ev.land) return onLand(p) ? p : nearestShore(p).at
  if (!onLand(p) && nearestShore(p).km >= 0.6) return p
  for (let r = 0.5; r < 30; r += 0.5) {
    for (let a = 0; a < 24; a++) {
      const q = [p[0] + r * Math.cos((a * Math.PI) / 12), p[1] + r * Math.sin((a * Math.PI) / 12)]
      if (!onLand(q) && nearestShore(q).km >= 0.6) return q
    }
  }
  return p
}
export const KN = 1.852
export const DTH = 1 / 60 // saat

// Kıyı direkleri: rotalar boyunca, kıyının rotaya 15 km'den yakın olduğu yerlerde,
// birbirinden en az MAST_SPACING_KM uzakta, kıyı çizgisi üzerine otomatik yerleşir.
function placeMasts() {
  const samples = []
  for (const id of Object.keys(routes)) {
    const r = routes[id].map(([lat, lon]) => toXY(lat, lon))
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1], b = r[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)
      for (let k = 0; k <= n; k++) samples.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    }
  }
  const out = []
  for (const p of samples) {
    const ns = nearestShore(p, 20)
    if (!(ns.km <= 15)) continue
    if (out.some((m) => Math.hypot(m.xy[0] - ns.at[0], m.xy[1] - ns.at[1]) < MAST_SPACING_KM)) continue
    out.push({ xy: ns.at })
  }
  const used = new Map()
  return out.map((m, i) => {
    let best = null
    for (const pl of PLACES) {
      const q = toXY(pl.lat, pl.lon), d = Math.hypot(q[0] - m.xy[0], q[1] - m.xy[1])
      if (d < 35 && (!best || d < best.d)) best = { d, name: pl.name }
    }
    let name = best ? best.name.replace(/ \(.*\)$/, '') + ' direği' : `Kıyı direği ${i + 1}`
    const n = (used.get(name) || 0) + 1
    used.set(name, n)
    if (n > 1) name += ` ${n}`
    const [lat, lon] = toLL(m.xy[0], m.xy[1])
    return { id: `d${i + 1}`, name, xy: m.xy, lat, lon }
  })
}
const modules = placeMasts()
export const MODS = modules
const mastsInRange = (p) => modules.filter((m) => dist(m.xy, p) <= MODULE_RANGE_KM)
const moduleNear = (p) => {
  let best = null
  for (const m of modules) { const d = dist(m.xy, p); if (d <= MODULE_RANGE_KM && (!best || d < best.d)) best = { d, m } }
  return best ? best.m : null
}

function prepShip(s) {
  const pts = (routes[s.id] || []).map(([lat, lon, dwell]) => ({ xy: toXY(lat, lon), dwell: dwell || 0 }))
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1].xy, pts[i].xy))
  return { ...s, pts, cum, length: cum[cum.length - 1] }
}
function posAt(sh, s) {
  const { pts, cum } = sh
  if (s >= sh.length) {
    const a = pts[pts.length - 2].xy, b = pts[pts.length - 1].xy
    return { xy: b, hdg: Math.atan2(b[0] - a[0], b[1] - a[1]), seg: pts.length - 2 }
  }
  let i = 1
  while (i < cum.length - 1 && cum[i] < s) i++
  const a = pts[i - 1].xy, b = pts[i].xy
  const f = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1)
  return { xy: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], hdg: Math.atan2(b[0] - a[0], b[1] - a[1]), seg: i - 1 }
}

export const STATUS = { waiting: 'Henüz yola çıkmadı', sailing: 'Seyirde', slow: 'Uyarı nedeniyle yavaş', dwell: 'Ziyarette (demirli)', arrived: 'Vardı' }

/** Tüm simülasyonu bir kez hesaplar; arayüz sadece zamana göre okur. */
export function simulate(extraEvents = []) {
  const ships = SHIPS.map(prepShip)
  const steps = Math.round(SIM_HOURS / DTH)
  const nameOf = (id) => ships.find((s) => s.id === id)?.name ?? modules.find((m) => m.id === id)?.name ?? id
  const pins = []
  const frames = []
  const crumbs = []
  const lastProx = new Map()
  const st = ships.map((s) => ({ s: 0, dwellLeft: 0, nextWp: 1, done: false }))
  const pending = [...EVENTS, ...extraEvents].sort((a, b) => a.t - b.t)

  const makePin = (ev, t, shipPos) => {
    const xy = placeEvent(ev)
    const byShip = ships.findIndex((s) => s.id === ev.by)
    const byXY = byShip >= 0 ? shipPos[byShip] : modules.find((m) => m.id === ev.by)?.xy ?? xy
    const byConnected = byShip < 0 || !!moduleNear(byXY)
    const deliveries = []
    ships.forEach((s, i) => {
      if (i === byShip) return
      const p = shipPos[i]
      let via, delay
      if (ev.ship === s.id) { via = 'Kıyı direğinden doğrudan uyarı (VHF/LoRa)'; delay = 0.5 / 60 }
      else if (dist(p, byXY) <= 40) { via = 'Gemiden gemiye (AIS/VHF, 40 km)'; delay = 1 / 60 }
      else if (byConnected && moduleNear(p)) { via = `Kıyı direği ağı (${moduleNear(p).name})`; delay = 3 / 60 }
      else { via = 'Uydu (Iridium)'; delay = 10 / 60 }
      deliveries.push({ ship: s.id, name: s.name, via, at: t + delay })
    })
    const pin = { id: pins.length, ...ev, t: ev.live || ev.simulated ? ev.t : t, xy, byName: nameOf(ev.by), byKind: byShip >= 0 ? 'ship' : 'module', deliveries }
    pins.push(pin)
    return pin
  }

  // Direk ölçüm serileri (10 dakikada bir)
  const series = Object.fromEntries(modules.map((m) => [m.id, []]))
  const lastAlert = []
  const recentAlert = (kind, xy, t, km, hours) => lastAlert.some((a) => a.kind === kind && t - a.t < hours && dist(a.xy, xy) < km)
  const noise = (i, k, j) => { const x = Math.sin(i * 127.1 + k * 311.7 + j * 74.7) * 43758.5453; return x - Math.floor(x) - 0.5 }

  for (let k = 0; k <= steps; k++) {
    const t = k * DTH
    const cur = ships.map((sh, i) => posAt(sh, st[i].s))
    const shipPos = cur.map((c) => c.xy)

    while (pending.length && pending[0].t <= t + 1e-9) makePin(pending.shift(), t, shipPos)

    if (k % 10 === 0) {
      modules.forEach((m, mi) => {
        const me = meteo(m.xy, t)
        const oc = ocean(m.xy, t, me.wind)
        const r = { t, wind: me.wind + noise(mi, k, 1) * 1.5, windDir: me.windDir, pressure: me.pressure + noise(mi, k, 2) * 0.3,
          airTemp: me.airTemp + noise(mi, k, 3) * 0.3, visibility: me.visibility, current: Math.max(0, oc.current + noise(mi, k, 4) * 0.1),
          currentDir: oc.currentDir, waveH: Math.max(0.1, oc.waveH + noise(mi, k, 5) * 0.1), seaLevel: oc.seaLevel, waterTemp: oc.waterTemp }
        const ser = series[m.id]
        ser.push(r)
        const r3 = ser.length > 18 ? ser[ser.length - 19] : null
        const drop = r3 ? r3.pressure - r.pressure : 0
        const ll = toLL(m.xy[0], m.xy[1])
        const base = { by: m.id, lat: ll[0], lon: ll[1], exact: true, auto: true, sensor: true }
        const fire = (kind, km, hours, ev) => {
          if (recentAlert(kind, m.xy, t, km, hours)) return
          lastAlert.push({ kind, xy: m.xy, t })
          makePin({ ...base, ...ev }, t, shipPos)
        }
        if (r.wind >= THRESH.wind) fire('wind', 170, 10, { cat: 'weather', icon: '💨', title: 'Kuvvetli rüzgâr', ttl: 5,
          detail: `${m.name} ölçtü: rüzgâr ${Math.round(r.wind)} knot (${Math.round(r.windDir)}° yönünden), dalga ${r.waveH.toFixed(1)} m, basınç ${r.pressure.toFixed(0)} hPa.`,
          advice: 'Dar geçişlerden ve çıkarma (zodiac) operasyonlarından kaçının; hızı düşürün.', effect: { radiusKm: 25, slowKn: 8 }, reading: r })
        if (drop >= THRESH.pDrop3h) fire('pressure', 2000, 24, { cat: 'weather', icon: '🌀', title: 'Basınç hızla düşüyor: fırtına yaklaşıyor', ttl: 12,
          detail: `${m.name}: basınç son 3 saatte ${drop.toFixed(1)} hPa düştü (${r.pressure.toFixed(0)} hPa). Kuzeybatıdan bir cephe yaklaşıyor; rüzgârın önümüzdeki saatlerde 30 knot üzerine çıkması bekleniyor.`,
          advice: 'Açık denize çıkacak ya da Drake Geçidi\'ne dönecek gemiler kalkışı ertelesin; korunaklı koylara yönelin.', effect: null, reading: r })
        if (r.visibility < THRESH.visibility) fire('fog', 60, 4, { cat: 'weather', icon: '🌫️', title: `Sis: görüş ${Math.round(r.visibility * 1000)} m`, ttl: 4,
          detail: `${m.name}: görüş mesafesi ${Math.round(r.visibility * 1000)} m'ye düştü, rüzgâr ${Math.round(r.wind)} knot.`,
          advice: 'Hızı 6 knot\'a düşürün, radar gözcüsü ve ses işareti kullanın.', effect: { radiusKm: 18, slowKn: 6 }, reading: r })
        if (r.current >= THRESH.current) fire('current', 40, 24, { cat: 'danger', icon: '🌊', title: 'Güçlü gelgit akıntısı', ttl: 3,
          detail: `${m.name} su altı sensörü: akıntı ${r.current.toFixed(1)} knot (${Math.round(r.currentDir)}° yönüne), su seviyesi ${r.seaLevel >= 0 ? '+' : ''}${r.seaLevel.toFixed(2)} m.`,
          advice: 'Dar geçişi akıntı zayıflayana kadar (≈1–2 saat) erteleyin ya da akıntıyla aynı yönde geçin.', effect: null, reading: r })
      })
    }

    const frame = []
    ships.forEach((sh, i) => {
      const S = st[i]
      const p = cur[i]
      let status = 'sailing', kn = sh.kn
      if (t < sh.start) status = 'waiting'
      else if (S.done) status = 'arrived'
      else if (S.dwellLeft > 0) { status = 'dwell'; S.dwellLeft -= DTH }
      else {
        let slowBy = null
        for (const pin of pins) {
          if (!pin.effect || t > pin.t + pin.ttl) continue
          const got = pin.by === sh.id || pin.deliveries.some((d) => d.ship === sh.id && d.at <= t)
          if (got && dist(pin.xy, p.xy) <= pin.effect.radiusKm && pin.effect.slowKn < kn) { kn = pin.effect.slowKn; slowBy = pin.id }
        }
        if (slowBy != null) status = 'slow'
        const before = S.s
        S.s = Math.min(sh.length, S.s + kn * KN * DTH)
        // ara noktaya varınca bekleme
        while (S.nextWp < sh.pts.length && sh.cum[S.nextWp] <= S.s) {
          if (sh.cum[S.nextWp] > before && sh.pts[S.nextWp].dwell) { S.s = sh.cum[S.nextWp]; S.dwellLeft = sh.pts[S.nextWp].dwell }
          S.nextWp++
          if (S.dwellLeft > 0) break
        }
        if (S.s >= sh.length) S.done = true
      }
      const pos = posAt(sh, S.s)
      const shore = nearestShore(pos.xy)
      const mod = status !== 'waiting' ? moduleNear(pos.xy) : null
      frame.push({ x: pos.xy[0], y: pos.xy[1], hdg: pos.hdg, status, kn: status === 'sailing' || status === 'slow' ? kn : 0,
        shoreKm: shore.km, shoreAt: shore.at, module: mod?.id ?? null,
        links: status !== 'waiting' && status !== 'arrived' ? mastsInRange(pos.xy).map((m) => m.id) : [] })

      // Modül ölçümü → kıyı mesafe haritası + karaya yakınlık uyarısı
      if (mod && status !== 'arrived') {
        if (k % 10 === 0) crumbs.push({ t, ship: sh.id, x: pos.xy[0], y: pos.xy[1], d: shore.km })
        const key = sh.id + mod.id
        if (shore.km < SAFE_KM.danger && (lastProx.get(key) ?? -99) < t - 3) {
          lastProx.set(key, t)
          const ll = toLL(pos.xy[0], pos.xy[1])
          makePin({ cat: 'danger', icon: '⚓', title: `Karaya çok yakın: ${sh.name}`, by: mod.id, lat: ll[0], lon: ll[1], ttl: 1.5, auto: true, exact: true,
            detail: `${mod.name}, AIS konumu ve kıyı haritasıyla ${sh.name} gemisinin karaya ${Math.round(shore.km * 1000)} m mesafede olduğunu ölçtü (güvenli mesafe: ${SAFE_KM.caution * 1000} m).`,
            advice: 'Gemiye otomatik uyarı gönderildi: rotayı açığa kaydırın, hızı düşürün.', effect: null, ship: sh.id }, t,
          ships.map((_, j) => (j === i ? pos.xy : shipPos[j])))
        }
      }
    })
    frames.push(frame)
  }
  pins.sort((a, b) => a.t - b.t || a.id - b.id)
  return { ships, frames, pins, crumbs, modules, series, steps, hours: SIM_HOURS }
}
