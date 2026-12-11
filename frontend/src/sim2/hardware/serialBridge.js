// Web Serial köprüsü: ESP32 düğümünden satır başına JSON okur, komut yazar.
// Yalnızca Chrome/Edge ve localhost ya da https üzerinde çalışır.
export const serialSupported = () => typeof navigator !== 'undefined' && 'serial' in navigator

export class SerialBridge {
  constructor({ onMessage, onState }) {
    this.onMessage = onMessage
    this.onState = onState
    this.port = null
    this.reader = null
    this.pipeDone = null
    this.portInfo = null
    this.closing = false
    this._onDisconnect = (e) => { if (e.target === this.port) this._cleanup('Kablo çıkarıldı') }
    this._onConnect = (e) => this._autoReconnect(e.target)
    if (serialSupported()) {
      navigator.serial.addEventListener('disconnect', this._onDisconnect)
      navigator.serial.addEventListener('connect', this._onConnect)
    }
  }

  destroy() {
    if (serialSupported()) {
      navigator.serial.removeEventListener('disconnect', this._onDisconnect)
      navigator.serial.removeEventListener('connect', this._onConnect)
    }
    this.disconnect()
  }

  async connect() {
    if (!serialSupported()) throw new Error('Bu tarayıcı Web Serial desteklemiyor (Chrome veya Edge kullanın).')
    const port = await navigator.serial.requestPort()
    await this._open(port)
  }

  async _open(port) {
    await port.open({ baudRate: 115200 })
    this.port = port
    this.portInfo = port.getInfo?.() || null
    this.closing = false
    this.onState({ connected: true, message: 'Bağlandı' })
    this._readLoop()
  }

  async _autoReconnect(port) {
    // Daha önce izin verilmiş aynı kart tekrar takılırsa kendiliğinden bağlan
    if (this.port || !this.portInfo) return
    const info = port.getInfo?.() || {}
    if (info.usbVendorId === this.portInfo.usbVendorId && info.usbProductId === this.portInfo.usbProductId) {
      try { await this._open(port) } catch { /* kullanıcı tekrar "Bağla"ya basabilir */ }
    }
  }

  async _readLoop() {
    const decoder = new TextDecoderStream()
    this.pipeDone = this.port.readable.pipeTo(decoder.writable).catch(() => {})
    this.reader = decoder.readable.getReader()
    let buf = ''
    try {
      for (;;) {
        const { value, done } = await this.reader.read()
        if (done) break
        buf += value
        let i
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (!line || line.startsWith('#')) continue
          try { this.onMessage(JSON.parse(line)) } catch { /* bozuk satır: yut */ }
        }
        if (buf.length > 4096) buf = ''
      }
    } catch {
      /* kablo çekildi ya da port kapandı */
    } finally {
      this._cleanup(this.closing ? 'Bağlantı kapatıldı' : 'Bağlantı koptu')
    }
  }

  async send(obj) {
    if (!this.port?.writable) return false
    try {
      const w = this.port.writable.getWriter()
      await w.write(new TextEncoder().encode(JSON.stringify(obj) + '\n'))
      w.releaseLock()
      return true
    } catch {
      return false
    }
  }

  async disconnect() {
    this.closing = true
    try { await this.reader?.cancel() } catch { /* */ }
    try { await this.pipeDone } catch { /* */ }
    try { await this.port?.close() } catch { /* */ }
    this._cleanup('Bağlantı kapatıldı')
  }

  _cleanup(message) {
    if (!this.port && !this.reader) return
    const port = this.port
    this.port = null
    this.reader = null
    if (port && !this.closing) port.close().catch(() => {})
    this.onState({ connected: false, message })
  }
}
