import { useEffect, useMemo, useRef, useState } from 'react'
import { geoGraticule, geoPath, geoStereographic } from 'd3-geo'
import { feature } from 'topojson-client'
import land50 from 'world-atlas/land-50m.json'
import { colorFor, LAYERS } from './colors.js'
import { fmtTime, toMs } from './format.js'

const LAND = feature(land50, land50.objects.land)

function regionPolygon(lats, lons) {
  const [la0, la1] = [lats[0] - 1, lats[lats.length - 1] + 1]
  const [lo0, lo1] = [lons[0] - 1.25, lons[lons.length - 1] + 1.25]
  const ring = []
  for (let x = lo0; x <= lo1; x += 2.5) ring.push([x, la0])
  for (let y = la0; y <= la1; y += 2) ring.push([lo1, y])
  for (let x = lo1; x >= lo0; x -= 2.5) ring.push([x, la1])
  for (let y = la1; y >= la0; y -= 2) ring.push([lo0, y])
  ring.push(ring[0])
  return { type: 'Feature', geometry: { type: 'Polygon', coordinates: [ring.reverse()] } }
}

function useSize(ref) {
  const [s, set] = useState({ w: 800, h: 700 })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height }))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return s
}

/** Gemiyi zaman çizelgesine göre rota üzerinde konumlandır. */
function shipAt(track, ms) {
  if (!track?.length) return null
  const t = track.map((s) => toMs(s.time))
  if (ms < t[0] || ms > t[t.length - 1]) return null
  let i = t.findIndex((x) => x >= ms)
  if (i <= 0) return track[0]
  const f = (ms - t[i - 1]) / (t[i] - t[i - 1])
  const a = track[i - 1], b = track[i]
  return { ...b, lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f }
}

export default function ChartMap({ frames, t, layer, buoy, voyage, ports, routeWps, onPick, picked }) {
  const ref = useRef(null)
  const { w, h } = useSize(ref)

  const { projection, path, cells, graticule } = useMemo(() => {
    if (!frames) return {}
    const { lats, lons } = frames
    const projection = geoStereographic().rotate([-170, 58]).fitExtent([[24, 24], [w - 24, h - 24]], regionPolygon(lats, lons))
    const path = geoPath(projection)
    const cells = []
    lats.forEach((la, i) => lons.forEach((lo, j) => {
      const ring = [[lo - 1.25, la - 1], [lo - 1.25, la + 1], [lo + 1.25, la + 1], [lo + 1.25, la - 1], [lo - 1.25, la - 1]]
      cells.push({ i, j, d: path({ type: 'Polygon', coordinates: [ring] }) })
    }))
    const graticule = path(geoGraticule().step([10, 5])())
    return { projection, path, cells, graticule }
  }, [frames, w, h])

  if (!frames) return <div className="map" ref={ref}><p className="map-empty">Vaka verisi yükleniyor…</p></div>

  const grid = frames[layer]?.[t]
  const mslp = frames.mslp[t]
  // fırtına merkezi = karede en düşük basınç
  // fırtına merkezi = enlem ortalamasına göre en derin basınç anomalisi
  let low = null
  mslp.forEach((row, i) => {
    const vals = row.filter((v) => v != null)
    const mean = vals.reduce((a, b) => a + b, 0) / (vals.length || 1)
    row.forEach((v, j) => {
      if (v != null && (!low || v - mean < low.anom)) low = { v, anom: v - mean, lat: frames.lats[i], lon: frames.lons[j] }
    })
  })
  const P = (lat, lon) => projection([lon, lat])
  const nowMs = toMs(frames.times[t])
  const ship = shipAt(voyage?.track, nowMs)
  const trackPts = voyage?.track?.filter((s) => s.risk != null) ?? []

  return (
    <div className="map" ref={ref}>
      <svg width={w} height={h} role="img" aria-label="Güney Okyanusu risk haritası">
        <rect width={w} height={h} className="sea" />
        <g>
          {cells.map((c) => {
            const v = grid?.[c.i]?.[c.j]
            if (v == null) return null
            return <path key={c.i * 100 + c.j} d={c.d} fill={colorFor(layer, v)} stroke="none"
              onClick={() => onPick?.({ lat: frames.lats[c.i], lon: frames.lons[c.j] })} />
          })}
        </g>
        <path d={graticule} className="graticule" />
        <path d={path(LAND)} className="land" />

        {low && low.anom < -8 && (() => {
          const [x, y] = P(low.lat, low.lon)
          return (
            <g className="low" transform={`translate(${x},${y})`}>
              <text className="low-L" textAnchor="middle" dy="0.35em">A</text>
              <text className="low-p" textAnchor="middle" y="26">{Math.round(low.v)} hPa</text>
            </g>
          )
        })()}

        {trackPts.length > 1 && trackPts.slice(1).map((s, k) => {
          const a = P(trackPts[k].lat, trackPts[k].lon), b = P(s.lat, s.lon)
          return <line key={k} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="track-seg"
            stroke={colorFor('risk', Math.max(s.risk, trackPts[k].risk))} />
        })}
        {routeWps?.map((p) => {
          const port = ports?.[p]
          if (!port) return null
          const [x, y] = P(port.lat, port.lon)
          return (
            <g key={p} transform={`translate(${x},${y})`} className="port">
              <rect x="-4" y="-4" width="8" height="8" />
              <text x="9" y="4">{port.name}</text>
            </g>
          )
        })}

        {buoy && (() => {
          const [x, y] = P(buoy.lat, buoy.lon)
          return (
            <g transform={`translate(${x},${y})`} className="buoy">
              <circle r="9" /><circle r="3" className="buoy-core" />
              <text x="13" y="22">Campbell şamandırası</text>
            </g>
          )
        })()}

        {ship && (() => {
          const [x, y] = P(ship.lat, ship.lon)
          return (
            <g transform={`translate(${x},${y})`} className="ship">
              <path d="M0,-9 L6,7 L0,3 L-6,7 Z" />
            </g>
          )
        })()}

        {picked && (() => {
          const [x, y] = P(picked.lat, picked.lon)
          return <circle cx={x} cy={y} r="6" className="picked" />
        })()}
      </svg>

      <div className="map-legend">
        <span>{LAYERS[layer].label}</span>
        <div className="ramp" style={{ background: LAYERS[layer].gradient }} />
        <div className="ramp-ticks">{LAYERS[layer].ticks.map((x) => <span key={x}>{x}</span>)}</div>
      </div>
      <div className="map-time">{fmtTime(frames.times[t], true)}</div>
    </div>
  )
}
