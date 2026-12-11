import { useEffect, useState } from 'react'

// Canlı harita içindeki öncül model kartı: backend'deki /model/outlook (gerçek güncel tahmin + eğitilmiş model)
const fmtT = (iso) => new Date(iso).toLocaleString('tr-TR', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const pct = (p) => `%${Math.round(p * 100)}`

function ProbChart({ series, alert }) {
  const w = 300, h = 70, n = series.length
  const x = (i) => (i / (n - 1)) * w, y = (p) => h - 4 - p * (h - 8)
  const d = series.map((s, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(s.p).toFixed(1)}`).join('')
  const days = series.map((s, i) => ({ i, t: s.time })).filter((s) => s.t.slice(11, 13) === '00')
  return (
    <svg viewBox={`0 0 ${w} ${h + 14}`} className="mo-chart" role="img" aria-label="Önümüzdeki günler için olasılık eğrisi">
      <rect x="0" y={y(1)} width={w} height={y(alert) - y(1)} className="mo-zone" />
      <line x1="0" x2={w} y1={y(alert)} y2={y(alert)} className="mo-alert" />
      {days.map((dd) => <g key={dd.i}><line x1={x(dd.i)} x2={x(dd.i)} y1="0" y2={h} className="mo-day" />
        <text x={x(dd.i) + 3} y={h + 11} className="mo-daylbl">{new Date(dd.t).toLocaleDateString('tr-TR', { weekday: 'short' })}</text></g>)}
      <path d={`${d}L${w},${h - 4}L0,${h - 4}Z`} className="mo-area" />
      <path d={d} className="mo-line" />
      <circle cx="0" cy={y(series[0].p)} r="3.5" className="mo-now" />
    </svg>
  )
}

export default function ModelOutlook() {
  const [st, setSt] = useState({ state: 'loading' })
  const load = async () => {
    setSt({ state: 'loading' })
    try {
      const r = await fetch('/api/model/outlook')
      const ct = r.headers.get('content-type') || ''
      if (!r.ok || !ct.includes('json')) throw new Error('backend')
      const d = await r.json()
      setSt(d.available ? { state: 'ok', d } : { state: 'nomodel', msg: d.message })
    } catch { setSt({ state: 'offline' }) }
  }
  useEffect(() => { load(); const id = setInterval(load, 30 * 60 * 1000); return () => clearInterval(id) }, [])

  if (st.state === 'loading') return <div className="mo"><p className="hint">Fırtına modeli yükleniyor…</p></div>
  if (st.state === 'offline') return (
    <div className="mo mo-off"><b>Fırtına modeli bağlı değil</b>
      <p className="hint">Backend'i başlatın: <code>cd backend</code> → <code>py -m uvicorn app.main:app --port 8000</code>, sonra <button className="link" onClick={load}>yeniden dene</button>.</p></div>
  )
  if (st.state === 'nomodel') return <div className="mo mo-off"><b>Fırtına modeli</b><p className="hint">{st.msg}</p></div>

  const d = st.d, p = d.peak48, warn = p.p >= d.alert
  const kn = (ms) => (ms == null ? '—' : `${Math.round(ms * 1.944)} kn`)
  return (
    <div className={`mo ${warn ? 'mo-warn' : 'mo-ok'}`}>
      <div className="mo-head"><b>Açık deniz fırtına modeli</b><span className="mo-tag">Gerçek veri · şimdi</span></div>
      <div className="mo-main">
        <strong>{pct(p.p)}</strong>
        <span>{d.point.name}: önümüzdeki {d.horizon_h} saatte ≥ {d.threshold_m} m dalga olasılığı (en yüksek: {fmtT(p.time)})</span>
      </div>
      <p className="mo-verdict">{warn
        ? `Drake geçişini erteleyin: model ${fmtT(d.first_alert.time)} itibarıyla fırtına bekliyor. Yarımadadan kuzeye dönecek gemiler korunaklı koyda beklesin.`
        : 'Geçiş penceresi uygun: önümüzdeki 48 saatte model fırtına beklemiyor.'}</p>
      <ProbChart series={d.series} alert={d.alert} />
      <div className="mo-now-row">
        <span>Şu an: dalga <b>{d.now.hs ?? '—'} m</b></span><span>rüzgâr <b>{kn(d.now.wind)}</b></span>
        <span>basınç <b>{d.now.mslp ?? '—'} hPa</b>{d.now.dp24 != null && ` (${d.now.dp24 > 0 ? '+' : ''}${d.now.dp24} / 24 sa)`}</span>
      </div>
      <details className="mo-more"><summary>Model nasıl çalışıyor?</summary>
        <p>HistGradientBoosting modeli, ERA5 yeniden analiz verisiyle "{d.horizon_h} saat içinde dalga ≥ {d.threshold_m} m olacak mı?" sorusuna eğitildi. Girdiler: dalga, rüzgâr, basınç ve 12/24 saatlik değişimi, sıcaklık, SAM (Antarktika salınımı) indeksi, mevsim. Kart her 30 dakikada güncel tahmin verisiyle yeniden hesaplanır.</p>
        {d.test?.auc != null && <p>Eğitimde görülmeyen test yıllarında ({d.test.split}): ROC-AUC <b>{d.test.auc}</b>, olayları yakalama <b>{pct(d.test.hit_rate)}</b>, yanlış alarm <b>{pct(d.test.false_alarm_ratio)}</b>{d.test.lead_median_h != null && <>, ortanca uyarı süresi <b>{d.test.lead_median_h} saat</b></>}.</p>}
        <p className="hint">Kaynak: {d.source}. Sahadaki kıyı direkleri kurulduğunda aynı model onların ölçümleriyle de beslenecek.</p>
      </details>
    </div>
  )
}
