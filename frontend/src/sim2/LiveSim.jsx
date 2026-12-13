import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORIES, MAST_SPEC, MODULE_RANGE_KM, PLACES, SAFE_KM } from './data.js'
import { NAV_STATUS, STATUS, aisInterval, simulate, toLL, toXY } from './model.js'
import { RULES, STATION_SOURCE } from './refs.js'
import { parseAisCsv } from './ais.js'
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
  const [ais, setAis] = useState({ ships: [], warnings: [], error: null, file: null })
  const sim = useMemo(() => simulate(hw.liveEvents, ais.ships), [hw.liveEvents, ais.ships])
  const [hour, setHour] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(6)
  const [autoPause, setAutoPause] = useState(true)
  const [view, setView] = useState('2d')
  const [sel, setSel] = useState(null) // {kind, id}
  const [layers, setLayers] = useState({ crumbs: true, ranges: false, routes: true, meteo: true, links: true, areas: true, stations: true })
  const [showLayers, setShowLayers] = useState(false)
  const [focusReq, setFocusReq] = useState(null)
  const hourRef = useRef(0)
  hourRef.current = hour

  const maxH = sim.hours
  const frameIdx = Math.min(sim.frames.length - 1, Math.max(0, Math.floor(hour * 60) || 0))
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
            <span>Antarktika Yarımadası: Güney Shetland → Horseshoe Adası</span>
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
                  <label><input type="checkbox" checked={layers.areas} onChange={(e) => setLayers({ ...layers, areas: e.target.checked })} /> Koruma alanları (ASPA / ASMA)</label>
                  <label><input type="checkbox" checked={layers.stations} onChange={(e) => setLayers({ ...layers, stations: e.target.checked })} /> Bilim istasyonları (COMNAP)</label>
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
          <Overview sim={sim} hour={hour} frame={frame} pins={livePins} onSelect={select} ais={ais} setAis={setAis} />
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
      <span><i className="lg-stn" />İstasyon</span>
      <span><i className="lg-aspa" />ASPA</span>
      <span><i className="lg-asma" />ASMA</span>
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

function AisImport({ ais, setAis }) {
  const [busy, setBusy] = useState(false)
  const load = (text, file) => {
    try {
      const r = parseAisCsv(text)
      setAis({ ships: r.ships, warnings: r.warnings, error: null, file })
    } catch (e) { setAis({ ships: [], warnings: [], error: e.message, file }) }
  }
  const sample = async () => {
    setBusy(true)
    try { load(await (await fetch(import.meta.env.BASE_URL + 'ornek_ais_izi.csv')).text(), 'ornek_ais_izi.csv (sentetik örnek)') }
    finally { setBusy(false) }
  }
  return (
    <div className="ais-box">
      <h3>AIS izi oynat</h3>
      <p className="hint">MarineTraffic ya da NOAA biçiminde bir CSV yükleyin (MMSI, LAT, LON, SPEED, COURSE, TIMESTAMP). Gemi kayıtlı izini izler; direkler ve koruma alanı kontrolü ona da uygulanır.</p>
      <div className="ais-actions">
        <label className="btn-ghost ais-file">CSV seç
          <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) load(await f.text(), f.name); e.target.value = '' }} />
        </label>
        <button className="btn-ghost" onClick={sample} disabled={busy}>Örnek izi yükle</button>
        {ais.ships.length > 0 && <button className="btn-ghost" onClick={() => setAis({ ships: [], warnings: [], error: null, file: null })}>Kaldır</button>}
      </div>
      {ais.error && <p className="ais-err">{ais.file}: {ais.error}</p>}
      {ais.ships.length > 0 && <p className="ais-ok">{ais.file}: {ais.ships.length} gemi, {ais.ships.reduce((n, s) => n + s.track.length, 0)} kayıt yüklendi.</p>}
      {ais.warnings.map((w) => <p key={w} className="hint">{w}</p>)}
    </div>
  )
}

function Sources() {
  return (
    <details className="src-box">
      <summary>Veri kaynakları</summary>
      <ul>
        <li><b>Bilim istasyonları:</b> {STATION_SOURCE}. Haritadaki 44 açık tesisin adı, ülkesi, dönemi ve konumu bu veri setinden.</li>
        <li><b>Koruma alanları:</b> Antarktika Antlaşması ASPA/ASMA yönetim planlarındaki merkez koordinatları. Sınırlar daire/kutu olarak yaklaşık çizildi; ASPA 152 ve 153, 2024'te ASPA 182 olarak birleştirildi.</li>
        <li><b>Kıyı çizgisi:</b> Natural Earth 10 m.</li>
        <li><b>AIS:</b> Gemi alanları ITU-R M.1371 A sınıfı mesaj içeriğine göre (MMSI, SOG, COG, seyir durumu). Senaryo gemileri ve MMSI'leri kurgusaldır; gerçek iz CSV ile yüklenebilir.</li>
        <li><b>Hava/deniz ölçümleri:</b> senaryo için üretilmiş örnek değerler.</li>
      </ul>
    </details>
  )
}

