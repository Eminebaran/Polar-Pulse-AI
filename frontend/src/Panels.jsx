import { useEffect, useState } from 'react'
import { api } from './api.js'
import { colorFor } from './colors.js'
import { fmtTime, levelKey, pct, usd } from './format.js'

const VERDICT = {
  low: 'Sefere çıkabilir',
  medium: 'Önlem al ya da kalkışı kaydır',
  high: 'Limanda bekle',
}

export function Xai({ contributions, bias }) {
  if (!contributions?.length) return null
  const max = Math.max(1.5, ...contributions.map((c) => Math.abs(c.logit)))
  return (
    <div className="xai">
      <p className="xai-cap">Riski ne yükseltiyor, ne düşürüyor</p>
      {contributions.map((c) => (
        <div key={c.key} className="xai-row" title={c.note}>
          <span className="xai-label">{c.label}<em>{c.value} {c.unit}</em></span>
          <span className="xai-bar">
            <span className="xai-mid" />
            <span className={`xai-fill ${c.logit >= 0 ? 'up' : 'down'}`}
              style={{ width: `${(Math.abs(c.logit) / max) * 50}%`, [c.logit >= 0 ? 'left' : 'right']: '50%' }} />
          </span>
          <span className="xai-val">{c.logit >= 0 ? '+' : '−'}{Math.abs(c.logit).toFixed(1)}</span>
        </div>
      ))}
      <p className="xai-foot">Katkılar log-odds birimindedir; taban değer {bias ?? -2.2}. Toplam, lojistik fonksiyonla olasılığa çevrilir.</p>
    </div>
  )
}

