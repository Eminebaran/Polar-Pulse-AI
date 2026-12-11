// Donanımdan (ya da klavyeden) gelen canlı işaretleri simülasyon olaylarına çevirir.
import { useCallback, useEffect, useRef, useState } from 'react'
import { toLL } from '../proj.js'
import { SerialBridge, serialSupported } from './serialBridge.js'
import { ADVICE, HW_TYPES, NODE_SHIP } from './types.js'

const nameOfType = (t) => HW_TYPES[t]?.label ?? `Tip ${t}`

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
  const [mapMode, setMapMode] = useState('ship') // 'ship' = gemiye bağla, 'offset' = GPS ofseti
  const [offsetScale, setOffsetScale] = useState(100)
  const seen = useRef(new Set())
  const firstFix = useRef({})
  const kbSeq = useRef(1)
  const bridge = useRef(null)
  const modeRef = useRef({ mapMode, offsetScale })
  modeRef.current = { mapMode, offsetScale }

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
    let xy = [f.x, f.y]
    let mode = 'ship'
    const hasReal = mark.fix && !mark.demo && Number.isFinite(mark.lat)
    if (!mark.simulated && modeRef.current.mapMode === 'offset' && hasReal) {
      const f0 = firstFix.current[mark.src] || (firstFix.current[mark.src] = { lat: mark.lat, lon: mark.lon })
      const dxKm = ((mark.lon - f0.lon) * 111.32 * Math.cos((f0.lat * Math.PI) / 180))
      const dyKm = (mark.lat - f0.lat) * 110.57
      xy = [xy[0] + dxKm * modeRef.current.offsetScale, xy[1] + dyKm * modeRef.current.offsetScale]
      mode = 'offset'
    }
    const [lat, lon] = toLL(xy[0], xy[1])
    const label = nameOfType(mark.type)
    const ev = {
      t: hour, cat: info.cat, icon: info.icon, title: `${label} (${mark.simulated ? 'simüle' : 'canlı'})`,
      by: shipId, lat, lon, exact: true, ttl: info.ttl, effect: info.effect, advice: ADVICE[info.cat],
      detail: mark.simulated
        ? `${ship.name} adına klavyeden üretilen SİMÜLE işaret. Gerçek donanımdan gelmedi.`
        : `${ship.name} gemisini temsil eden PolarPulse düğümü (${mark.src}) "${label}" işaretledi; işaret iki ESP32 arasında gerçek radyo (ESP-NOW) ile iletildi.`,
      live: !mark.simulated, simulated: !!mark.simulated,
      hw: mark.simulated ? null : { src: mark.src, node: mark.node, seq: mark.seq, dir: mark.dir, lat: mark.lat, lon: mark.lon,
        fix: !!mark.fix, demo: !!mark.demo, rssi: mark.rssi, gps_t: mark.gps_t, ack: !!mark.ack, mode },
    }
    setLiveEvents((l) => [...l, ev])
    const rssi = mark.dir === 'rx' && mark.rssi ? `, RSSI ${mark.rssi} dBm` : ''
    toast(mark.simulated
      ? `${ship.name} → ${label.toUpperCase()} işaretledi (SİMÜLE, donanım yok)`
      : `${ship.name} → ${label.toUpperCase()} işaretledi (gerçek radyo${mark.dir === 'tx' ? ', gönderildi' : ''}${rssi})`,
    mark.simulated ? 'sim' : 'live')
    return ev
  }, [ctxRef, toast])

  // Seri mesajlar
  const onMessage = useCallback((m) => {
    if (m.ev === 'status') {
      setStatus({ ...m, at: Date.now() })
      if (m.fix && !m.demo && !firstFix.current[m.node]) firstFix.current[m.node] = { lat: m.lat, lon: m.lon }
    } else if (m.ev === 'mark' && (m.dir === 'rx' || m.dir === 'tx')) {
      if (m.ack) { toast(`ACK alındı: #${m.seq} numaralı işaret karşı karta ulaştı`, 'ack'); return }
      addLiveMark(m)
    } else if (m.ev === 'ack_timeout') {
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
        if (!c) setStatus(null)
      },
    })
    return () => bridge.current?.destroy()
  }, [])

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
    addLiveMark({ src: 'K', seq: kbSeq.current++, type, simulated: true, shipId })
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
    supported: serialSupported(), connected, connMsg, status, toasts, liveEvents,
    connect, disconnect, sendType, simulate, addLiveMark,
    mapMode, setMapMode, offsetScale, setOffsetScale,
  }
}