function Overview({ sim, hour, frame, pins, onSelect, ais, setAis }) {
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
      <p className="hint">{pins.length} aktif işaret · {sim.modules.length} kıyı direği (en az 50 km arayla; {sim.modules.filter((m) => m.host).length} tanesi mevcut bilim istasyonlarında)</p>
      <AisImport ais={ais} setAis={setAis} />
      <Sources />
    </div>
  )
}

function Detail({ sim, sel, hour, frame, hw, onClose, onSelect, onFocus }) {
  if (sel.kind === 'pin') return <PinDetail pin={sim.pins.find((p) => p.id === sel.id)} sim={sim} hour={hour} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  if (sel.kind === 'ship') return <ShipDetail sim={sim} id={sel.id} hour={hour} frame={frame} hw={hw} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  if (sel.kind === 'station') return <StationDetail sim={sim} id={sel.id} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
  if (sel.kind === 'area') return <AreaDetail sim={sim} id={sel.id} hour={hour} onClose={onClose} onSelect={onSelect} onFocus={onFocus} />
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
      {pin.area && <p className="dt-effect">Koruma alanı: <button className="link" onClick={() => onSelect({ kind: 'area', id: pin.area })}>alan bilgisi ve kurallar</button></p>}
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
  return (
    <div className="hw-block">
      <b>Donanım paketi</b>
      <dl>
        <dt>Düğüm</dt><dd>{hw.src}{hw.dir === 'rx' ? ` → alan kart ${hw.node}` : ' (bağlı kart gönderdi)'} · sıra #{hw.seq}</dd>
        <dt>Paketteki konum</dt><dd>{Number.isFinite(hw.lat) ? `${hw.lat.toFixed(4)}, ${hw.lon.toFixed(4)}` : '—'}</dd>
        <dt>Konum kaynağı</dt><dd>{hw.possrc === 'sim' ? 'SIM (simülasyondan gelen gemi konumu)' : 'SABİT (kartta tanımlı demo konum)'}</dd>
        <dt>RSSI</dt><dd>{hw.dir === 'rx' && hw.rssi ? `${hw.rssi} dBm` : '— (gönderen kart)'}</dd>
      </dl>
      <p className="hint">Haritada işaret, kartın temsil ettiği geminin o anki konumunda gösterilir. Kartlarda GPS yok; gerçek sistemde konum geminin seyir sisteminden (GPS/AIS) gelir. Kartlar arası ESP-NOW menzili birkaç yüz metredir: bu küçük ölçekli bir kanıttır, tasarımdaki ~30 km VHF menzili değildir.</p>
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
        <>
          <button className="primary hw-btn" disabled>Donanımı Bağla</button>
          <p className="hint">Web Serial yalnızca Chrome ve Edge'de çalışır. Yedek: klavyede 1–8 tuşları SİMÜLE işaret üretir.</p>
        </>
      )}
      {st && (
        <dl className="hw-stat">
          <dt>Düğüm</dt><dd>{st.node} · {sim_name(st.node) || '?'}</dd>
          <dt>Konum</dt><dd>{st.possrc === 'sim' ? 'SIM' : 'SABİT'}</dd>
          <dt>tx / rx</dt><dd>{st.tx} / {st.rx}</dd>
          <dt>Son RSSI</dt><dd>{st.rssi ? `${st.rssi} dBm` : '—'}</dd>
        </dl>
      )}
      {Object.keys(hw.env || {}).sort().map((src) => <SensorMini key={src} rec={hw.env[src]} />)}
      <p className="hw-note">Küçük ölçekli kanıt (ESP-NOW, birkaç yüz m). Klavye 1–8: donanımsız SİMÜLE işaret.</p>
    </div>
  )
}

// ---- Gemi sensörü (gerçek ölçüm: DHT22 + BMP280 + MH-RD) ----
const nodeOfShip = (shipId) => Object.keys(NODE_SHIP).find((k) => NODE_SHIP[k] === shipId)
const fmtNum = (v, dec, unit) => (v === null || v === undefined || Number.isNaN(v) ? '—' : `${Number(v).toFixed(dec).replace('.', ',')}${unit}`)
const isFresh = (rec) => rec && Date.now() - rec.at < 12000