export function DecisionRail({ meta, caseId, frames, route, setRoute, vessel, setVessel, depart, setDepart,
  onVoyage, setT }) {
  const [res, setRes] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [dayCost, setDayCost] = useState(null)
  const preset = meta?.routes?.[route]
  const departOptions = frames ? frames.times.filter((_, k) => k % 2 === 0 && k < frames.times.length - 24) : []

  const run = async () => {
    setBusy(true); setErr(null)
    try {
      const body = { route, vessel, depart, day_cost_usd: dayCost || null }
      const [d, v] = await Promise.all([api.decide(caseId, body), api.voyage(caseId, body)])
      setRes(d); onVoyage(v)
    } catch (e) { setErr(String(e.message || e)) } finally { setBusy(false) }
  }
  useEffect(() => { setDayCost(null) }, [vessel])
  useEffect(() => { if (frames && depart) run() }, [route, vessel, depart, frames]) // eslint-disable-line

  const watch = async (o) => {
    const v = await api.voyage(caseId, { route, vessel, depart: o.depart })
    onVoyage(v)
    const k = frames.times.findIndex((s) => new Date(s.replace('Z', '+00:00')) >= new Date(o.worst.time))
    if (k >= 0) setT(k)
  }

  const base = res?.options?.[0]
  const lk = levelKey(base?.max_risk)

  return (
    <aside className="rail">
      <section className="controls">
        <label>Rota
          <select value={route} onChange={(e) => { setRoute(e.target.value); setVessel(meta.routes[e.target.value].vessel) }}>
            {Object.entries(meta?.routes ?? {}).map(([k, r]) => <option key={k} value={k}>{r.title}</option>)}
          </select>
        </label>
        <div className="two">
          <label>Gemi tipi
            <select value={vessel} onChange={(e) => setVessel(e.target.value)}>
              {Object.entries(meta?.vessels ?? {}).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label>Planlanan kalkış
            <select value={depart ?? ''} onChange={(e) => setDepart(e.target.value)}>
              {departOptions.map((s) => <option key={s} value={s}>{fmtTime(s)}</option>)}
            </select>
          </label>
        </div>
        {preset && <p className="hint">{preset.story} · {preset.speed_kn} knot</p>}
      </section>

      {err && <p className="error">API'ye ulaşılamadı: {err}. Backend çalışıyor mu? (uvicorn app.main:app --port 8000)</p>}

      {base && (
        <section className={`verdict v-${lk}`} aria-live="polite">
          <p className="verdict-word">{VERDICT[lk]}</p>
          <p className="verdict-sub">
            Bu kalkışla rotadaki en yüksek risk <strong>{pct(base.max_risk)}</strong>, {fmtTime(base.worst.time)} civarında:
            {' '}{base.worst.hs?.toFixed(1)} m dalga, {base.worst.wind?.toFixed(0)} m/s rüzgâr.
          </p>
          {res.recommendation && (
            <p className="verdict-rec">Öneri: <strong>{res.recommendation.action}</strong>
              {res.recommendation.cost_saving_usd > 0 && <> — tahmini beklenen maliyet farkı {usd(res.recommendation.cost_saving_usd)}</>}
            </p>
          )}
        </section>
      )}

      {busy && !base && <p className="hint">Hesaplanıyor…</p>}

      {base && <WorstXai caseId={caseId} worst={base.worst} vessel={vessel} />}

      {res?.options?.length > 0 && (
        <section className="options">
          <h3>Kalkışı kaydırırsak</h3>
          <table>
            <thead><tr><th>Kalkış</th><th>En yüksek risk</th><th>Gecikme</th><th>Beklenen maliyet</th><th /></tr></thead>
            <tbody>
              {res.options.map((o) => (
                <tr key={o.delay_h} className={o.delay_h === res.recommendation?.delay_h ? 'rec' : ''}>
                  <td>{o.delay_h === 0 ? 'Planlanan' : `+${o.delay_h} sa`}</td>
                  <td><span className="chip" style={{ background: colorFor('risk', o.max_risk) }} />{pct(o.max_risk)}</td>
                  <td>{usd(o.delay_cost_usd)}</td>
                  <td>{usd(o.total_cost_usd)}</td>
                  <td><button className="link" onClick={() => watch(o)}>İzle</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="inline">Günlük işletme maliyeti (USD)
            <input type="number" step="1000" value={dayCost ?? res.assumptions?.day_cost_usd ?? ''} onChange={(e) => setDayCost(+e.target.value)} onBlur={run} />
          </label>
          <p className="hint">Beklenen kayıp = en yüksek risk × gemi ve yük değeri ({usd(res.assumptions?.exposure_usd)}) × %{Math.round((res.assumptions?.damage_rate ?? 0) * 100)} hasar oranı. Bunlar kaba varsayımlardır, sektör verisiyle kalibre edilecek.</p>
        </section>
      )}
    </aside>
  )
}

function WorstXai({ caseId, worst, vessel }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    api.point(caseId, worst.lat, worst.lon, worst.time, vessel).then(setD).catch(() => setD(null))
  }, [caseId, worst.lat, worst.lon, worst.time, vessel])
  if (!d) return null
  return (
    <section>
      <h3>Neden? En riskli noktanın açıklaması</h3>
      <Xai contributions={d.contributions} bias={d.bias} />
      {d.ml_event_prob != null && <p className="hint">Öncül model: 48 saat içinde Hs ≥ 8 m olasılığı {pct(d.ml_event_prob)}</p>}
    </section>
  )
}

export function PointInspector({ caseId, picked, time, vessel, onClose }) {
  const [d, setD] = useState(null)
  useEffect(() => {
    if (!picked) return
    api.point(caseId, picked.lat, picked.lon, time, vessel).then(setD).catch(() => setD(null))
  }, [caseId, picked, time, vessel])
  if (!picked || !d) return null
  const c = d.conditions
  return (
    <div className="inspector">
      <button className="close" onClick={onClose} aria-label="Kapat">×</button>
      <p className="insp-title">{Math.abs(picked.lat)}°G {picked.lon > 180 ? `${(360 - picked.lon).toFixed(1)}°B` : `${picked.lon}°D`}</p>
      <p className="insp-risk" style={{ color: colorFor('risk', Math.max(d.risk, 0.5)) }}>Risk {pct(d.risk)} · {d.level.label}</p>
      <p className="hint">{c.hs?.toFixed(1)} m dalga · {c.wind?.toFixed(0)} m/s · {c.mslp?.toFixed(0)} hPa · {c.t2m?.toFixed(0)} °C</p>
      <Xai contributions={d.contributions} bias={d.bias} />
    </div>
  )
}

export function LivePanel({ meta }) {
  const [route, setRoute] = useState('lyttelton-mcmurdo')
  const [d, setD] = useState(null)
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try { setD(await api.liveVoyage({ route })) } catch (e) { setD({ error: String(e.message || e) }) }
    setBusy(false)
  }
  const lk = levelKey(d?.max_risk)
  return (
    <div className="panel">
      <h2>Canlı tahmin: şimdi kalkarsak</h2>
      <p className="lede">Open-Meteo 7 günlük rüzgâr, basınç, sıcaklık ve dalga tahmini ile NOAA günlük SAM indeksi kullanılır. İnternet gerektirir.</p>
      <div className="two">
        <select value={route} onChange={(e) => setRoute(e.target.value)}>
          {Object.entries(meta?.routes ?? {}).map(([k, r]) => <option key={k} value={k}>{r.title}</option>)}
        </select>
        <button className="primary" onClick={run} disabled={busy}>{busy ? 'Tahmin alınıyor…' : 'Şimdi kalkışı değerlendir'}</button>
      </div>
      {d?.error && <p className="error">{d.error}</p>}
      {d && !d.error && (
        <>
          <section className={`verdict v-${lk}`}>
            <p className="verdict-word">{VERDICT[lk]}</p>
            <p className="verdict-sub">En yüksek risk {pct(d.max_risk)} · {fmtTime(d.worst?.time)} · {d.worst?.explanation}</p>
          </section>
          <Xai contributions={d.worst?.contributions} />
          {d.sam?.latest && <p className="hint">Güncel SAM (AAO): {d.sam.latest.value.toFixed(2)} ({d.sam.latest.date})</p>}
          <ol className="legs">
            {d.track.filter((s) => s.risk != null).map((s, k) => (
              <li key={k}><span className="chip" style={{ background: colorFor('risk', s.risk) }} />
                {fmtTime(s.time)} · {s.lat.toFixed(1)}° · {s.hs?.toFixed(1) ?? '–'} m · {s.wind?.toFixed(0)} m/s · {pct(s.risk)}</li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}

const FARMS = [
  { name: 'Malatya — kayısı', lat: 38.35, lon: 38.31 },
  { name: 'Konya Ovası — buğday', lat: 37.87, lon: 32.48 },
  { name: 'Isparta — elma', lat: 37.76, lon: 30.55 },
  { name: 'Erzurum — mera/hayvancılık', lat: 39.9, lon: 41.27 },
]

export function AgriPanel() {
  const [farm, setFarm] = useState(FARMS[0])
  const [d, setD] = useState(null)
  useEffect(() => { setD(null); api.frost(farm.lat, farm.lon).then(setD).catch((e) => setD({ error: String(e.message || e) })) }, [farm])
  const ao = d?.ao?.latest
  return (
    <div className="panel">
      <h2>Kıta içi zirai don görünümü</h2>
      <p className="lede">16 günlük minimum sıcaklık tahmini ile Arktik Salınım (AO) bağlamı. Negatif AO, kutup havasının Avrasya içlerine sarkma olasılığını artırır.</p>
      <div className="farm-pick">
        {FARMS.map((f) => (
          <button key={f.name} className={f === farm ? 'on' : ''} onClick={() => setFarm(f)}>{f.name}</button>
        ))}
      </div>
      {d?.error && <p className="error">{d.error}</p>}
      {ao && <p className="ao">Güncel AO: <strong>{ao.value.toFixed(2)}</strong> ({ao.date}) — {ao.value < -1 ? 'güçlü negatif, soğuk hava sarkması riski yüksek' : ao.value < 0 ? 'negatif' : 'pozitif / nötr'}</p>}
      {d?.days && (
        <div className="frost">
          {d.days.map((x) => {
            const hgt = Math.max(4, (x.tmax - x.tmin) * 4)
            return (
              <div key={x.date} className={`frost-day f-${x.level.key}`} title={`${x.date}: ${x.level.label}`}>
                <span className="fd-max">{Math.round(x.tmax)}°</span>
                <span className="fd-bar" style={{ height: hgt }} />
                <span className="fd-min">{Math.round(x.tmin)}°</span>
                <span className="fd-date">{x.date.slice(8)}</span>
              </div>
            )
          })}
        </div>
      )}
      {d?.note && <p className="hint">{d.note}</p>}
    </div>
  )
}

export function ModelPanel() {
  const [m, setM] = useState(null)
  useEffect(() => { api.model().then(setM).catch(() => setM({ available: false })) }, [])
  if (!m) return <div className="panel"><p className="hint">Yükleniyor…</p></div>
  if (m.available === false) {
    return (
      <div className="panel">
        <h2>Öncül olay modeli</h2>
        <p className="lede">Model henüz eğitilmedi. İnternet olan bir bilgisayarda:</p>
        <pre>python scripts/fetch_training.py --points campbell,drake,south-indian{'\n'}python scripts/train_model.py</pre>
      </div>
    )
  }
  const s = m.scores
  const rows = [['PolarPulse (çok değişkenli)', s.polarpulse], ['Yalnız rüzgâr', s.wind_only], ['Kalıcılık (Hs ≥ 6 m)', s.persistence_hs6]]
  return (
    <div className="panel">
      <h2>Öncül olay modeli: {m.target}</h2>
      <p className="lede">{m.split}. Test kümesinde {m.n_test_events} fırtına başlangıcı. {m.note}</p>
      <table className="metrics">
        <thead><tr><th>Yöntem</th><th>AUC</th><th>Ort. kesinlik</th><th>İsabet</th><th>Yanlış alarm</th></tr></thead>
        <tbody>{rows.map(([n, r]) => (
          <tr key={n}><td>{n}</td><td>{r.auc}</td><td>{r.avg_precision}</td><td>{pct(r.hit_rate)}</td><td>{pct(r.false_alarm_ratio)}</td></tr>
        ))}</tbody>
      </table>
      <p>Medyan önceden uyarı süresi: <strong>{m.lead_time.polarpulse.median_h ?? '–'} sa</strong> (kalıcılık: {m.lead_time.persistence_hs6.median_h ?? '–'} sa)</p>
      <h3>Değişken önemi (permütasyon, test kümesi)</h3>
      <div className="imp">
        {m.feature_importance.map((f) => (
          <div key={f.feature} className="imp-row"><span>{f.label}</span>
            <span className="imp-bar" style={{ width: `${Math.max(0, f.importance) / Math.max(...m.feature_importance.map((x) => x.importance), 1e-6) * 100}%` }} />
            <em>{f.importance.toFixed(3)}</em></div>
        ))}
      </div>
    </div>
  )
}
