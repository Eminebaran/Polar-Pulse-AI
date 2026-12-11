import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, MAST_SPEC, MODULE_RANGE_KM, PLACES, SAFE_KM } from './data.js'
import { STATUS, simulate, toLL, toXY } from './model.js'
import Map2D from './Map2D.jsx'
import { useHardwareMarks } from './hardware/useHardwareMarks.js'
import { HW_TYPES, NODE_SHIP } from './hardware/types.js'

const Scene3D = lazy(() => import('./Scene3D.jsx'))

// Hız: gerçek 1 saniyede geçen simülasyon dakikası
export const SPEEDS = [
  { v: 1, label: 'Çok yavaş', hint: '1 sn = 1 dk' },
  { v: 3, label: 'Yavaş', hint: '1 sn = 3 dk' },
  { v: 6, label: 'Normal', hint: '1 sn = 6 dk' },
  { v: 15, label: 'Hızlı', hint: '1 sn = 15 dk' },
  { v: 40, label: 'Çok hızlı', hint: '1 sn = 40 dk' },
]
const START_CLOCK = 7 // 1. gün 07:00

export const clock = (h) => {
  const t = h + START_CLOCK
  const d = Math.floor(t / 24) + 1
  const hh = Math.floor(t % 24), mm = Math.floor((t * 60) % 60)
  return `${d}. gün ${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}
export const fmtLL = (lat, lon) => `${Math.abs(lat).toFixed(2)}°G ${Math.abs(lon).toFixed(2)}°B`
export const fmtKm = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1).replace('.', ',')} km`)
export function nearestPlace(xy) {
  let best = null
  for (const p of PLACES) {
    const q = toXY(p.lat, p.lon)
    const d = Math.hypot(q[0] - xy[0], q[1] - xy[1])
    if (!best || d < best.d) best = { d, name: p.name }
  }
  return best
}

