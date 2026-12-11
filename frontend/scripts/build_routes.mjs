// Gemi duraklarını kıyıdan güvenli mesafede kalan deniz rotalarına çevirir (A* + görüş hattı kısaltma).
// Çalıştır: node scripts/build_routes.mjs  → src/sim2/routes.json
import { writeFileSync } from 'node:fs'
import { SHIPS } from '../src/sim2/data.js'
import { nearestShore, onLand, toLL, toXY } from '../src/sim2/model.js'

const RES = 1.0 // km
const CLEAR = 1.0 // km: rota boyunca en az bu kadar uzak dur
const cache = new Map()
function clearance(ix, iy) {
  const k = ix * 100000 + iy
  let v = cache.get(k)
  if (v === undefined) {
    const p = [ix * RES, iy * RES]
    v = onLand(p) ? -1 : nearestShore(p, 30).km
    cache.set(k, v)
  }
  return v
}
const okCell = (ix, iy, minC) => clearance(ix, iy) >= minC

function snap(p, minC) {
  const ix = Math.round(p[0] / RES), iy = Math.round(p[1] / RES)
  for (let r = 0; r < 40; r++) {
    let best = null
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue
      if (okCell(ix + dx, iy + dy, minC)) { const d = Math.hypot(dx, dy); if (!best || d < best.d) best = { d, c: [ix + dx, iy + dy] } }
    }
    if (best) return best.c
  }
  throw new Error('su hücresi bulunamadı ' + p)
}

function astar(a, b, minEnd) {
  const key = (c) => c[0] * 100000 + c[1]
  const open = new Map(), g = new Map(), from = new Map()
  const h = (c) => Math.hypot(c[0] - b[0], c[1] - b[1])
  g.set(key(a), 0); open.set(key(a), { c: a, f: h(a) })
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
  let n = 0
  while (open.size) {
    let bestK = null, best = null
    for (const [k, v] of open) if (!best || v.f < best.f) { best = v; bestK = k }
    open.delete(bestK)
    const c = best.c
    if (c[0] === b[0] && c[1] === b[1]) {
      const path = [c]; let k = bestK
      while (from.has(k)) { const p = from.get(k); path.push(p); k = key(p) }
      return path.reverse()
    }
    if (++n > 400000) throw new Error('A* çok uzun')
    for (const [dx, dy] of DIRS) {
      const nc = [c[0] + dx, c[1] + dy]
      const nearEnd = Math.hypot(nc[0] - b[0], nc[1] - b[1]) < 4 || Math.hypot(nc[0] - a[0], nc[1] - a[1]) < 4
      const cl = clearance(nc[0], nc[1])
      if (cl < (nearEnd ? minEnd : CLEAR)) continue
      const pen = cl < 3 ? (3 - cl) * 0.6 : 0
      const ng = g.get(bestK) + Math.hypot(dx, dy) * (1 + pen)
      const nk = key(nc)
      if (ng < (g.get(nk) ?? Infinity)) { g.set(nk, ng); from.set(nk, c); open.set(nk, { c: nc, f: ng + h(nc) }) }
    }
  }
  throw new Error('yol yok')
}

function visible(p, q, minC) {
  const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (RES * 0.5))
  for (let i = 0; i <= n; i++) {
    const x = p[0] + (q[0] - p[0]) * i / n, y = p[1] + (q[1] - p[1]) * i / n
    if (clearance(Math.round(x), Math.round(y)) < minC) return false
  }
  return true
}
function pull(path, minC) {
  const out = [path[0]]
  let i = 0
  while (i < path.length - 1) {
    let j = path.length - 1
    while (j > i + 1 && !visible(path[i], path[j], minC)) j--
    out.push(path[j]); i = j
  }
  return out
}

const result = {}
for (const s of SHIPS) {
  const pts = []
  for (let k = 0; k < s.stops.length; k++) {
    const st = s.stops[k]
    const minEnd = st[3] ?? 0.8
    const c = snap(toXY(st[0], st[1]).map((v) => v / RES), minEnd)
    if (k === 0) { pts.push({ c, dwell: st[2] || 0 }); continue }
    const prev = pts[pts.length - 1].c
    const path = pull(astar(prev, c, Math.min(minEnd, s.stops[k - 1][3] ?? 0.8)), Math.min(CLEAR, minEnd))
    for (const q of path.slice(1, -1)) pts.push({ c: q, dwell: 0 })
    pts.push({ c, dwell: st[2] || 0 })
  }
  result[s.id] = pts.map(({ c, dwell }) => { const ll = toLL(c[0] * RES, c[1] * RES); return [+ll[0].toFixed(4), +ll[1].toFixed(4), dwell] })
  console.log(s.id, result[s.id].length, 'nokta')
}
writeFileSync(new URL('../src/sim2/routes.json', import.meta.url), JSON.stringify(result))
