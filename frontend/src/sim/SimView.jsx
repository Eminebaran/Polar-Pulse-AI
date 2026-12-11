import { useEffect, useMemo, useRef, useState } from 'react'
import { geoGraticule, geoPath, geoStereographic } from 'd3-geo'
import { feature } from 'topojson-client'
import land50 from 'world-atlas/land-50m.json'
import countries50 from 'world-atlas/countries-50m.json'
import { DT, SCENARIOS, STATE_LABEL, compareScenarios, runSim, spacingSweep } from './engine.js'
import { HAZARD_TYPES, generateWorld, hazardAlive, hazardPos, lanes } from './world.js'

const LAND = feature(land50, land50.objects.land)
const ANT = feature(countries50, countries50.objects.countries).features.find((f) => f.id === '010')

const TYPE_COLOR = {
  storm: '#5B1A3A', fog: '#6B7A89', iceberg: '#1F6F95', seaice: '#4F93B8', whale: '#2F6457', incident: '#C2410C',
}
const STATE_COLOR = ['#7D8B99', '#14243A', '#B7791F', '#E8562A', '#9AA7B2', '#E8562A']
const SPEEDS = [1, 3, 6, 12]
const VIEWS = [
  { key: 'all', label: 'Tüm Antarktika', box: null },
  { key: 'drake', label: 'Drake Geçidi', box: [[-52.5, -76], [-68.5, -34]] },
  { key: 'ross', label: 'Ross Denizi', box: [[-42, 160], [-78.5, 186]] },
  { key: 'atlantic', label: 'Cape Town → Neumayer', box: [[-33, -12], [-72, 22]] },
  { key: 'casey', label: 'Hobart → Casey', box: [[-42, 105], [-67, 150]] },
]
const boxFeature = ([[la1, lo1], [la2, lo2]]) => {
  const c = []
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) c.push([lo1 + (lo2 - lo1) * i / 8, la1 + (la2 - la1) * j / 8])
  return { type: 'MultiPoint', coordinates: c }
}

const fmtLat = (p) => `${Math.abs(p[0]).toFixed(1)}°G ${Math.abs(p[1]).toFixed(1)}°${p[1] >= 0 ? 'D' : 'B'}`
const fmtStep = (k) => {
  const h = k * DT
  return `Gün ${Math.floor(h / 24) + 1}, ${String(Math.floor(h % 24)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`
}
const pct = (x) => (x == null ? '–' : `%${Math.round(x * 100)}`)
const hrs = (x) => (x == null ? '–' : `${x.toFixed(1)} sa`)

function useSize(ref) {
  const [s, set] = useState({ w: 900, h: 700 })
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => set({ w: e.contentRect.width, h: e.contentRect.height }))
    if (ref.current) ro.observe(ref.current)
    return () => ro.disconnect()
  }, [ref])
  return s
}