export default function LiveSim() {
  const ctxRef = useRef({})
  const hw = useHardwareMarks(ctxRef)
  const sim = useMemo(() => simulate(hw.liveEvents), [hw.liveEvents])
  const [hour, setHour] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(6)
  const [autoPause, setAutoPause] = useState(true)
  const [view, setView] = useState('2d')
  const [sel, setSel] = useState(null) // {kind, id}
  const [layers, setLayers] = useState({ crumbs: true, ranges: false, routes: true, meteo: true, links: true })
  const [showLayers, setShowLayers] = useState(false)
  const [focusReq, setFocusReq] = useState(null)
  const hourRef = useRef(0)
  hourRef.current = hour

  const maxH = sim.hours
  const frameIdx = Math.min(sim.frames.length - 1, Math.max(0, Math.floor(hour * 60)))
  const frame = sim.frames[frameIdx]
  const livePins = sim.pins.filter((p) => p.t <= hour && hour < p.t + p.ttl)
  ctxRef.current = { sim, hour, frame, selectedShip: sel?.kind === 'ship' ? sel.id : null }

  // Yeni canlı/simüle işaret gelince onu seç
  const nLive = hw.liveEvents.length
  useEffect(() => {
    if (!nLive) return
    const last = [...sim.pins].reverse().find((p) => p.live || p.simulated)
    if (last) { setSel({ kind: 'pin', id: last.id }); setFocusReq({ xy: last.xy, at: Date.now() }) }
  }, [nLive]) // eslint-disable-line

  // Oynatma döngüsü
  useEffect(() => {
    if (!playing) return
    let raf, last = performance.now()
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      const prev = hourRef.current
      let next = Math.min(maxH, prev + (speed / 60) * dt)
      const ev = sim.pins.find((p) => p.t > prev && p.t <= next)
      if (ev && autoPause) {
        next = ev.t
        setHour(next); setPlaying(false); setSel({ kind: 'pin', id: ev.id })
        return
      }
      if (ev) setSel({ kind: 'pin', id: ev.id })
      setHour(next)
      if (next >= maxH) { setPlaying(false); return }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [playing, speed, autoPause, sim, maxH])

  const nextEvent = () => {
    const ev = sim.pins.find((p) => p.t > hour + 1e-6)
    if (ev) { setHour(ev.t); setSel({ kind: 'pin', id: ev.id }); setPlaying(false); setFocusReq({ xy: ev.xy, at: Date.now() }) }
  }
  const prevEvent = () => {
    const evs = sim.pins.filter((p) => p.t < hour - 1e-6)
    const ev = evs[evs.length - 1]
    if (ev) { setHour(ev.t); setSel({ kind: 'pin', id: ev.id }); setPlaying(false); setFocusReq({ xy: ev.xy, at: Date.now() }) }
  }

  const select = (s) => { setSel(s); if (s) setPlaying(false) }
  const MapView = view === '2d' ? Map2D : Scene3D
  const mapProps = { sim, hour, frame, pins: livePins, sel, onSelect: select, layers, focusReq }

  return (
    <main className="live">
      <div className="live-stage">
        <Suspense fallback={<div className="live-loading">3D görünüm yükleniyor…</div>}>
          <MapView {...mapProps} />
        </Suspense>

        <div className="live-top">
          <div className="live-clock">
            <strong>{clock(hour)}</strong>
            <span>Antarktika Yarımadası turizm koridoru</span>
          </div>
          <div className="live-top-right">
            <div className="seg-mini" role="radiogroup" aria-label="Görünüm">
              <button role="radio" aria-checked={view === '2d'} className={view === '2d' ? 'on' : ''} onClick={() => setView('2d')}>2D harita</button>
              <button role="radio" aria-checked={view === '3d'} className={view === '3d' ? 'on' : ''} onClick={() => setView('3d')}>3D</button>
            </div>
            <div className="layers-pop">
              <button className="btn-ghost" onClick={() => setShowLayers((x) => !x)} aria-expanded={showLayers}>Katmanlar</button>
              {showLayers && (
                <div className="layers-menu">
                  <label><input type="checkbox" checked={layers.routes} onChange={(e) => setLayers({ ...layers, routes: e.target.checked })} /> Gemi rotaları</label>
                  <label><input type="checkbox" checked={layers.crumbs} onChange={(e) => setLayers({ ...layers, crumbs: e.target.checked })} /> Kıyı mesafe haritası</label>
                  <label><input type="checkbox" checked={layers.meteo} onChange={(e) => setLayers({ ...layers, meteo: e.target.checked })} /> Meteoroloji (direk ölçümleri)</label>
                  <label><input type="checkbox" checked={layers.links} onChange={(e) => setLayers({ ...layers, links: e.target.checked })} /> Gemi–direk bağlantıları</label>
                  <label><input type="checkbox" checked={layers.ranges} onChange={(e) => setLayers({ ...layers, ranges: e.target.checked })} /> Direk menzilleri ({MODULE_RANGE_KM} km)</label>
                </div>
              )}
            </div>
          </div>
        </div>

        <Legend />
        <HardwareBox hw={hw} />
        <Toasts toasts={hw.toasts} />

        <Controls sim={sim} hour={hour} setHour={(h) => { setHour(h); }} playing={playing} setPlaying={setPlaying}
          speed={speed} setSpeed={setSpeed} autoPause={autoPause} setAutoPause={setAutoPause}
          nextEvent={nextEvent} prevEvent={prevEvent} onPick={(p) => { setHour(p.t); setSel({ kind: 'pin', id: p.id }); setPlaying(false) }} />
      </div>

      <aside className="live-panel">
        {sel ? (
          <Detail sim={sim} sel={sel} hour={hour} frame={frame} hw={hw} onClose={() => setSel(null)} onSelect={select}
            onFocus={(xy) => setFocusReq({ xy, at: Date.now() })} />
        ) : (
          <Overview sim={sim} hour={hour} frame={frame} pins={livePins} onSelect={select} />
        )}
      </aside>
    </main>
  )
}

function Legend() {
  return (
    <div className="live-legend" aria-label="Lejant">
      {Object.entries(CATEGORIES).map(([k, c]) => (
        <span key={k}><i className="lg-dot" style={{ background: c.color }} />{c.label}</span>
      ))}
      <span><i className="lg-ship" />Gemi</span>
      <span><i className="lg-mod" />Kıyı direği</span>
    </div>
  )
}

function Controls({ sim, hour, setHour, playing, setPlaying, speed, setSpeed, autoPause, setAutoPause, nextEvent, prevEvent, onPick }) {
  const max = sim.hours
  const ref = useRef(null)
  const scrub = (e) => {
    const r = ref.current.getBoundingClientRect()
    setHour(Math.max(0, Math.min(max, ((e.clientX - r.left) / r.width) * max)))
  }
  return (
    <div className="live-controls">
      <div className="lc-buttons">
        <button className="lc-step" onClick={prevEvent} aria-label="Önceki olay" title="Önceki olay">⏮</button>
        <button className="lc-play" onClick={() => { if (hour >= max) setHour(0); setPlaying(!playing) }} aria-label={playing ? 'Durdur' : 'Oynat'}>
          {playing ? '❚❚' : '▶'}
        </button>
        <button className="lc-step lc-next" onClick={nextEvent}>Sonraki olay ⏭</button>
      </div>
      <div className="lc-track" ref={ref} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); scrub(e) }}
        onPointerMove={(e) => e.buttons && scrub(e)} role="slider" aria-label="Zaman" aria-valuemin={0} aria-valuemax={max} aria-valuenow={hour}
        tabIndex={0} onKeyDown={(e) => { if (e.key === 'ArrowRight') setHour(Math.min(max, hour + 0.25)); if (e.key === 'ArrowLeft') setHour(Math.max(0, hour - 0.25)) }}>
        <div className="lc-rail"><div className="lc-fill" style={{ width: `${(hour / max) * 100}%` }} /></div>
        {sim.pins.map((p) => (
          <button key={p.id} className="lc-mark" style={{ left: `${(p.t / max) * 100}%`, background: CATEGORIES[p.cat].color }}
            title={`${clock(p.t)} — ${p.title}`} onPointerDown={(e) => e.stopPropagation()} onClick={() => onPick(p)} aria-label={p.title} />
        ))}
        <div className="lc-knob" style={{ left: `${(hour / max) * 100}%` }} />
      </div>
      <div className="lc-speed">
        <span className="lc-speed-label">Hız</span>
        <div className="seg-mini" role="radiogroup" aria-label="Simülasyon hızı">
          {SPEEDS.map((s) => (
            <button key={s.v} role="radio" aria-checked={speed === s.v} className={speed === s.v ? 'on' : ''} onClick={() => setSpeed(s.v)} title={s.hint}>{s.label}</button>
          ))}
        </div>
        <label className="lc-auto"><input type="checkbox" checked={autoPause} onChange={(e) => setAutoPause(e.target.checked)} /> Her olayda dur</label>
      </div>
    </div>
  )
}

