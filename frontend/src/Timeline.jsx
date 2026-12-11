import { useEffect, useMemo, useRef, useState } from 'react'
import { area, line } from 'd3-shape'
import { scaleLinear } from 'd3-scale'
import { colorFor } from './colors.js'
import { fmtTime, toMs } from './format.js'

function nearestIdx(arr, x) {
  let best = 0
  arr.forEach((v, i) => { if (Math.abs(v - x) < Math.abs(arr[best] - x)) best = i })
  return best
}

/** Zaman çubuğu: izi şamandıra konumundaki Hs eğrisidir. */
export default function Timeline({ frames, t, setT, buoy, voyage, observedHs }) {
  const ref = useRef(null)
  const [w, setW] = useState(900)
  const [playing, setPlaying] = useState(false)
  const H = 96, padL = 44, padR = 16, top = 10, bottom = 22

  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (!playing || !frames) return
    const id = setInterval(() => setT((x) => (x + 1 >= frames.times.length ? (setPlaying(false), x) : x + 1)), 160)
    return () => clearInterval(id)
  }, [playing, frames, setT])

  const series = useMemo(() => {
    if (!frames || !buoy) return null
    const i = nearestIdx(frames.lats, buoy.lat), j = nearestIdx(frames.lons, buoy.lon)
    const hs = frames.hs.map((f) => f[i][j])
    const risk = frames.risk.map((f) => f[i][j])
    const peak = hs.reduce((b, v, k) => (v != null && v > (hs[b] ?? -1) ? k : b), 0)
    const alert = risk.findIndex((r) => r != null && r >= 0.65)
    return { hs, risk, peak, alert }
  }, [frames, buoy])

  if (!frames || !series) return <div className="timeline" ref={ref} />

  const n = frames.times.length
  const x = scaleLinear().domain([0, n - 1]).range([padL, w - padR])
  const ymax = Math.max(16, ...series.hs.filter((v) => v != null))
  const y = scaleLinear().domain([0, ymax]).range([H - bottom, top])
  const ar = area().x((_, k) => x(k)).y0(H - bottom).y1((v) => y(v ?? 0))(series.hs)
  const ln = line().x((_, k) => x(k)).y((v) => y(v ?? 0))(series.hs)
  const leadH = series.alert >= 0 && series.alert < series.peak ? Math.round((toMs(frames.times[series.peak]) - toMs(frames.times[series.alert])) / 3.6e6) : null

  const scrub = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    setT(Math.max(0, Math.min(n - 1, Math.round(x.invert(e.clientX - r.left)))))
  }
  const v0 = voyage ? toMs(voyage.depart) : null, v1 = voyage ? toMs(voyage.arrive) : null
  const tms = frames.times.map(toMs)
  const vx0 = v0 != null ? x(Math.max(0, tms.findIndex((m) => m >= v0))) : null
  const vEnd = v1 != null ? tms.findIndex((m) => m >= v1) : -1
  const vx1 = v1 != null ? x(vEnd < 0 ? n - 1 : vEnd) : null

  return (
    <div className="timeline" ref={ref}>
      <div className="tl-head">
        <button className="play" onClick={() => { if (t >= n - 1) setT(0); setPlaying((p) => !p) }}
          aria-label={playing ? 'Durdur' : 'Oynat'}>{playing ? '❚❚' : '▶'}</button>
        <div className="tl-title">
          <strong>Campbell şamandırası konumunda dalga yüksekliği</strong>
          <span>
            Tepe {series.hs[series.peak]?.toFixed(1)} m · {fmtTime(frames.times[series.peak])}
            {observedHs ? ` · ölçülen Hs ${observedHs} m` : ''}
            {leadH != null ? ` · yüksek risk uyarısı tepeden ${leadH} saat önce` : ''}
          </span>
        </div>
      </div>
      <svg width={w} height={H} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e) }}
        onPointerMove={(e) => e.buttons && scrub(e)} className="tl-svg">
        {[0, 4, 8, 12, 16].filter((v) => v <= ymax).map((v) => (
          <g key={v}><line x1={padL} x2={w - padR} y1={y(v)} y2={y(v)} className="tl-grid" />
            <text x={padL - 6} y={y(v) + 4} textAnchor="end" className="tl-tick">{v} m</text></g>
        ))}
        {series.risk.map((r, k) => r != null && (
          <rect key={k} x={x(k) - (x(1) - x(0)) / 2} width={x(1) - x(0) + 0.5} y={H - bottom + 3} height={5}
            fill={colorFor('risk', r)} />
        ))}
        {vx0 != null && <rect x={vx0} width={Math.max(2, vx1 - vx0)} y={top} height={H - bottom - top} className="tl-voyage" />}
        <path d={ar} className="tl-area" />
        <path d={ln} className="tl-line" />
        {series.alert >= 0 && <line x1={x(series.alert)} x2={x(series.alert)} y1={top} y2={H - bottom} className="tl-alert" />}
        <line x1={x(t)} x2={x(t)} y1={0} y2={H - bottom + 8} className="tl-cursor" />
        <circle cx={x(t)} cy={y(series.hs[t] ?? 0)} r="4" className="tl-dot" />
        {frames.times.map((s, k) => s.endsWith('00:00Z') && (
          <text key={k} x={x(k)} y={H - 2} textAnchor="middle" className="tl-tick">{fmtTime(s).split(',')[0]}</text>
        ))}
      </svg>
      <input type="range" min="0" max={n - 1} value={t} onChange={(e) => setT(+e.target.value)}
        className="sr-only" aria-label="Zaman" />
    </div>
  )
}
