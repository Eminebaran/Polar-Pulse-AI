import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, MODULE_RANGE_KM, PLACES, SAFE_KM } from './data.js'
import { RINGS, toXY } from './model.js'
import { fmtKm } from './LiveSim.jsx'

const VIEWS = {
  corridor: { x0: -95, x1: 160, y0: -110, y1: 225 },
  // Tüm rota: Güney Shetland'lerden Horseshoe Adası'na (Türk Bilim Kampı) kadar
  route: { x0: -300, x1: 225, y0: -405, y1: 250 },
}
const COAST_D = RINGS.map((r) => 'M' + r.map((p) => `${p[0].toFixed(2)},${(-p[1]).toFixed(2)}`).join('L') + 'Z').join('')
export const shoreColor = (km) => (km < SAFE_KM.danger ? '#C81E1E' : km < SAFE_KM.caution ? '#D98A1C' : km < 3 ? '#9DBF5A' : '#3E9C6E')

function useSize(ref) {
  const [s, set] = useState({ w: 900, h: 700 })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height }))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return s
}
const fit = (v, w, h) => {
  const k = Math.min(w / (v.x1 - v.x0), h / (v.y1 - v.y0)) * 0.94
  return { k, cx: (v.x0 + v.x1) / 2, cy: (v.y0 + v.y1) / 2 }
}

