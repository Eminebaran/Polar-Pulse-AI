// Donanımdan (ya da klavyeden) gelen canlı işaretleri simülasyon olaylarına çevirir.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toLL } from '../proj.js'
import { SerialBridge, serialSupported } from './serialBridge.js'
import { ADVICE, HW_TYPES, NODE_SHIP } from './types.js'

const nameOfType = (t) => HW_TYPES[t]?.label ?? `Tip ${t}`
const sim_ship_name = (node) => ({ A: 'Ice Petrel', B: 'Horseshoe Seferi' })[node] || `Düğüm ${node}`

/**
 * ctxRef.current = { sim, hour, frame, selectedShip }
 * Gelen her işaret tek bir yoldan, addLiveMark(mark) ile simülasyona girer.
 */
export function useHardwareMarks(ctxRef) {
  const [liveEvents, setLiveEvents] = useState([])
  const [connected, setConnected] = useState(false)
  const [connMsg, setConnMsg] = useState('Donanım: bağlı değil')
  const [status, setStatus] = useState(null)
  const [toasts, setToasts] = useState([])
  // Gemi sensörü ölçümleri (DHT22, BMP280, MH-RD): src → son ölçüm ve kısa geçmiş
  const [env, setEnv] = useState({})
  const [envHist, setEnvHist] = useState({})
  const seen = useRef(new Set())
  const kbSeq = useRef(1)
  const bridge = useRef(null)
  const nodeRef = useRef(null)
  const lastAnom = useRef({})

  const toast = useCallback((text, kind = 'live') => {
    const id = Math.random().toString(36).slice(2)
    setToasts((t) => [...t.slice(-3), { id, text, kind }])
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 5500)
  }, [])

  const addLiveMark = useCallback((mark) => {
    const key = `${mark.src}:${mark.seq}`
    if (seen.current.has(key)) return
    const info = HW_TYPES[mark.type]
    if (!info) return
    seen.current.add(key)
    const { sim, hour, frame } = ctxRef.current
    const shipId = mark.shipId || NODE_SHIP[mark.src] || 'petrel'
    const si = sim.ships.findIndex((s) => s.id === shipId)
    const ship = sim.ships[si]
    const f = frame[si]
    // İşaret, kartın temsil ettiği geminin O ANKİ simülasyon konumuna düşer;
    // paketteki koordinat yalnızca detay kartında gösterilir.
    const [lat, lon] = toLL(f.x, f.y)
    const label = nameOfType(mark.type)
    const tag = mark.simulated ? 'simüle' : mark.auto ? 'otomatik, sensör eşiği' : 'canlı'
    const ev = {
      t: hour, cat: info.cat, icon: info.icon, title: `${label} (${tag})`,
      by: shipId, lat, lon, exact: true, ttl: info.ttl, effect: info.effect, advice: ADVICE[info.cat],
      detail: mark.simulated
        ? `${ship.name} adına klavyeden üretilen SİMÜLE işaret. Gerçek donanımdan gelmedi.`
        : mark.auto
          ? `${ship.name} gemisini temsil eden PolarPulse düğümünün (${mark.src}) sensörleri eşik aştı${mark.anomalyText ? ` (${mark.anomalyText.trim().toLowerCase()})` : ''}; düğüm kendiliğinden "${label}" uyarısı üretti ve gerçek radyo (ESP-NOW) ile iletti. Eşikler demo için küçültülmüştür.`
          : `${ship.name} gemisini temsil eden PolarPulse düğümü (${mark.src}) "${label}" işaretledi; işaret iki ESP32 arasında gerçek radyo (ESP-NOW) ile iletildi.`,
      live: !mark.simulated, simulated: !!mark.simulated, auto: !!mark.auto,
      hw: mark.simulated ? null : { src: mark.src, node: mark.node, seq: mark.seq, dir: mark.dir, lat: mark.lat, lon: mark.lon,
        possrc: mark.possrc, rssi: mark.rssi, up: mark.up, ack: !!mark.ack },
    }
    setLiveEvents((l) => [...l, ev])
    const rssi = mark.dir === 'rx' && mark.rssi ? `, RSSI ${mark.rssi} dBm` : ''
    toast(mark.simulated
      ? `${ship.name} → ${label.toUpperCase()} işaretledi (SİMÜLE, donanım yok)`
      : `${ship.name} → ${label.toUpperCase()} ${mark.auto ? 'OTOMATİK uyarı (sensör eşiği' : 'işaretledi (gerçek radyo'}${mark.dir === 'tx' ? ', gönderildi' : ''}${rssi})`,
    mark.simulated ? 'sim' : 'live')
    return ev
  }, [ctxRef, toast])

  // Seri mesajlar
  const onMessage = useCallback((m) => {
    if (m.ev === 'status') {
      setStatus({ ...m, at: Date.now() })
      nodeRef.current = m.node
    } else if (m.ev === 'env') {
      // Gemi sensörü ölçümü: kendi kartından (src === node) ya da radyo ile diğer karttan
      const rec = { ...m, at: Date.now() }
      setEnv((e) => ({ ...e, [m.src]: rec }))
      setEnvHist((h) => {
        const arr = [...(h[m.src] || []), { at: rec.at, t: m.t_dht ?? m.t_bmp, rh: m.rh, p: m.p_hpa }].slice(-90)
        return { ...h, [m.src]: arr }
      })
      lastAnom.current[m.src] = m.anomaly_text || ''
    } else if (m.ev === 'anomaly') {
      lastAnom.current[m.node] = m.text || ''
      toast(`${sim_ship_name(m.node)} sensörleri eşik aştı: ${String(m.text || '').trim().toLowerCase()}`, 'warn')
    } else if (m.ev === 'mark' && (m.dir === 'rx' || m.dir === 'tx')) {
      if (m.ack) { toast(`ACK alındı: #${m.seq} numaralı işaret karşı karta ulaştı`, 'ack'); return }
      addLiveMark(m.auto ? { ...m, anomalyText: lastAnom.current[m.src] } : m)
    } else if (m.ev === 'fail' || m.ev === 'ack_timeout') {
      toast(`#${m.seq} için ACK gelmedi (karşı kart kapalı ya da menzil dışı)`, 'warn')
    }
  }, [addLiveMark, toast])

  const onMessageRef = useRef(onMessage)
  onMessageRef.current = onMessage
  useEffect(() => {
    bridge.current = new SerialBridge({
      onMessage: (m) => onMessageRef.current(m),
      onState: ({ connected: c, message }) => {
        setConnected(c)
        setConnMsg(c ? 'Donanım: bağlı' : `Donanım: bağlı değil${message ? ' (' + message + ')' : ''}`)
        if (!c) { setStatus(null); nodeRef.current = null }
      },
    })
    return () => bridge.current?.destroy()
  }, [])

  // Simülasyon → kart: her 5 sn'de kartın temsil ettiği geminin konumu {"cmd":"pos",...}
  useEffect(() => {
    if (!connected) return
    const sendPos = () => {
      const node = nodeRef.current
      const shipId = node && NODE_SHIP[node]
      const { sim, frame } = ctxRef.current
      if (!shipId || !sim) return
      const i = sim.ships.findIndex((s) => s.id === shipId)
      const f = frame?.[i]
      if (!f) return
      const [lat, lon] = toLL(f.x, f.y)
      bridge.current?.send({ cmd: 'pos', lat: +lat.toFixed(5), lon: +lon.toFixed(5) })
    }
    const first = setTimeout(sendPos, 2500)  // kart açılıp ilk durumunu yazsın
    const id = setInterval(sendPos, 5000)
    return () => { clearTimeout(first); clearInterval(id) }
  }, [connected, ctxRef])

  const connect = useCallback(async () => {
    try { await bridge.current.connect() } catch (e) { if (e?.name !== 'NotFoundError') toast(`Bağlanamadı: ${e.message}`, 'warn') }
  }, [toast])
  const disconnect = useCallback(() => bridge.current?.disconnect(), [])
  const sendType = useCallback(async (type) => {
    const ok = await bridge.current?.send({ cmd: 'send', type })
    if (!ok) toast('Komut gönderilemedi: donanım bağlı değil', 'warn')
    return ok
  }, [toast])

  // Donanımsız yedek: 1–8 tuşları simüle işaret üretir
  const simulate = useCallback((type, shipId) => {
    addLiveMark({ src: 'K', seq: kbSeq.current++, type, simulated: true, demo: true, shipId })
  }, [addLiveMark])
  useEffect(() => {
    const onKey = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const tag = e.target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) return
      const n = Number(e.key)
      if (n >= 1 && n <= 8) {
        const sel = ctxRef.current.selectedShip
        simulate(n, sel || 'petrel')
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [simulate, ctxRef])

  return {
    supported: serialSupported(), connected, connMsg, status, toasts, liveEvents, env, envHist,
    connect, disconnect, sendType, simulate, addLiveMark,
  }
}