function useNow(ms = 1000) {
  const [, setT] = useState(0)
  useEffect(() => { const id = setInterval(() => setT((x) => x + 1), ms); return () => clearInterval(id) }, [ms])
}

function SensorMini({ rec }) {
  useNow(2000)
  if (!rec) return null
  const fresh = isFresh(rec)
  const t = rec.t_dht ?? rec.t_bmp
  return (
    <div className={`hw-env ${rec.anomaly ? 'alarm' : ''} ${fresh ? '' : 'stale'}`}>
      <div className="hw-env-h">
        <b>{sim_name(rec.src) || rec.src} sensörü</b>
        <span>{fresh ? (rec.src === rec.node ? 'yerel' : `radyo · ${rec.bytes} B`) : 'veri yok'}</span>
      </div>
      <div className="hw-env-v">
        <span>{fmtNum(t, 1, ' °C')}</span>
        <span>{fmtNum(rec.rh, 0, ' %')}</span>
        <span>{fmtNum(rec.p_hpa, 1, ' hPa')}</span>
        <span>{rec.sensors?.rain ? (rec.wet ? 'ıslak' : 'kuru') : '—'}</span>
      </div>
      {rec.anomaly ? <div className="hw-env-a">Eşik aşıldı: {String(rec.anomaly_text || '').trim().toLowerCase()}</div> : null}
    </div>
  )
}

