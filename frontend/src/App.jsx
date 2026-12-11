import { useEffect, useState } from 'react'
import { api } from './api.js'
import ChartMap from './ChartMap.jsx'
import LiveSim from './sim2/LiveSim.jsx'
import Timeline from './Timeline.jsx'
import { AgriPanel, DecisionRail, LivePanel, ModelPanel, PointInspector } from './Panels.jsx'

const CASE = 'campbell-2018'
const TABS = [
  ['sim', 'Canlı harita simülasyonu'],
  ['case', 'Mayıs 2018 fırtınası'],
  ['live', 'Canlı tahmin'],
  ['agri', 'Tarım'],
  ['model', 'Model doğrulama'],
]

export default function App() {
  const [tab, setTab] = useState('sim')
  const [meta, setMeta] = useState(null)
  const [caseMeta, setCaseMeta] = useState(null)
  const [frames, setFrames] = useState(null)
  const [err, setErr] = useState(null)
  const [t, setT] = useState(0)
  const [layer, setLayer] = useState('risk')
  const [route, setRoute] = useState('bluff-campbell')
  const [vessel, setVessel] = useState('fishing')
  const [depart, setDepart] = useState(null)
  const [voyage, setVoyage] = useState(null)
  const [picked, setPicked] = useState(null)

  useEffect(() => {
    Promise.all([api.meta(), api.caseMeta(CASE)])
      .then(([m, c]) => { setMeta(m); setCaseMeta(c.meta) })
      .catch((e) => setErr(String(e.message || e)))
  }, [])

  useEffect(() => {
    setFrames(null)
    api.frames(CASE, vessel).then((f) => {
      setFrames(f)
      setDepart((d) => d ?? f.times.find((s) => s.startsWith('2018-05-06T12')) ?? f.times[0])
      setT((x) => x || Math.max(0, f.times.findIndex((s) => s.startsWith('2018-05-06T00'))))
    }).catch((e) => setErr(String(e.message || e)))
  }, [vessel])

  const synthetic = caseMeta?.source === 'synthetic-placeholder'
  const obs = caseMeta?.observations

  return (
    <div className="app">
      <header className="top">
        <div className="brand">
          <span className="mark" aria-hidden="true" />
          <span className="name">PolarPulse</span>
          <span className="tag">Sefer karar konsolu</span>
        </div>
        <nav className="tabs" aria-label="Bölümler">
          {TABS.map(([k, label]) => (
            <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)} aria-current={tab === k}>{label}</button>
          ))}
        </nav>
        {caseMeta && tab === 'case' && (
          <span className={`source ${synthetic ? 'warn' : ''}`} title={caseMeta.source_note}>
            {synthetic ? 'Sentetik örnek veri — gerçek ERA5 için scripts/fetch_case.py' : 'Veri: ERA5 + ERA5-Ocean + NOAA AAO'}
          </span>
        )}
      </header>

      {err && tab !== 'sim' && <p className="error banner">Backend'e ulaşılamadı ({err}). <code>cd backend && uvicorn app.main:app --port 8000</code></p>}

      {tab === 'case' && (
        <main className="case">
          <div className="stage">
            <div className="layers" role="radiogroup" aria-label="Harita katmanı">
              {[['risk', 'Risk'], ['hs', 'Dalga'], ['wind', 'Rüzgâr']].map(([k, l]) => (
                <button key={k} role="radio" aria-checked={layer === k} className={layer === k ? 'on' : ''} onClick={() => setLayer(k)}>{l}</button>
              ))}
            </div>
            <ChartMap frames={frames} t={t} layer={layer} buoy={caseMeta?.buoy} voyage={voyage}
              ports={meta?.ports} routeWps={meta?.routes?.[route]?.waypoints} onPick={setPicked} picked={picked} />
            {picked && frames && (
              <PointInspector caseId={CASE} picked={picked} time={frames.times[t]} vessel={vessel} onClose={() => setPicked(null)} />
            )}
            <Timeline frames={frames} t={t} setT={setT} buoy={caseMeta?.buoy} voyage={voyage} observedHs={obs?.hs_m} />
          </div>
          <DecisionRail meta={meta} caseId={CASE} frames={frames} route={route} setRoute={setRoute}
            vessel={vessel} setVessel={setVessel} depart={depart} setDepart={setDepart}
            onVoyage={setVoyage} setT={setT} />
        </main>
      )}
      {tab === 'sim' && <LiveSim />}
      {tab === 'live' && <LivePanel meta={meta} />}
      {tab === 'agri' && <AgriPanel />}
      {tab === 'model' && <ModelPanel />}

      {tab === 'case' && obs && (
        <footer className="foot">
          8 Mayıs 2018'de Campbell Adası şamandırası {obs.hmax_m} m tekil dalga ve {obs.hs_m} m belirgin dalga yüksekliği ölçtü
          (Güney Yarımküre rekoru). Kaynak: {obs.sources[0]}.
        </footer>
      )}
    </div>
  )
}
