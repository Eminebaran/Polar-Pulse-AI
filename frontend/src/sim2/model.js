// Canlı harita simülasyonu: deterministik zaman çizelgesi (1 dakikalık adımlar)
import coast from './coast.json' with { type: 'json' }
import routes from './routes.json' with { type: 'json' }
import { EVENTS, MAST_SPACING_KM, MODULE_RANGE_KM, PLACES, SAFE_KM, SHIPS, SIM_HOURS } from './data.js'
import { meteo, ocean, THRESH } from './met.js'
import { LAT0, LON0, toLL, toXY } from './proj.js'
import { PROTECTED, RULES, STATIONS, inArea } from './refs.js'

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

// Kıyı direkleri. Önce rotaya yakın mevcut COMNAP istasyonları seçilir (enerji, personel, bakım hazır),
// kalan boşluklar istasyonsuz kıyı noktalarıyla doldurulur. Hepsi birbirinden en az MAST_SPACING_KM uzakta
// ve hiçbir ASPA'nın (özel korunan alan) içinde değildir.
const STATION_REACH_KM = 25
const TR_NAMES = { 'Turkish Scientific Research Camp': 'Türk Bilim Kampı' }
function routeSamples() {
  const samples = []
  for (const id of Object.keys(routes)) {
    const r = routes[id].map(([lat, lon]) => toXY(lat, lon))
    for (let i = 1; i < r.length; i++) {
      const a = r[i - 1], b = r[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3)
      for (let k = 0; k <= n; k++) samples.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n])
    }
  }
  return samples
}
const inAspa = (p) => PROTECTED.some((a) => a.kind === 'ASPA' && inArea(a, p, 0.3))
function placeMasts() {
  const samples = routeSamples()
  const toRoute = (p) => samples.reduce((m, q) => Math.min(m, dist(p, q)), Infinity)
  const out = []
  const farEnough = (xy) => !out.some((m) => dist(m.xy, xy) < MAST_SPACING_KM)
  // 1) İstasyon direkleri: rotaya yakın olan önce; yıl boyu açık istasyonlar küçük bir öncelik alır
  const cands = STATIONS.filter((s) => s.type !== 'Sığınak')
    .map((s) => ({ s, d: toRoute(s.xy) }))
    .filter((c) => c.d <= STATION_REACH_KM)
    .sort((a, b) => (a.d - (a.s.yearRound ? 5 : 0)) - (b.d - (b.s.yearRound ? 5 : 0)))
  for (const { s } of cands) {
    const sh = nearestShore(s.xy, 10)
    const xy = sh.km < 3 ? sh.at : s.xy // istasyon kıyıdaysa direk kıyı çizgisine, iskele yanına
    if (inAspa(xy) || !farEnough(xy)) continue
    out.push({ xy, host: s })
  }
  // 2) Boşluk dolduran bağımsız direkler
  for (const p of samples) {
    const ns = nearestShore(p, 20)
    if (!(ns.km <= 15) || inAspa(ns.at) || !farEnough(ns.at)) continue
    out.push({ xy: ns.at, host: null })
  }
  const used = new Map()
  return out.map((m, i) => {
    let name
    if (m.host) name = (TR_NAMES[m.host.name] ?? m.host.name).replace(/ (Antarctic )?(Base|Station|Antarctic Station)$/i, '') + ' direği'
    else {
      let best = null
      for (const pl of PLACES) {
        const q = toXY(pl.lat, pl.lon), d = Math.hypot(q[0] - m.xy[0], q[1] - m.xy[1])
        if (d < 35 && (!best || d < best.d)) best = { d, name: pl.name }
      }
      name = best ? best.name.replace(/ \(.*\)$/, '') + ' direği' : `Kıyı direği ${i + 1}`
    }
    const n = (used.get(name) || 0) + 1
    used.set(name, n)
    if (n > 1) name += ` ${n}`
    const [lat, lon] = toLL(m.xy[0], m.xy[1])
    const areas = PROTECTED.filter((a) => inArea(a, m.xy)).map((a) => a.code)
    return { id: `d${i + 1}`, name, xy: m.xy, lat, lon, host: m.host, areas }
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
  const pts = s.track ? s.track.map((q) => ({ xy: q.xy, dwell: 0 })) : (routes[s.id] || []).map(([lat, lon, dwell]) => ({ xy: toXY(lat, lon), dwell: dwell || 0 }))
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

/** AIS izi: zamana göre konum (doğrusal ara değerleme). */
function trackAt(sh, t) {
  const tr = sh.track
  if (t <= tr[0].t) return { ...tr[0], hdg: (tr[0].cog * Math.PI) / 180, phase: 'before' }
  if (t >= tr[tr.length - 1].t) { const q = tr[tr.length - 1]; return { ...q, hdg: (q.cog * Math.PI) / 180, phase: 'after' } }
  let i = 1
  while (tr[i].t < t) i++
  const a = tr[i - 1], b = tr[i], f = (t - a.t) / (b.t - a.t || 1)
  const xy = [a.xy[0] + (b.xy[0] - a.xy[0]) * f, a.xy[1] + (b.xy[1] - a.xy[1]) * f]
  const moved = Math.hypot(b.xy[0] - a.xy[0], b.xy[1] - a.xy[1]) > 0.05
  const hdg = moved ? Math.atan2(b.xy[0] - a.xy[0], b.xy[1] - a.xy[1]) : (a.cog * Math.PI) / 180
  return { xy, sog: a.sog + (b.sog - a.sog) * f, hdg, phase: 'on' }
}
/** AIS raporlama aralığı (ITU-R M.1371, A sınıfı, rota değiştirmeyen gemi). */
export function aisInterval(status, kn) {
  if (status === 'dwell' || status === 'arrived' || status === 'waiting') return '3 dk (demirli)'
  if (kn <= 14) return '10 sn'
  if (kn <= 23) return '6 sn'
  return '2 sn'
}
export const NAV_STATUS = { sailing: '0 · Makineyle seyirde', slow: '0 · Makineyle seyirde', dwell: '1 · Demirli', arrived: '5 · Bağlı / vardı', waiting: '5 · Limanda' }

export const STATUS = { waiting: 'Henüz yola çıkmadı', sailing: 'Seyirde', slow: 'Uyarı nedeniyle yavaş', dwell: 'Ziyarette (demirli)', arrived: 'Vardı' }

/** Tüm simülasyonu bir kez hesaplar; arayüz sadece zamana göre okur. */
export function simulate(extraEvents = [], aisShips = []) {
  const ships = [...SHIPS, ...aisShips].map(prepShip)
  const areaSeen = new Set()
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
    if (ev.cat === 'rule') {
      // Koruma alanı bildirimi yalnızca o gemiye gider: direk menzildeyse direkten, değilse gemideki yerel alan haritasından
      const i = ships.findIndex((s) => s.id === ev.ship)
      const m = moduleNear(shipPos[i])
      deliveries.push({ ship: ev.ship, name: ships[i].name, via: m ? `Kıyı direği (${m.name})` : 'Gemideki yerel koruma alanı haritası (bağlantı gerekmez)', at: t })
    }
    else ships.forEach((s, i) => {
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
    const cur = ships.map((sh, i) => (sh.track ? trackAt(sh, t) : posAt(sh, st[i].s)))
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
      let tk = null
      if (sh.track) {
        tk = trackAt(sh, t)
        kn = Math.round(tk.sog * 10) / 10
        status = tk.phase === 'before' ? 'waiting' : tk.phase === 'after' ? 'arrived' : tk.sog < 0.5 ? 'dwell' : 'sailing'
      } else if (t < sh.start) status = 'waiting'
      if (tk) { /* AIS izi oynatılıyor: hareket kaydedilmiş veriden gelir */ }
      else if (t < sh.start) { /* bekliyor */ }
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
      const pos = tk ? { xy: tk.xy, hdg: tk.hdg } : posAt(sh, S.s)
      const shore = nearestShore(pos.xy)
      const mod = status !== 'waiting' ? moduleNear(pos.xy) : null
      const cog = ((pos.hdg * 180) / Math.PI + 360) % 360
      frame.push({ x: pos.xy[0], y: pos.xy[1], hdg: pos.hdg, cog, status, kn: status === 'sailing' || status === 'slow' ? kn : 0,
        shoreKm: shore.km, shoreAt: shore.at, module: mod?.id ?? null,
        links: status !== 'waiting' && status !== 'arrived' ? mastsInRange(pos.xy).map((m) => m.id) : [] })

      // Koruma alanına giriş / yaklaşma (gemi başına alan başına bir kez)
      if (status === 'sailing' || status === 'slow' || status === 'dwell') {
        for (const a of PROTECTED) {
          if (!a.alert) continue
          const key = sh.id + a.id
          if (areaSeen.has(key) || !inArea(a, pos.xy, a.kind === 'ASPA' ? 0.5 : 0)) continue
          areaSeen.add(key)
          const ll = toLL(pos.xy[0], pos.xy[1])
          const rule = RULES[a.kind]
          makePin({ cat: 'rule', icon: a.kind === 'ASPA' ? '⛔' : '🛡️', title: `${a.code}: ${a.name}`, by: mod?.id ?? sh.id, ship: sh.id,
            lat: ll[0], lon: ll[1], exact: true, auto: true, ttl: 1.5, area: a.id,
            detail: `${sh.name} ${rule.label.toLowerCase()} sınırına geldi. ${a.why}`,
            advice: a.kind === 'ASPA' ? `${rule.entry} Rota alanın dışından devam etmeli.` : `${rule.entry} Gemi bilgilendirildi.`,
            effect: null }, t, ships.map((_, j) => (j === i ? pos.xy : shipPos[j])))
        }
      }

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
  return { ships, frames, pins, crumbs, modules, series, steps, hours: SIM_HOURS, stations: STATIONS, areas: PROTECTED }
}