function SensorBlock({ hw, shipId }) {
  useNow(2000)
  const node = nodeOfShip(shipId)
  const rec = node && hw.env?.[node]
  if (!rec) return null
  const hist = hw.envHist?.[node] || []
  const series = (k) => hist.map((x) => x[k]).filter((v) => v !== null && v !== undefined && !Number.isNaN(v))
  const fresh = isFresh(rec)
  const t = rec.t_dht ?? rec.t_bmp
  return (
    <div className={`hw-block hw-sensor ${rec.anomaly ? 'alarm' : ''}`}>
      <b>Gemi sensörü (gerçek ölçüm)</b>
      <p className="hint">{fresh
        ? `PolarPulse düğümü ${node} · ${rec.src === rec.node ? 'laptopa bağlı karttan' : `radyo ile ${rec.bytes} byte'lık özet paket, ${rec.rssi} dBm`}`
        : 'Son 12 saniyedir ölçüm gelmedi (kart kapalı ya da menzil dışı).'}</p>
      <dl>
        <dt>Sıcaklık</dt><dd>{fmtNum(t, 1, ' °C')} <Spark data={series('t')} color="#E8562A" unit="°C" dec={1} /></dd>
        <dt>Nem</dt><dd>{fmtNum(rec.rh, 0, ' %')} <Spark data={series('rh')} color="#2C6FA6" unit="%" /></dd>
        <dt>Basınç</dt><dd>{fmtNum(rec.p_hpa, 1, ' hPa')} <Spark data={series('p')} color="#14243A" unit="hPa" dec={1} /></dd>
        <dt>Yüzey</dt><dd>{rec.sensors?.rain ? (rec.wet ? 'Islak (yağış / sprey)' : 'Kuru') : '—'}</dd>
        <dt>Durum</dt><dd>{rec.anomaly ? `Eşik aşıldı: ${String(rec.anomaly_text || '').trim().toLowerCase()}` : 'Normal'}</dd>
      </dl>
      <p className="hint">DHT22 (sıcaklık, nem), BMP280 (basınç), MH-RD (yüzey ıslaklığı). Eşik aşılınca düğüm kendiliğinden "Hava değişimi" uyarısı üretir. Eşikler demo için küçültülmüştür; gerçek direk eşiği ör. 3 saatte 4 hPa basınç düşüşüdür.</p>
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
      <details className="ais-msg">
        <summary>AIS yayını {s.imported ? '(içe aktarılan iz)' : '(kurgusal MMSI)'}</summary>
        <dl>
          <dt>MMSI</dt><dd>{s.mmsi}{s.flag && s.flag !== '—' ? ` · ${s.flag} bayraklı` : ''}</dd>
          <dt>Seyir durumu</dt><dd>{NAV_STATUS[f.status]}</dd>
          <dt>SOG / COG</dt><dd>{(f.kn || 0).toFixed(1).replace('.', ',')} knot · {Math.round(f.cog ?? 0)}°</dd>
          <dt>Konum</dt><dd>{fmtLL(...toLL(f.x, f.y))}</dd>
          <dt>Rapor aralığı</dt><dd>{aisInterval(f.status, f.kn)}</dd>
        </dl>
        <p className="hint">AIS yalnızca gemi kimliğini ve hareketini yayınlar. PolarPulse bunun üstüne olay işaretlerini (hava, buz, hayvan, koruma alanı) ve direk ölçümlerini ekler.</p>
      </details>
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
      <SensorBlock hw={hw} shipId={id} />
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
  const ser = sim.series[id] || []
  const idx = Math.min(ser.length - 1, Math.max(0, Math.floor(hour * 6) || 0))
  const r = ser[idx]
  const past = ser.slice(Math.max(0, idx - 72), idx + 1)
  const r3 = ser[Math.max(0, idx - 18)]
  const linked = sim.ships.map((s, i) => ({ s, f: frame[i] })).filter(({ f }) => f.links?.includes(id))
  const reports = sim.pins.filter((p) => p.by === id && p.t <= hour)
  const [spec, setSpec] = useState(false)
  if (!r) return null   // ölçüm yoksa paneli boş bırak, çökme
  return (
    <div className="dt">
      <PanelHead chip="Kıyı direği" color="#2F7A57" soft="#DCEFE5" icon="📡" title={m.name}
        sub={`${fmtLL(m.lat, m.lon)} · deniz feneri gerektirmeyen düşük maliyetli istasyon`} onClose={onClose} />
      <p className="dt-host">{m.host
        ? <>Konum: <button className="link" onClick={() => onSelect({ kind: 'station', id: m.host.id })}>{m.host.name}</button> ({m.host.country}, {m.host.season.toLowerCase()}) yanında. Enerji, bakım ve personel istasyondan.</>
        : <>Bağımsız direk: rotada istasyonsuz kalan boşluğu kapatıyor. Hiçbir ASPA'nın içinde değil.</>}
        {m.areas.length > 0 && <> {m.areas.join(', ')} içinde; kurulum yönetim planına uygun yapılmalı.</>}</p>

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

function StationDetail({ sim, id, onClose, onSelect, onFocus }) {
  const st = sim.stations.find((x) => x.id === id)
  if (!st) return null
  const mast = sim.modules.find((m) => m.host?.id === id)
  return (
    <div className="dt">
      <PanelHead chip="Bilim istasyonu · COMNAP" color="#1F4E79" soft="#DFE9F3" icon="🏠" title={st.name} sub={`${st.country} · ${st.type} · ${st.season}`} onClose={onClose} />
      <div className="dt-stats">
        <div><b>{st.pop ?? '—'}</b><span>Yaz nüfusu</span></div>
        <div><b>{st.est ?? '—'}</b><span>Kuruluş</span></div>
        <div><b>{fmtLL(st.lat, st.lon)}</b><span>Konum</span></div>
      </div>
      {mast
        ? <p className="hint">Bu istasyonun yanında bir PolarPulse direği var: <button className="link" onClick={() => onSelect({ kind: 'module', id: mast.id })}>{mast.name}</button>. Direk enerjiyi ve bakımı istasyondan alır.</p>
        : <p className="hint">Bu istasyonda direk yok: rotaya {'>'} 25 km uzak ya da 50 km içinde başka bir direk var.</p>}
      <div className="dt-actions"><button className="primary" onClick={() => onFocus(st.xy)}>Haritada göster</button></div>
    </div>
  )
}

function AreaDetail({ sim, id, hour, onClose, onSelect, onFocus }) {
  const a = sim.areas.find((x) => x.id === id)
  if (!a) return null
  const rule = RULES[a.kind]
  const pins = sim.pins.filter((p) => p.area === id && p.t <= hour)
  return (
    <div className="dt">
      <PanelHead chip={`${a.kind} · ${rule.label}`} color={rule.color} soft="#F3E6EF" icon={a.kind === 'ASPA' ? '⛔' : '🛡️'} title={`${a.code} ${a.name}`}
        sub={a.marine ? 'Deniz alanı içeriyor' : 'Kara alanı'} onClose={onClose} />
      <p>{a.why}</p>
      <p className="dt-rule"><b>Kural:</b> {rule.entry}</p>
      {a.note && <p className="hint">Not: {a.note}.</p>}
      <p className="hint">Haritadaki sınır yaklaşıktır. Kesin sınır için Antarktika Antlaşması Sekreteryası'ndaki yönetim planına bakılmalı.</p>
      {pins.length > 0 && <><h3>Bu alan için verilen uyarılar</h3>
        <ul className="ov-list">{pins.map((p) => (
          <li key={p.id}><button onClick={() => onSelect({ kind: 'pin', id: p.id })}><span className="ov-ic" style={{ background: CATEGORIES.rule.soft }}>{p.icon}</span><span><b>{p.title}</b><em>{clock(p.t)}</em></span></button></li>
        ))}</ul></>}
      <div className="dt-actions"><button className="primary" onClick={() => onFocus(a.xy)}>Haritada göster</button></div>
    </div>
  )
}
