// Antarktika Yarımadası bölgesinin kıyı çizgisini Natural Earth 10m verisinden kırpar.
// Çalıştır: node scripts/build_coast.mjs  → src/sim2/coast.json
import { readFileSync, writeFileSync } from 'node:fs'
import { feature } from 'topojson-client'

const BBOX = { w: -71.5, e: -55.0, s: -68.8, n: -60.3 }
const topo = JSON.parse(readFileSync(new URL('../node_modules/world-atlas/land-10m.json', import.meta.url)))
const land = feature(topo, topo.objects.land)

function clipEdge(ring, inside, inter) {
  const out = []
  for (let i = 0; i < ring.length; i++) {
    const cur = ring[i], prev = ring[(i + ring.length - 1) % ring.length]
    const ci = inside(cur), pi = inside(prev)
    if (ci) { if (!pi) out.push(inter(prev, cur)); out.push(cur) }
    else if (pi) out.push(inter(prev, cur))
  }
  return out
}
const lerpX = (a, b, x) => [x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]
const lerpY = (a, b, y) => [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y]
function clip(ring) {
  let r = ring.slice(0, -1)
  r = clipEdge(r, (p) => p[0] >= BBOX.w, (a, b) => lerpX(a, b, BBOX.w)); if (!r.length) return null
  r = clipEdge(r, (p) => p[0] <= BBOX.e, (a, b) => lerpX(a, b, BBOX.e)); if (!r.length) return null
  r = clipEdge(r, (p) => p[1] >= BBOX.s, (a, b) => lerpY(a, b, BBOX.s)); if (!r.length) return null
  r = clipEdge(r, (p) => p[1] <= BBOX.n, (a, b) => lerpY(a, b, BBOX.n)); if (!r.length) return null
  return r
}
const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.32 * Math.cos(a[1] * Math.PI / 180), (a[1] - b[1]) * 110.57)
function simplify(r, tol = 0.25) {
  const out = [r[0]]
  for (const p of r.slice(1)) if (km(out[out.length - 1], p) >= tol) out.push(p)
  return out
}
const rings = []
for (const f of land.features) {
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates
  for (const poly of polys) {
    const outer = poly[0]
    // Antarktika halkası kutuptan geçer: önce bölgeyle kesişip kesişmediğine bak
    if (!outer.some(([x, y]) => x > BBOX.w - 2 && x < BBOX.e + 2 && y < BBOX.n + 2 && y > BBOX.s - 2)) continue
    const c = clip(outer)
    if (!c || c.length < 3) continue
    const s = simplify(c)
    if (s.length >= 3) rings.push(s.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]))
  }
}
writeFileSync(new URL('../src/sim2/coast.json', import.meta.url), JSON.stringify({ bbox: BBOX, source: 'Natural Earth 10m (world-atlas)', rings }))
console.log('halka', rings.length, 'nokta', rings.reduce((a, r) => a + r.length, 0))
