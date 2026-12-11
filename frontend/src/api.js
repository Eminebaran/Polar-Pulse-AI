const BASE = import.meta.env.VITE_API || '/api'

async function req(path, opts = {}) {
  const r = await fetch(BASE + path, {
    headers: { 'Content-Type': 'application/json' }, ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`)
  return r.json()
}

export const api = {
  meta: () => req('/meta'),
  caseMeta: (id) => req(`/case/${id}`),
  frames: (id, vessel) => req(`/case/${id}/frames?vessel=${vessel}`),
  timeseries: (id, lat, lon, vessel) => req(`/case/${id}/timeseries?lat=${lat}&lon=${lon}&vessel=${vessel}`),
  voyage: (id, body) => req(`/case/${id}/voyage`, { method: 'POST', body }),
  decide: (id, body) => req(`/case/${id}/decide`, { method: 'POST', body }),
  point: (id, lat, lon, time, vessel) => req(`/case/${id}/point?lat=${lat}&lon=${lon}&time=${encodeURIComponent(time)}&vessel=${vessel}`),
  liveVoyage: (body) => req('/live/voyage', { method: 'POST', body }),
  frost: (lat, lon) => req(`/agri/frost?lat=${lat}&lon=${lon}`),
  indices: () => req('/live/indices'),
  model: () => req('/model/metrics'),
}