export default function SimView() {
  const [seed, setSeed] = useState(7)
  const [shipCount, setShipCount] = useState(28)
  const [scenario, setScenario] = useState('full')
  const [spacing, setSpacing] = useState(40)
  const [extra, setExtra] = useState([])
  const [step, setStep] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(6)
  const [showTruth, setShowTruth] = useState(true)
  const [inject, setInject] = useState(null)
  const [focusShip, setFocusShip] = useState(null)
  const [view, setView] = useState('all')

  const world = useMemo(() => {
    const w = generateWorld({ seed, ships: shipCount })
    const hz = [...w.hazards]
    for (const e of extra) {
      const base = { storm: { r: 240, vx: 38, vy: -3, life: 60 }, fog: { r: 45, vx: 10, vy: 0, life: 24 },
        iceberg: { r: 5, vx: -0.4, vy: 0.2, life: w.hours }, seaice: { r: 35, vx: -0.4, vy: 0, life: w.hours },
        whale: { r: 3, vx: 2.5, vy: 2.5, life: 24 }, incident: { r: 8, vx: 0.4, vy: -0.2, life: 48 } }[e.type]
      hz.push({ id: hz.length, type: e.type, start: e.pos, t0: e.t, sev: 1, injected: true, ...base })
    }
    return { ...w, hazards: hz }
  }, [seed, shipCount, extra])

  const cfg = useMemo(() => ({ ...SCENARIOS[scenario], ...(scenario === 'full' ? { nodeSpacingKm: spacing } : {}), record: true }),
    [scenario, spacing])
  const sim = useMemo(() => runSim(world, cfg), [world, cfg])
  const [compare, setCompare] = useState(null)
  const [sweep, setSweep] = useState(null)
  useEffect(() => {
    setCompare(null)
    const id = setTimeout(() => setCompare(compareScenarios(world, ['none', 'voice', 'network', 'full'],
      { full: { nodeSpacingKm: spacing } })), 30)
    return () => clearTimeout(id)
  }, [world, spacing])
  useEffect(() => {
    setSweep(null)
    const id = setTimeout(() => setSweep(spacingSweep(world)), 200)
    return () => clearTimeout(id)
  }, [world])

  const nSteps = sim.rec.ships.length
  useEffect(() => { if (step >= nSteps) setStep(nSteps - 1) }, [nSteps, step])
  useEffect(() => {
    if (!playing) return
    const id = setInterval(() => setStep((s) => {
      if (s + speed >= nSteps - 1) { setPlaying(false); return nSteps - 1 }
      return s + speed
    }), 80)
    return () => clearInterval(id)
  }, [playing, speed, nSteps])

  const onMapPick = (pos) => {
    if (!inject) return
    setExtra((x) => [...x, { type: inject, pos, t: step * DT }])
    setInject(null)
  }

  return (
    <main className="sim">
      <div className="sim-stage">
        <SimMap view={view} world={world} sim={sim} step={step} showTruth={showTruth} spacing={scenario === 'full' ? spacing : 0}
          inject={inject} onPick={onMapPick} focusShip={focusShip} setFocusShip={setFocusShip} />
        <div className="sim-overlay-top">
          <div>
            <div className="sim-clock">{fmtStep(step)}</div>
            <div className="views" role="radiogroup" aria-label="Harita görünümü">
              {VIEWS.map((v) => <button key={v.key} role="radio" aria-checked={view === v.key} className={view === v.key ? 'on' : ''} onClick={() => setView(v.key)}>{v.label}</button>)}
            </div>
          </div>
          <label className="truth-toggle"><input type="checkbox" checked={showTruth} onChange={(e) => setShowTruth(e.target.checked)} /> Gerçek tehlikeleri göster</label>
        </div>
        <SimLegend />
        <SimTimeline sim={sim} step={step} setStep={setStep} playing={playing} setPlaying={setPlaying}
          speed={speed} setSpeed={setSpeed} />
      </div>
      <aside className="rail sim-rail">
        <section>
          <h3>İletişim senaryosu</h3>
          <div className="seg" role="radiogroup" aria-label="Senaryo">
            {Object.values(SCENARIOS).map((s) => (
              <button key={s.key} role="radio" aria-checked={scenario === s.key} className={scenario === s.key ? 'on' : ''}
                onClick={() => setScenario(s.key)}>{s.short}</button>
            ))}
          </div>
          <p className="hint">{SCENARIO_NOTE[scenario]}</p>
          {scenario === 'full' && (
            <label className="inline">Edge Node röle aralığı
              <select value={spacing} onChange={(e) => setSpacing(+e.target.value)}>
                {[0.1, 1, 10, 40, 100, 250].map((d) => <option key={d} value={d}>{d < 1 ? '100 m' : `${d} km`}</option>)}
              </select>
            </label>
          )}
        </section>

        <section>
          <h3>Tehlike ekle</h3>
          <div className="inject">
            {Object.entries(HAZARD_TYPES).map(([k, t]) => (
              <button key={k} className={inject === k ? 'on' : ''} onClick={() => setInject(inject === k ? null : k)} title={t.label}>
                <span aria-hidden="true">{t.icon}</span> {t.label}
              </button>
            ))}
          </div>
          <p className="hint">{inject ? `Haritada bir noktaya tıkla: ${HAZARD_TYPES[inject].label} ${fmtStep(step)} itibarıyla oluşacak.` : 'Bir tip seç, sonra haritaya tıkla. Simülasyon o andan itibaren yeniden hesaplanır.'}
            {extra.length > 0 && <> <button className="link" onClick={() => setExtra([])}>Eklenenleri temizle ({extra.length})</button></>}</p>
        </section>

        <Results sim={sim} compare={compare} scenario={scenario} />
        <Sweep sweep={sweep} />
        <Feed sim={sim} world={world} step={step} />

        <section className="sim-world">
          <h3>Dünya</h3>
          <div className="two">
            <label>Gemi sayısı
              <select value={shipCount} onChange={(e) => setShipCount(+e.target.value)}>
                {[12, 20, 28, 40, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label>Rastgele dünya (seed)
              <span className="seed-row">
                <input type="number" value={seed} onChange={(e) => setSeed(+e.target.value || 1)} />
                <button className="primary" onClick={() => setSeed(1 + Math.floor(Math.random() * 999))}>Yeni</button>
              </span>
            </label>
          </div>
          <p className="hint">Aynı seed her senaryoda aynı gemileri ve aynı tehlikeleri üretir; fark yalnızca iletişimden gelir.</p>
        </section>
      </aside>
    </main>
  )
}

const SCENARIO_NOTE = {
  none: 'Her gemi yalnızca kendi gördüğünü bilir.',
  voice: 'Bugünkü uygulama: gemi tehlikeyi telsizle anons eder; o an 40 km içinde olup duyanlar öğrenir, kayıt kalmaz.',
  network: 'İhbar konumlu pin olarak kaydedilir. Gemiler 40 km içinde birbirine aktarır (sakla-ilet); uydusu olan gemiler (%50) buluta yükler ve oradan çeker.',
  full: 'Ağa ek olarak rotalar üzerinde Edge Node röleleri: menzile giren her gemi, uydusu olmasa bile buluta bağlanır.',
}

function SimMap({ view, world, sim, step, showTruth, spacing, inject, onPick, focusShip, setFocusShip }) {
  const ref = useRef(null)
  const { w, h } = useSize(ref)
  const base = useMemo(() => {
    const box = VIEWS.find((v) => v.key === view)?.box
    const projection = geoStereographic().rotate([60, 90]).clipAngle(53)
      .fitExtent([[12, 12], [w - 12, h - 12]], box ? boxFeature(box) : { type: 'Sphere' })
    const path = geoPath(projection)
    const L = lanes()
    return {
      projection, path,
      sphere: path({ type: 'Sphere' }),
      land: path(LAND), ant: ANT ? path(ANT) : null,
      grat: path(geoGraticule().step([30, 10])()),
      lanes: L.map((l) => ({ id: l.id, name: l.name, from: l.from, to: l.to, d: path({ type: 'LineString', coordinates: l.poly.pts.map((p) => [p[1], p[0]]) }),
        a: projection([l.wps[0][1], l.wps[0][0]]), b: projection([l.wps.at(-1)[1], l.wps.at(-1)[0]]), poly: l.poly })),
    }
  }, [w, h, view])
  const P = (p) => base.projection([p[1], p[0]])
  const t = step * DT
  const shipsNow = sim.rec.ships[Math.min(step, sim.rec.ships.length - 1)]
  const knowCount = sim.rec.knowCount[Math.min(step, sim.rec.knowCount.length - 1)]

  // Görünen pinler: her tehlike için şu ana kadarki en son geçerli gemi ihbarı
  const pins = useMemo(() => {
    const latest = new Map()
    for (const r of sim.reports) {
      if (r.t > t) break
      if (t - r.t > HAZARD_TYPES[r.type].ttl) continue
      latest.set(r.hid, r)
    }
    return [...latest.values()]
  }, [sim.reports, t])

  // Son ~2 saatteki iletişim olayları (çizgiler)
  const comms = sim.events.filter((e) => ['v2v', 'sat', 'node', 'voice', 'port'].includes(e.kind) && e.step <= step && step - e.step < 12)
  const flashes = sim.events.filter((e) => (e.kind === 'enc-blind' || e.kind === 'report') && e.step <= step && step - e.step < 18)

  // Röle düğümleri (çok fazlaysa çizgi olarak)
  const nodes = useMemo(() => {
    if (!spacing) return null
    const total = base.lanes.reduce((a, l) => a + Math.ceil(l.poly.length / spacing), 0)
    if (total > 900) return { dense: true, total }
    const pts = []
    for (const l of base.lanes) for (let s = 0; s <= l.poly.length; s += spacing) {
      const { pts: lp, cum } = l.poly
      let i = cum.findIndex((c) => c >= s); if (i < 0) i = lp.length - 1
      pts.push(lp[i])
    }
    return { dense: false, total, pts }
  }, [spacing, base])

  const click = (e) => {
    if (!inject) return
    const r = e.currentTarget.getBoundingClientRect()
    const ll = base.projection.invert([e.clientX - r.left, e.clientY - r.top])
    if (ll && ll[1] < -38) onPick([ll[1], ll[0]])
  }

  return (
    <div className={`sim-map ${inject ? 'picking' : ''}`} ref={ref}>
      <svg width={w} height={h} onClick={click} role="img" aria-label="Antarktika deniz yolları ihbar ağı simülasyonu">
        <path d={base.sphere} className="sm-sea" />
        <path d={base.grat} className="sm-grat" />
        <path d={base.land} className="sm-land" />
        {base.ant && <path d={base.ant} className="sm-ant" />}

        {nodes?.dense && base.lanes.map((l) => <path key={'c' + l.id} d={l.d} className="sm-cover" />)}
        {base.lanes.map((l) => <path key={l.id} d={l.d} className="sm-lane" />)}
        {nodes && !nodes.dense && nodes.pts.map((p, i) => { const [x, y] = P(p); return <rect key={i} x={x - 2} y={y - 2} width="4" height="4" className="sm-node" /> })}
        {base.lanes.map((l) => (
          <g key={'p' + l.id}>
            <circle cx={l.a[0]} cy={l.a[1]} r="3.5" className="sm-port" />
            <text x={l.a[0] + 6} y={l.a[1] - 5} className="sm-port-label">{l.from}</text>
            <circle cx={l.b[0]} cy={l.b[1]} r="3.5" className="sm-port" />
            <text x={l.b[0] + 6} y={l.b[1] + 13} className="sm-port-label">{l.to}</text>
          </g>
        ))}

        {showTruth && world.hazards.map((hz) => {
          if (!hazardAlive(hz, t)) return null
          const p = hazardPos(hz, t)
          const [x, y] = P(p)
          const edge = P([p[0] + hz.r / 111.2, p[1]])
          const rr = Math.max(3, Math.hypot(edge[0] - x, edge[1] - y))
          return <circle key={'h' + hz.id} cx={x} cy={y} r={rr} className={`sm-truth ${hz.type === 'storm' ? 'storm' : ''}`}
            style={{ stroke: TYPE_COLOR[hz.type], fill: TYPE_COLOR[hz.type] }} />
        })}

        {comms.map((e, i) => {
          const b = shipsNow[e.b]
          if (!b) return null
          const B = P(b)
          const op = 1 - (step - e.step) / 12
          if (e.kind === 'v2v' || e.kind === 'voice') {
            const a = shipsNow[e.a]; if (!a) return null
            const A = P(a)
            return <line key={'c' + i} x1={A[0]} y1={A[1]} x2={B[0]} y2={B[1]} className={`sm-comm ${e.kind}`} style={{ opacity: op }} />
          }
          return <circle key={'c' + i} cx={B[0]} cy={B[1]} r={6 + (step - e.step) * 1.5} className={`sm-pulse ${e.kind}`} style={{ opacity: op }} />
        })}

        {pins.map((r) => {
          const [x, y] = P(r.pos)
          const n = knowCount[r.hid] || 0
          return (
            <g key={'pin' + r.hid} transform={`translate(${x},${y})`} className="sm-pin">
              <title>{`${HAZARD_TYPES[r.type].label} — ${fmtLat(r.pos)}\n${world.ships[r.reporter]?.name} bildirdi, ${n} gemi haberdar`}</title>
              <path d="M0,0 C-4,-7 -11,-11 -11,-19 A11,11 0 1 1 11,-19 C11,-11 4,-7 0,0 Z" style={{ fill: TYPE_COLOR[r.type] }} />
              <text y="-15" textAnchor="middle" className="sm-pin-icon">{HAZARD_TYPES[r.type].icon}</text>
              {n > 1 && <g transform="translate(10,-28)"><circle r="8" className="sm-badge" /><text textAnchor="middle" dy="3.5" className="sm-badge-t">{n}</text></g>}
            </g>
          )
        })}

        {flashes.map((e, i) => {
          const a = shipsNow[e.a]; if (!a) return null
          const [x, y] = P(a)
          return <circle key={'f' + i} cx={x} cy={y} r={8 + (step - e.step)} className={`sm-flash ${e.kind}`} style={{ opacity: 1 - (step - e.step) / 18 }} />
        })}

        {shipsNow.map((s, i) => {
          if (s[2] === 0 || s[2] === 4) return null
          const [x, y] = P(s)
          return (
            <g key={'s' + i} transform={`translate(${x},${y})`} className={`sm-ship ${focusShip === i ? 'focus' : ''}`}
              onClick={(e) => { e.stopPropagation(); setFocusShip(focusShip === i ? null : i) }}>
              <title>{`${world.ships[i].name} (${world.ships[i].kindLabel}) — ${STATE_LABEL[s[2]]}, ${s[3]} ihbar biliyor`}</title>
              <circle r="9" className="sm-ship-hit" />
              <path d="M0,-6 L4.5,5 L0,2.5 L-4.5,5 Z" style={{ fill: STATE_COLOR[s[2]] }} />
              {focusShip === i && <text x="9" y="4" className="sm-ship-label">{world.ships[i].name}</text>}
            </g>
          )
        })}
      </svg>
      {nodes && <p className="sm-node-note">{nodes.total.toLocaleString('tr-TR')} röle düğümü{nodes.dense ? ' (çizgi olarak gösteriliyor)' : ''}</p>}
    </div>
  )
}

function SimLegend() {
  return (
    <div className="sim-legend">
      <div className="lg-row">{Object.entries(HAZARD_TYPES).map(([k, t]) => (
        <span key={k}><i style={{ background: TYPE_COLOR[k] }} />{t.label}</span>))}</div>
      <div className="lg-row">
        <span><b style={{ color: STATE_COLOR[1] }}>▲</b> Seyirde</span>
        <span><b style={{ color: STATE_COLOR[2] }}>▲</b> Dikkatli geçiş</span>
        <span><b style={{ color: STATE_COLOR[3] }}>▲</b> Bekliyor</span>
        <span><i className="lg-pin" /> İhbar (sayı: haberdar gemi)</span>
        <span><i className="lg-ring" /> Gerçek tehlike</span>
      </div>
    </div>
  )
}

function SimTimeline({ sim, step, setStep, playing, setPlaying, speed, setSpeed }) {
  const n = sim.rec.ships.length
  const marks = sim.events.filter((e) => e.kind === 'report' || e.kind === 'enc-blind')
  return (
    <div className="sim-tl">
      <button className="play" onClick={() => { if (step >= n - 1) setStep(0); setPlaying(!playing) }} aria-label={playing ? 'Durdur' : 'Oynat'}>{playing ? '❚❚' : '▶'}</button>
      <div className="sim-tl-track">
        <input type="range" min="0" max={n - 1} value={step} onChange={(e) => setStep(+e.target.value)} aria-label="Simülasyon zamanı" />
        <div className="sim-tl-marks" aria-hidden="true">
          {marks.map((e, i) => <span key={i} className={e.kind} style={{ left: `${(e.step / (n - 1)) * 100}%` }} />)}
        </div>
        <div className="sim-tl-days" aria-hidden="true">{Array.from({ length: Math.ceil((n - 1) * DT / 24) }, (_, d) => (
          <span key={d} style={{ left: `${(d * 24 / DT / (n - 1)) * 100}%` }}>{d + 1}. gün</span>))}</div>
      </div>
      <div className="speed" role="radiogroup" aria-label="Hız">
        {SPEEDS.map((s) => <button key={s} role="radio" aria-checked={speed === s} className={speed === s ? 'on' : ''} onClick={() => setSpeed(s)}>{s}×</button>)}
      </div>
    </div>
  )
}

function Results({ sim, compare, scenario }) {
  const m = sim.metrics
  return (
    <section>
      <h3>Bu senaryonun sonucu (10 gün)</h3>
      <div className="kpis">
        <div><strong>{m.localBlind}</strong><span>hazırlıksız karşılaşma<br />(aysberg, buz, sis, balina, kaza)</span></div>
        <div><strong>{pct(m.localWarnedShare)}</strong><span>yerel tehlikeye önceden haberdar girildi</span></div>
        <div><strong>{hrs(m.localMedianLeadH)}</strong><span>medyan önceden uyarı süresi</span></div>
      </div>
      <h3 style={{ marginTop: 18 }}>Senaryoları karşılaştır (aynı dünya)</h3>
      {!compare ? <p className="hint">Hesaplanıyor…</p> : (
        <table className="cmp">
          <thead><tr><th /><th>Hazırlıksız karşılaşma</th><th>Önceden uyarı</th><th>Kaza yakınındaki gemiler haberdar</th><th>Ek süre (toplam)</th></tr></thead>
          <tbody>{compare.map((r) => (
            <tr key={r.key} className={r.key === scenario ? 'cur' : ''}>
              <td>{r.short}</td>
              <td><span className="bar" style={{ width: `${(r.localBlind / Math.max(1, compare[0].localBlind)) * 60}px` }} />{r.localBlind}</td>
              <td>{hrs(r.localMedianLeadH)}</td>
              <td>{pct(r.sarAwareShare)}</td>
              <td>{Math.round(r.delayH)} sa</td>
            </tr>
          ))}</tbody>
        </table>
      )}
      <p className="hint">Fırtınaları tüm senaryolarda gemiler hava tahmininden bilir; fark yalnızca gemi ihbar ağından gelir. "Ek süre" dikkatli geçiş ve beklemelerin toplamıdır, güvenlik için ödenen bedeldir.</p>
    </section>
  )
}

function Sweep({ sweep }) {
  if (!sweep) return <section><h3>Röle aralığı ne olmalı?</h3><p className="hint">Hesaplanıyor…</p></section>
  const max = Math.max(...sweep.map((r) => r.localBlind), 1)
  return (
    <section>
      <h3>Röle aralığı ne olmalı?</h3>
      <p className="hint" style={{ marginTop: 0 }}>Uydusu olmayan gemiler, yalnızca röle + gemiden gemiye.</p>
      <div className="sweep">
        {sweep.map((r) => (
          <div key={r.spacingKm} className="sw-row">
            <span className="sw-d">{r.spacingKm < 1 ? '100 m' : `${r.spacingKm} km`}</span>
            <span className="sw-n">{r.nodes.toLocaleString('tr-TR')} cihaz</span>
            <span className="sw-bar"><i style={{ width: `${(r.localBlind / max) * 100}%` }} /></span>
            <span className="sw-v">{r.localBlind}</span>
          </div>
        ))}
      </div>
      <p className="hint">Menzil 20 km olduğundan ~40 km aralıktan sıkı yerleştirmek sonucu değiştirmez; 100 m aralık yüz binlerce cihaz demektir.</p>
    </section>
  )
}

function Feed({ sim, world, step }) {
  const items = sim.events.filter((e) => e.step <= step && ['report', 'enc-blind', 'enc-warned', 'hold'].includes(e.kind)).slice(-9).reverse()
  const name = (i) => world.ships[i]?.name ?? '—'
  const hz = (i) => HAZARD_TYPES[world.hazards[i]?.type]
  const deliveriesSoFar = sim.events.filter((e) => e.step <= step && ['v2v', 'sat', 'node', 'voice', 'port'].includes(e.kind)).length
  return (
    <section>
      <h3>Olay akışı</h3>
      <p className="hint" style={{ marginTop: 0 }}>Şu ana kadar {deliveriesSoFar} ihbar başka bir gemiye ulaştı.</p>
      <ol className="feed">
        {items.length === 0 && <li className="hint">Henüz olay yok. ▶ ile başlat.</li>}
        {items.map((e, i) => {
          const h = hz(e.hid)
          let txt
          if (e.kind === 'report') txt = <><b>{name(e.a)}</b> {h?.label.toLowerCase()} gördü ve konumunu bildirdi.</>
          else if (e.kind === 'enc-blind') txt = <><b>{name(e.a)}</b> uyarı almadan {h?.label.toLowerCase()} bölgesine girdi.</>
          else if (e.kind === 'enc-warned') txt = <><b>{name(e.a)}</b> önceden haberdardı, {h?.label.toLowerCase()} bölgesini yavaşlayarak geçti.</>
          else txt = <><b>{name(e.a)}</b> fırtına nedeniyle {e.port ? 'kalkışı erteledi' : 'denizde bekliyor'}.</>
          return (
            <li key={i} className={e.kind}>
              <span className="feed-t">{fmtStep(e.step).replace('Gün ', 'G')}</span>
              <span className="feed-i" aria-hidden="true">{h?.icon}</span>
              <span>{txt}</span>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
