// Küresel geometri yardımcıları (km, derece)
export const R_KM = 6371.0
const rad = (d) => (d * Math.PI) / 180
const deg = (r) => (r * 180) / Math.PI

export function distKm(a, b) {
  const [la1, lo1, la2, lo2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])]
  const h = Math.sin((la2 - la1) / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin((lo2 - lo1) / 2) ** 2
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)))
}

export function gcInterp(a, b, f) {
  const [la1, lo1, la2, lo2] = [rad(a[0]), rad(a[1]), rad(b[0]), rad(b[1])]
  const d = distKm(a, b) / R_KM
  if (d === 0) return [a[0], a[1]]
  const A = Math.sin((1 - f) * d) / Math.sin(d)
  const B = Math.sin(f * d) / Math.sin(d)
  const x = A * Math.cos(la1) * Math.cos(lo1) + B * Math.cos(la2) * Math.cos(lo2)
  const y = A * Math.cos(la1) * Math.sin(lo1) + B * Math.cos(la2) * Math.sin(lo2)
  const z = A * Math.sin(la1) + B * Math.sin(la2)
  return [deg(Math.atan2(z, Math.sqrt(x * x + y * y))), deg(Math.atan2(y, x))]
}

/** Noktayı doğuya dx km, kuzeye dy km kaydır (küçük adımlar için yeterli). */
export function offsetKm(p, dx, dy) {
  const lat = p[0] + dy / 111.2
  const c = Math.max(0.05, Math.cos(rad((p[0] + lat) / 2)))
  let lon = p[1] + dx / (111.32 * c)
  lon = ((lon + 540) % 360) - 180
  return [Math.max(-89.9, Math.min(89.9, lat)), lon]
}

/** Ara noktalar üzerinden büyük daire polyline'ı + kümülatif mesafe. */
export function buildPolyline(waypoints, stepKm = 25) {
  const pts = [waypoints[0]]
  for (let i = 1; i < waypoints.length; i++) {
    const a = waypoints[i - 1], b = waypoints[i]
    const n = Math.max(1, Math.ceil(distKm(a, b) / stepKm))
    for (let k = 1; k <= n; k++) pts.push(gcInterp(a, b, k / n))
  }
  const cum = [0]
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + distKm(pts[i - 1], pts[i]))
  return { pts, cum, length: cum[cum.length - 1] }
}

export function pointAt(poly, s) {
  const { pts, cum, length } = poly
  if (s <= 0) return pts[0]
  if (s >= length) return pts[pts.length - 1]
  let lo = 0, hi = cum.length - 1
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1
    if (cum[m] <= s) lo = m
    else hi = m
  }
  const f = (s - cum[lo]) / (cum[hi] - cum[lo] || 1)
  return [pts[lo][0] + (pts[hi][0] - pts[lo][0]) * f, pts[lo][1] + (pts[hi][1] - pts[lo][1]) * f]
}

// ---- Tekrarlanabilir rastgelelik
export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Girdilerin karma değeri → [0,1). Aynı girdiler her senaryoda aynı sonucu verir. */
export function hrand(...xs) {
  let h = 2166136261 >>> 0
  for (const x of xs) {
    h ^= x | 0
    h = Math.imul(h, 16777619)
    h ^= h >>> 13
    h = Math.imul(h, 0x5bd1e995)
    h ^= h >>> 15
  }
  return (h >>> 0) / 4294967296
}

export function gauss(r1, r2) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, r1))) * Math.cos(2 * Math.PI * r2)
}