export default function Map2D({ sim, hour, frame, pins, sel, onSelect, layers, focusReq }) {
  const ref = useRef(null)
  const { w, h } = useSize(ref)
  const [cam, setCam] = useState(null)
  const anim = useRef(null)
  const drag = useRef(null)
  const moved = useRef(false)
  useEffect(() => { if (!cam && w > 100) setCam(fit(VIEWS.route, w, h)) }, [w, h, cam])

  const flyTo = (target) => {
    cancelAnimationFrame(anim.current)
    const from = { ...cam }, t0 = performance.now()
    const step = (now) => {
      const u = Math.min(1, (now - t0) / 700), e = 1 - Math.pow(1 - u, 3)
      setCam({ k: from.k * Math.pow(target.k / from.k, e), cx: from.cx + (target.cx - from.cx) * e, cy: from.cy + (target.cy - from.cy) * e })
      if (u < 1) anim.current = requestAnimationFrame(step)
    }
    anim.current = requestAnimationFrame(step)
  }
  useEffect(() => {
    if (focusReq && cam) flyTo({ k: Math.max(cam.k, Math.min(w, h) / 130), cx: focusReq.xy[0], cy: focusReq.xy[1] })
  }, [focusReq]) // eslint-disable-line

  const routesD = useMemo(() => sim.ships.map((s) => 'M' + s.pts.map((p) => `${p.xy[0]},${-p.xy[1]}`).join('L')), [sim])

  if (!cam) return <div className="map2d" ref={ref} />
  const S = (xy) => [(xy[0] - cam.cx) * cam.k + w / 2, (cam.cy - xy[1]) * cam.k + h / 2]
  const gT = `translate(${w / 2 - cam.cx * cam.k},${h / 2 + cam.cy * cam.k}) scale(${cam.k})`

  const onWheel = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    const mx = e.clientX - r.left, my = e.clientY - r.top
    const f = Math.exp(-e.deltaY * 0.0015)
    const k = Math.max(0.4, Math.min(120, cam.k * f))
    const wx = (mx - w / 2) / cam.k + cam.cx, wy = cam.cy - (my - h / 2) / cam.k
    setCam({ k, cx: wx - (mx - w / 2) / k, cy: wy + (my - h / 2) / k })
  }
  const onDown = (e) => { drag.current = { x: e.clientX, y: e.clientY, cam }; moved.current = false; e.currentTarget.setPointerCapture(e.pointerId) }
  const onMove = (e) => {
    if (!drag.current) return
    const d = drag.current
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 4) moved.current = true
    setCam({ ...d.cam, cx: d.cam.cx - (e.clientX - d.x) / d.cam.k, cy: d.cam.cy + (e.clientY - d.y) / d.cam.k })
  }
  const onUp = () => { drag.current = null }

  const crumbs = layers.crumbs ? sim.crumbs.filter((c) => c.t <= hour) : []
  const selPin = sel?.kind === 'pin' ? sel.id : null

  return (
    <div className="map2d" ref={ref}>
      <svg width={w} height={h} onWheel={onWheel} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
        role="img" aria-label="Antarktika Yarımadası canlı harita">
        <rect width={w} height={h} className="m2-sea" />
        <g transform={gT}>
          <path d={COAST_D} className="m2-land" />
          {layers.routes && routesD.map((d, i) => <path key={i} d={d} className="m2-route" />)}
          {layers.areas && sim.areas.map((a) => {
            const on = sel?.kind === 'area' && sel.id === a.id
            const cls = `m2-area ${a.kind.toLowerCase()} ${on ? 'sel' : ''}`
            const click = () => { if (!moved.current) onSelect({ kind: 'area', id: a.id }) }
            const r = Math.max(a.rKm ?? 0, 0.5 / Math.max(0.5, cam.k) * 8) // çok küçük alanlar da görünsün
            return a.poly
              ? <path key={a.id} d={'M' + a.poly.map((q) => `${q[0]},${-q[1]}`).join('L') + 'Z'} className={cls} onClick={click}><title>{a.code} {a.name}</title></path>
              : <circle key={a.id} cx={a.xy[0]} cy={-a.xy[1]} r={r} className={cls} onClick={click}><title>{a.code} {a.name}</title></circle>
          })}
          {layers.ranges && sim.modules.map((m) => <circle key={m.id} cx={m.xy[0]} cy={-m.xy[1]} r={MODULE_RANGE_KM} className="m2-range" />)}
        </g>

        {crumbs.map((c, i) => { const [x, y] = S([c.x, c.y]); return <circle key={i} cx={x} cy={y} r={2.6} fill={shoreColor(c.d)} className="m2-crumb" /> })}

        {layers.areas && sim.areas.map((a) => {
          if (!(a.alert || cam.k >= 7)) return null
          const [x, y] = S(a.poly ? a.xy : [a.xy[0], a.xy[1] + (a.rKm ?? 0)])
          return <text key={'al' + a.id} x={x} y={y - 4} className={`m2-area-label ${a.kind.toLowerCase()}`} textAnchor="middle">{a.code}</text>
        })}

        {layers.stations && sim.stations.map((st) => {
          const host = sim.modules.some((m) => m.host?.id === st.id)
          const [x, y] = S(st.xy)
          const on = sel?.kind === 'station' && sel.id === st.id
          return (
            <g key={st.id} transform={`translate(${x},${y})`} className={`m2-stn ${host ? 'host' : ''} ${on ? 'sel' : ''}`}
              onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelect({ kind: 'station', id: st.id })}>
              <title>{st.name} ({st.country})</title>
              <rect x="-7" y="-7" width="14" height="14" className="m2-stn-hit" />
              <path d="M-4,4 L-4,-1 L0,-4.5 L4,-1 L4,4 Z" />
              {(cam.k >= 9 || (on && cam.k >= 2)) && <text x="7" y="-5" className="m2-stn-label">{st.name.replace(/ Antarctic (Base|Station)$/, '')}</text>}
            </g>
          )
        })}

        {PLACES.map((p) => {
          const [x, y] = S(toXY(p.lat, p.lon))
          return <text key={p.name} x={x} y={y} className="m2-place" textAnchor="middle">{p.name}</text>
        })}

        {layers.links && sim.ships.map((s, i) => {
          const f = frame[i]
          return (f.links || []).map((mid) => {
            const m = sim.modules.find((x) => x.id === mid)
            const a = S([f.x, f.y]), b = S(m.xy)
            return <line key={s.id + mid} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="m2-link" />
          })
        })}

        {/* Direklerin karaya mesafe ölçümü */}
        {sim.ships.map((s, i) => {
          const f = frame[i]
          if (!f.module || f.status === 'arrived') return null
          const a = S([f.x, f.y]), b = S(f.shoreAt)
          const col = shoreColor(f.shoreKm)
          return (
            <g key={'m' + s.id} className="m2-measure">
              <line x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={col} />
              <circle cx={b[0]} cy={b[1]} r="2.5" fill={col} />
              <text x={(a[0] + b[0]) / 2 + 6} y={(a[1] + b[1]) / 2 - 4} style={{ fill: col }}>{fmtKm(f.shoreKm)}</text>
            </g>
          )
        })}

        {layers.meteo && sim.modules.map((m) => {
          const ser = sim.series[m.id] || []
          const r = ser[Math.min(ser.length - 1, Math.max(0, Math.floor(hour * 6) || 0))]
          if (!r) return null   // ölçüm yoksa oku çizme, haritayı çökertme
          const [x, y] = S(m.xy)
          const strong = r.wind >= 28
          return (
            <g key={'w' + m.id} transform={`translate(${x + 14},${y - 22})`} className={`m2-met ${strong ? 'strong' : ''}`} pointerEvents="none">
              <g transform={`rotate(${r.windDir + 180})`}><path d="M0,-9 L0,7 M-4,3 L0,8 L4,3" /></g>
              <text x="9" y="4">{Math.round(r.wind)} kn</text>
            </g>
          )
        })}

        {sim.modules.map((m) => {
          const [x, y] = S(m.xy)
          const active = frame.some((f) => f.links?.includes(m.id))
          const on = sel?.kind === 'module' && sel.id === m.id
          return (
            <g key={m.id} transform={`translate(${x},${y})`} className={`m2-mod ${active ? 'active' : ''} ${on ? 'sel' : ''}`}
              onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelect({ kind: 'module', id: m.id })}>
              <title>{m.name}</title>
              {active && <circle cy="-8" r="13" className="m2-mod-pulse" />}
              <rect x="-1.5" y="-18" width="3" height="24" className="m2-mast" />
              <path d="M-6,-18 L6,-18" className="m2-mast-arm" />
              <circle cy="-20" r="3" />
              <path d="M-8,0 Q-4,-3 0,0 T8,0" className="m2-water" />
              <rect x="-3" y="3" width="6" height="4" rx="1" className="m2-pod" />
            </g>
          )
        })}

        {/* İletim çizgileri: işaret oluştuktan sonra gemilere ulaşırken */}
        {pins.map((p) => p.deliveries.map((d) => {
          if (hour > d.at + 0.35) return null
          const i = sim.ships.findIndex((s) => s.id === d.ship)
          const f = frame[i]
          if (f.status === 'waiting') return null
          const a = S(p.xy), b = S([f.x, f.y])
          const done = hour >= d.at
          return <line key={p.id + d.ship} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={`m2-deliv ${done ? 'done' : ''}`}
            stroke={CATEGORIES[p.cat].color} style={{ opacity: done ? Math.max(0, 1 - (hour - d.at) / 0.35) : 0.9 }} />
        }))}

        {sim.ships.map((s, i) => {
          const f = frame[i]
          if (f.status === 'waiting') return null
          const [x, y] = S([f.x, f.y])
          const on = sel?.kind === 'ship' && sel.id === s.id
          const justGot = pins.flatMap((p) => p.deliveries).find((d) => d.ship === s.id && hour >= d.at && hour - d.at < 0.3)
          return (
            <g key={s.id} transform={`translate(${x},${y})`} className={`m2-ship st-${f.status} ${on ? 'sel' : ''}`}
              onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelect({ kind: 'ship', id: s.id })}>
              <title>{s.name}</title>
              <circle r="14" className="m2-ship-hit" />
              {f.status === 'slow' && <circle r="12" className="m2-slow-ring" />}
              <g transform={`rotate(${(f.hdg * 180) / Math.PI})`}><path d="M0,-11 L6,4 L6,9 L-6,9 L-6,4 Z" /></g>
              <text x="13" y="4" className="m2-ship-label">{s.name}</text>
              {justGot && <text x="13" y="19" className="m2-got">uyarı alındı ✓</text>}
            </g>
          )
        })}

        {pins.map((p) => {
          const [x, y] = S(p.xy)
          const c = CATEGORIES[p.cat]
          const age = hour - p.t
          const on = selPin === p.id
          return (
            <g key={p.id} transform={`translate(${x},${y})`} className={`m2-pin ${on ? 'sel' : ''}`}
              onPointerDown={(e) => e.stopPropagation()} onClick={() => onSelect({ kind: 'pin', id: p.id })}>
              <title>{p.title}</title>
              {age < 0.4 && <circle r={8 + age * 80} className="m2-pin-pulse" style={{ stroke: c.color, opacity: 1 - age / 0.4 }} />}
              {(p.live || p.simulated) && (
                <circle cy="-24" r="16" className="m2-live-ring" style={{ stroke: p.simulated ? '#7D8B99' : '#E8562A' }}>
                  <animate attributeName="r" values="16;30" dur="1.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.9;0" dur="1.4s" repeatCount="indefinite" />
                </circle>
              )}
              <g transform={on ? 'scale(1.25)' : undefined}>
                <path d="M0,0 C-5,-9 -14,-14 -14,-24 A14,14 0 1 1 14,-24 C14,-14 5,-9 0,0 Z" style={{ fill: c.color }} />
                <circle cy="-24" r="10" fill="#fff" />
                <text y="-19.5" textAnchor="middle" className="m2-pin-ic">{p.icon}</text>
              </g>
              {(p.live || p.simulated) && (
                <g transform="translate(0,-50)" className={`m2-live-tag ${p.simulated ? 'sim' : ''}`}>
                  <rect x="-27" y="-9" width="54" height="15" rx="2" />
                  <text textAnchor="middle" y="2.5">{p.simulated ? 'SİMÜLE' : 'CANLI'}</text>
                </g>
              )}
            </g>
          )
        })}
      </svg>

      <div className="m2-zoom">
        <button onClick={() => flyTo({ ...cam, k: cam.k * 1.6 })} aria-label="Yakınlaştır">+</button>
        <button onClick={() => flyTo({ ...cam, k: cam.k / 1.6 })} aria-label="Uzaklaştır">−</button>
        <button onClick={() => flyTo(fit(VIEWS.route, w, h))}>Tüm rota</button>
        <button onClick={() => flyTo(fit(VIEWS.corridor, w, h))}>Kuzey koridor</button>
      </div>
      {layers.crumbs && (
        <div className="m2-shore-legend">
          <b>Kıyı mesafe haritası</b>
          <span><i style={{ background: shoreColor(5) }} />3 km+</span>
          <span><i style={{ background: shoreColor(2) }} />1–3 km</span>
          <span><i style={{ background: shoreColor(0.8) }} />0,5–1 km</span>
          <span><i style={{ background: shoreColor(0.3) }} />&lt; 500 m</span>
        </div>
      )}
    </div>
  )
}