function Overview({ sim, hour, frame, pins, onSelect }) {
  const recent = sim.pins.filter((p) => p.t <= hour).slice(-4).reverse()
  return (
    <div className="ov">
      <h2>Ne oluyor?</h2>
      <p className="ov-lede">Gemiler gördüklerini haritaya işaretliyor; kıyı direkleri hava ve deniz koşullarını ölçüp eşik aşılınca kendisi uyarı veriyor. İşaret bölgedeki diğer gemilere dakikalar içinde ulaşıyor. Ayrıntı için bir işarete, gemiye ya da direğe tıklayın.</p>

      <h3>Son işaretler</h3>
      {recent.length === 0 && <p className="hint">Henüz işaret yok. ▶ ile başlatın ya da "Sonraki olay"a basın.</p>}
      <ul className="ov-list">
        {recent.map((p) => (
          <li key={p.id}>
            <button onClick={() => onSelect({ kind: 'pin', id: p.id })}>
              <span className="ov-ic" style={{ background: CATEGORIES[p.cat].soft }}>{p.icon}</span>
              <span><b>{p.title}</b><em>{clock(p.t)} · {p.byName}</em></span>
            </button>
          </li>
        ))}
      </ul>

      <h3>Gemiler</h3>
      <ul className="ov-list">
        {sim.ships.map((s, i) => {
          const f = frame[i]
          return (
            <li key={s.id}>
              <button onClick={() => onSelect({ kind: 'ship', id: s.id })}>
                <span className={`ov-ship st-${f.status}`}>▲</span>
                <span><b>{s.name}</b><em>{STATUS[f.status]}{f.kn ? ` · ${f.kn} knot` : ''}</em></span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="hint">{pins.length} aktif işaret · {sim.modules.length} kıyı direği (en az 50 km arayla)</p>
    </div>
  )
}

function Detail({ sim, sel, hour, frame, hw, onClose, onSelect, onFocus }) {
  if (sel.kind === 'pin') return <PinDetail pin={sim.pins.find((p) => p.id === sel.id)} sim={sim} hour={hour} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  if (sel.kind === 'ship') return <ShipDetail sim={sim} id={sel.id} hour={hour} frame={frame} hw={hw} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  if (sel.kind === 'module') return <ModuleDetail sim={sim} id={sel.id} frame={frame} hour={hour} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  return null
}

function PanelHead({ chip, color, soft, icon, title, sub, onClose }) {
  return (
    <div className="dt-head">
      <button className="dt-back" onClick={onClose}>← Genel bakış</button>
      <span className="dt-chip" style={{ color, background: soft }}>{chip}</span>
      <h2><span className="dt-icon" aria-hidden="true">{icon}</span>{title}</h2>
      {sub && <p className="dt-sub">{sub}</p>}
    </div>
  )
}

function PinDetail({ pin, sim, hour, onClose, onSelect, onFocus }) {
  const [more, setMore] = useState(false)
  if (!pin) return null
  const c = CATEGORIES[pin.cat]
  const ll = toLL(pin.xy[0], pin.xy[1])
  const place = nearestPlace(pin.xy)
  const left = pin.ttl > 100 ? null : Math.max(0, pin.t + pin.ttl - hour)
  const reached = pin.deliveries.filter((d) => d.at <= hour)
  return (
    <div className="dt">
      <PanelHead chip={c.label} color={c.color} soft={c.soft} icon={pin.icon} title={pin.title}
        sub={`${clock(pin.t)} · ${place.d < 15 ? place.name + ' yakını' : fmtLL(ll[0], ll[1])}`} onClose={onClose} />
      {(pin.live || pin.simulated) && (
        <p className={`live-badge ${pin.simulated ? 'sim' : ''}`}>{pin.simulated ? 'SİMÜLE · donanım yok' : 'CANLI · donanım'}</p>
      )}
      <p className="dt-text">{pin.detail}</p>
      {pin.hw && <HwBlock hw={pin.hw} />}
      {pin.sensor && <p className="dt-effect">Bu uyarı bir kıyı direğinin ölçümünden otomatik üretildi (eşik aşıldı).</p>}
      {pin.advice && <div className="dt-advice" style={{ borderColor: c.color }}><b>Öneri</b>{pin.advice}</div>}
      {pin.effect && <p className="dt-effect">Uyarıyı alan gemiler {pin.effect.radiusKm} km içinde hızı {pin.effect.slowKn} knot'a düşürüyor.</p>}

      <h3>Kimlere ulaştı? <span className="dt-count">{reached.length}/{pin.deliveries.length}</span></h3>
      <ul className="dt-deliv">
        {pin.deliveries.map((d) => (
          <li key={d.ship} className={d.at <= hour ? 'ok' : ''}>
            <button className="link" onClick={() => onSelect({ kind: 'ship', id: d.ship })}>{d.name}</button>
            <span>{d.at <= hour ? `✓ ${Math.max(1, Math.round((d.at - pin.t) * 60))} dk sonra` : 'bekleniyor…'}</span>
          </li>
        ))}
      </ul>

      <div className="dt-actions">
        <button className="primary" onClick={() => onFocus(pin.xy)}>Haritada göster</button>
        <button className="btn-ghost" onClick={() => setMore((x) => !x)} aria-expanded={more}>{more ? 'Ayrıntıyı gizle' : 'Teknik ayrıntı'}</button>
      </div>
      {more && (
        <dl className="dt-more">
          <dt>Bildiren</dt><dd>{pin.byName} ({pin.byKind === 'ship' ? 'gemi' : 'kıyı direği'})</dd>
          <dt>Konum</dt><dd>{fmtLL(ll[0], ll[1])}</dd>
          <dt>Geçerlilik</dt><dd>{left == null ? 'Kalıcı bilgi (koloni yeri)' : `${left.toFixed(1).replace('.', ',')} saat kaldı`}</dd>
          <dt>İletim yolları</dt><dd>{[...new Set(pin.deliveries.map((d) => d.via))].join('; ')}</dd>
        </dl>
      )}
    </div>
  )
}

function DropMark({ hw, shipId }) {
  const node = hw.status?.node
  const viaHw = hw.connected
  return (
    <div className="drop-mark">
      <h3>İşaret bırak</h3>
      <div className="drop-grid">
        {Object.entries(HW_TYPES).map(([t, x]) => (
          <button key={t} onClick={() => (viaHw ? hw.sendType(Number(t)) : hw.simulate(Number(t), shipId))} title={x.label}>
            <span aria-hidden="true">{x.icon}</span>{x.label}
          </button>
        ))}
      </div>
      <p className="hint">{viaHw
        ? `Bağlı kart${node ? ` (${node})` : ''} üzerinden gerçek radyoyla gönderilir; işaret ${node && NODE_SHIP[node] ? sim_name(node) : 'kartın temsil ettiği gemi'} konumunda belirir.`
        : 'Donanım bağlı değil: bu gemiden SİMÜLE işaret üretilir.'}</p>
    </div>
  )
}
const sim_name = (node) => ({ A: 'Ice Petrel', B: 'Horseshoe Seferi' })[node]

function HwBlock({ hw }) {
  const gps = hw.fix && !hw.demo ? 'FIX' : hw.demo ? 'DEMO (sabit konum)' : 'NO FIX (son bilinen konum)'
  return (
    <div className="hw-block">
      <b>Donanım konumu (gerçek, Türkiye)</b>
      <dl>
        <dt>Düğüm</dt><dd>{hw.src}{hw.dir === 'rx' ? ` → alan kart ${hw.node}` : ' (bağlı kart gönderdi)'} · sıra #{hw.seq}</dd>
        <dt>GPS</dt><dd>{gps}</dd>
        <dt>Koordinat</dt><dd>{Number.isFinite(hw.lat) ? `${hw.lat.toFixed(5)}, ${hw.lon.toFixed(5)}` : '—'}</dd>
        <dt>RSSI</dt><dd>{hw.dir === 'rx' && hw.rssi ? `${hw.rssi} dBm` : '— (gönderen kart)'}</dd>
        {hw.gps_t ? <><dt>GPS zamanı</dt><dd>{new Date(hw.gps_t * 1000).toLocaleString('tr-TR')}</dd></> : null}
      </dl>
      <p className="hint">{hw.mode === 'offset'
        ? 'Haritadaki konum: gemi konumu + gerçek GPS yer değiştirmesi (ölçekli).'
        : 'Haritadaki konum simülasyon gemisine eşlendi ("gemiye bağla" modu). Kartlar arası ESP-NOW menzili birkaç yüz metredir; bu küçük ölçekli bir kanıttır, tasarımdaki ~30 km VHF menzili değildir.'}</p>
    </div>
  )
}

function HardwareBox({ hw }) {
  const st = hw.status
  return (
    <div className={`hw-box ${hw.connected ? 'on' : ''}`}>
      <div className="hw-row">
        <span className="hw-dot" aria-hidden="true" />
        <b>{hw.connMsg}</b>
      </div>
      {hw.supported ? (
        hw.connected
          ? <button className="btn-ghost hw-btn" onClick={hw.disconnect}>Bağlantıyı kes</button>
          : <button className="primary hw-btn" onClick={hw.connect}>Donanımı Bağla</button>
      ) : (
        <p className="hint">Web Serial yalnızca Chrome/Edge'de çalışır. Yedek: klavyede 1–8 tuşları SİMÜLE işaret üretir.</p>
      )}
      {st && (
        <dl className="hw-stat">
          <dt>Düğüm</dt><dd>{st.node} · {sim_name(st.node) || '?'}</dd>
          <dt>GPS</dt><dd>{st.fix ? `FIX · ${st.sats} uydu` : st.demo ? 'DEMO konum' : `NO FIX · ${st.sats} uydu`}</dd>
          <dt>tx / rx</dt><dd>{st.tx} / {st.rx}</dd>
          <dt>Son RSSI</dt><dd>{st.rssi ? `${st.rssi} dBm` : '—'}</dd>
        </dl>
      )}
      <div className="hw-mode">
        <div className="seg-mini" role="radiogroup" aria-label="Konum eşleme">
          <button role="radio" aria-checked={hw.mapMode === 'ship'} className={hw.mapMode === 'ship' ? 'on' : ''} onClick={() => hw.setMapMode('ship')}>Gemiye bağla</button>
          <button role="radio" aria-checked={hw.mapMode === 'offset'} className={hw.mapMode === 'offset' ? 'on' : ''} onClick={() => hw.setMapMode('offset')}>GPS ofseti</button>
        </div>
        {hw.mapMode === 'offset' && (
          <label className="hw-scale">Ölçek ×<input type="number" min="1" max="5000" value={hw.offsetScale} onChange={(e) => hw.setOffsetScale(Math.max(1, +e.target.value || 1))} /></label>
        )}
      </div>
      <p className="hw-note">Klavye 1–8: donanımsız SİMÜLE işaret</p>
    </div>
  )
}

function Toasts({ toasts }) {
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => <div key={t.id} className={`toast t-${t.kind}`}>{t.text}</div>)}
    </div>
  )
}

function ShipDetail({ sim, id, hour, frame, hw, onClose, onSelect, onFocus }) {
  const i = sim.ships.findIndex((s) => s.id === id)
  const s = sim.ships[i], f = frame[i]
  const mod = sim.modules.find((m) => m.id === f.module)
  const got = sim.pins.filter((p) => p.t <= hour && (p.by === id || p.deliveries.some((d) => d.ship === id && d.at <= hour))).slice(-6).reverse()
  const lvl = f.shoreKm < SAFE_KM.danger ? 'danger' : f.shoreKm < SAFE_KM.caution ? 'caution' : 'ok'
  return (
    <div className="dt">
      <PanelHead chip="Gemi" color="#14243A" soft="#E3E9ED" icon="🚢" title={s.name} sub={`${s.kind} · ${s.people}`} onClose={onClose} />
      <div className="dt-stats">
        <div><b>{STATUS[f.status]}</b><span>Durum</span></div>
        <div><b>{f.kn ? `${f.kn} knot` : '—'}</b><span>Hız</span></div>
        <div className={`shore-${lvl}`}><b>{mod ? fmtKm(f.shoreKm) : '—'}</b><span>Karaya mesafe</span></div>
      </div>
      <p className="hint">{f.links?.length ? `${f.links.length} kıyı direğiyle bağlantıda; karaya mesafeyi ${mod?.name} ölçüyor.` : 'Şu an hiçbir kıyı direğinin menzilinde değil; uydu üzerinden bağlı.'}</p>
      <h3>Aldığı uyarılar</h3>
      {got.length === 0 && <p className="hint">Henüz yok.</p>}
      <ul className="ov-list">
        {got.map((p) => (
          <li key={p.id}><button onClick={() => onSelect({ kind: 'pin', id: p.id })}>
            <span className="ov-ic" style={{ background: CATEGORIES[p.cat].soft }}>{p.icon}</span>
            <span><b>{p.title}</b><em>{p.by === id ? 'kendisi bildirdi' : clock(p.t)}</em></span>
          </button></li>
        ))}
      </ul>
      <div className="dt-actions"><button className="primary" onClick={() => onFocus([f.x, f.y])}>Haritada göster</button></div>
      <DropMark hw={hw} shipId={id} />
    </div>
  )
}

function Spark({ data, color, unit, dec = 0 }) {
  if (data.length < 2) return null
  const w = 150, h = 34, mn = Math.min(...data), mx = Math.max(...data), sp = mx - mn || 1
  const d = data.map((v, i) => `${i ? 'L' : 'M'}${(i / (data.length - 1)) * w},${h - 3 - ((v - mn) / sp) * (h - 6)}`).join('')
  return (
    <svg width={w} height={h} className="spark" aria-label={`son 12 saat: ${mn.toFixed(dec)}–${mx.toFixed(dec)} ${unit}`}>
      <path d={d} fill="none" stroke={color} strokeWidth="1.8" />
    </svg>
  )
}
const compass = (deg) => ['K', 'KD', 'D', 'GD', 'G', 'GB', 'B', 'KB'][Math.round(((deg % 360) + 360) % 360 / 45) % 8]

function ModuleDetail({ sim, id, frame, onClose, onSelect, onFocus, hour }) {
  const m = sim.modules.find((x) => x.id === id)
  const ser = sim.series[id]
  const idx = Math.min(ser.length - 1, Math.floor(hour * 6))
  const r = ser[idx]
  const past = ser.slice(Math.max(0, idx - 72), idx + 1)
  const r3 = ser[Math.max(0, idx - 18)]
  const linked = sim.ships.map((s, i) => ({ s, f: frame[i] })).filter(({ f }) => f.links?.includes(id))
  const reports = sim.pins.filter((p) => p.by === id && p.t <= hour)
  const [spec, setSpec] = useState(false)
  return (
    <div className="dt">
      <PanelHead chip="Kıyı direği" color="#2F7A57" soft="#DCEFE5" icon="📡" title={m.name}
        sub={`${fmtLL(m.lat, m.lon)} · deniz feneri gerektirmeyen düşük maliyetli istasyon`} onClose={onClose} />

      <h3>Su üstü: meteoroloji</h3>
      <div className="rd-grid">
        <div><b>{Math.round(r.wind)} knot</b><span>Rüzgâr ({compass(r.windDir)}'dan)</span><Spark data={past.map((x) => x.wind)} color="#2F6FB3" unit="knot" /></div>
        <div><b>{r.pressure.toFixed(0)} hPa</b><span>Basınç ({(r.pressure - r3.pressure >= 0 ? '+' : '') + (r.pressure - r3.pressure).toFixed(1)} / 3 sa)</span><Spark data={past.map((x) => x.pressure)} color="#5B1A3A" unit="hPa" /></div>
        <div><b>{r.airTemp.toFixed(1).replace('.', ',')} °C</b><span>Hava sıcaklığı</span></div>
        <div><b>{r.visibility >= 10 ? '10+ km' : fmtKm(r.visibility)}</b><span>Görüş</span></div>
      </div>
      <h3>Su altı: deniz</h3>
      <div className="rd-grid">
        <div><b>{r.current.toFixed(1).replace('.', ',')} knot</b><span>Akıntı ({compass(r.currentDir)} yönüne)</span><Spark data={past.map((x) => x.current)} color="#1F6F95" unit="knot" dec={1} /></div>
        <div><b>{r.waveH.toFixed(1).replace('.', ',')} m</b><span>Dalga yüksekliği</span></div>
        <div><b>{(r.seaLevel >= 0 ? '+' : '') + r.seaLevel.toFixed(2).replace('.', ',')} m</b><span>Su seviyesi (gelgit)</span></div>
        <div><b>{r.waterTemp.toFixed(1).replace('.', ',')} °C</b><span>Su sıcaklığı</span></div>
      </div>
      <p className="hint">Grafikler son 12 saati gösterir. Eşik aşılınca direk otomatik uyarı üretir: rüzgâr ≥ 28 knot, basınç 3 saatte ≥ 4 hPa düşüş, görüş &lt; 1 km, akıntı ≥ 2 knot.</p>

      <h3>Bağlı gemiler <span className="dt-count">{linked.length}</span></h3>
      {linked.length === 0 && <p className="hint">Menzilde gemi yok ({MODULE_RANGE_KM} km).</p>}
      <ul className="dt-deliv">
        {linked.map(({ s, f }) => (
          <li key={s.id} className="ok"><button className="link" onClick={() => onSelect({ kind: 'ship', id: s.id })}>{s.name}</button>
            <span>{f.module === id ? `karaya ${fmtKm(f.shoreKm)}` : 'bağlı'}</span></li>
        ))}
      </ul>

      {reports.length > 0 && <><h3>Bu direğin uyarıları</h3>
        <ul className="ov-list">{reports.map((p) => (
          <li key={p.id}><button onClick={() => onSelect({ kind: 'pin', id: p.id })}><span className="ov-ic" style={{ background: CATEGORIES[p.cat].soft }}>{p.icon}</span><span><b>{p.title}</b><em>{clock(p.t)}</em></span></button></li>
        ))}</ul></>}

      <div className="dt-actions">
        <button className="primary" onClick={() => onFocus(m.xy)}>Haritada göster</button>
        <button className="btn-ghost" onClick={() => setSpec((x) => !x)} aria-expanded={spec}>{spec ? 'Donanımı gizle' : 'Donanım'}</button>
      </div>
      {spec && Object.entries(MAST_SPEC).map(([grp, rows]) => (
        <div key={grp} className="dt-spec"><b>{grp}</b>
          <dl>{rows.map(([k, v]) => [<dt key={k}>{k}</dt>, <dd key={k + 'v'}>{v}</dd>])}</dl></div>
      ))}
    </div>
  )
}
