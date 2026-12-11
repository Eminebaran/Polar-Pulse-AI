// PolarPulse ağ simülasyonu: gemiler tehlikeleri görür, konumlu ihbar (checkpoint) bırakır,
// ihbarlar iletişim ağı üzerinden arkadan gelen gemilere ulaşır, gemiler buna göre davranır.
import { distKm, gauss, hrand, offsetKm, pointAt } from './geo.js'
import { HAZARD_TYPES, hazardAlive, hazardPos, lanes } from './world.js'

export const DT = 1 / 6 // saat (10 dakika)

export const SCENARIOS = {
  none: { key: 'none', label: 'Paylaşım yok', short: 'Paylaşım yok', mode: 'none' },
  voice: { key: 'voice', label: 'Bugün: telsiz anonsu', short: 'Telsiz (bugün)', mode: 'voice', voiceRange: 40, voiceP: 0.6 },
  network: { key: 'network', label: 'PolarPulse: gemiden gemiye + uydu', short: 'PolarPulse', mode: 'network', v2v: true, satShare: 0.5 },
  full: { key: 'full', label: 'PolarPulse + Edge Node röleleri', short: 'PolarPulse + röle', mode: 'network', v2v: true, satShare: 0.5, nodeSpacingKm: 40 },
}

const DEFAULTS = {
  mode: 'none', v2v: false, v2vRange: 40, satShare: 0, satLatencyMin: 20, satIntervalH: 1,
  nodeSpacingKm: 0, nodeRangeKm: 20, nodeLatencyMin: 15, portSync: true,
  voiceRange: 40, voiceP: 0.6, reReportH: 3, maxHoldH: 48, record: false, stormForecast: true,
}

const STATE = { port: 0, sailing: 1, slow: 2, hold: 3, arrived: 4, portHold: 5 }
export const STATE_LABEL = ['Limanda', 'Seyirde', 'Dikkatli geçiş', 'Bekliyor', 'Vardı', 'Kalkış ertelendi']

export function runSim(world, cfgIn = {}) {
  const cfg = { ...DEFAULTS, ...cfgIn }
  const L = Object.fromEntries(lanes().map((l) => [l.id, l]))
  const steps = Math.round(world.hours / DT)
  const hazards = world.hazards
  const net = cfg.mode === 'network'
  const hasCloud = net && (cfg.satShare > 0 || cfg.nodeSpacingKm > 0)
  const seed = world.seed

  const ships = world.ships.map((s) => ({
    ...s, poly: L[s.lane].poly, s: 0, state: STATE.port, holdH: 0, slowH: 0, delayH: 0,
    know: new Map(), firstKnown: new Map(), lastOwn: new Map(), inside: new Set(),
    sat: net && hrand(seed, s.id, 4) < cfg.satShare, arrivedAt: null, pos: L[s.lane].poly.pts[0], lastSd: null,
  }))

  const cloud = new Map()
  const pending = []
  const reports = []
  const events = []
  const enc = []
  const firstReport = new Map()
  let deliveries = 0, unnecessaryHold = 0, stormExposure = 0, sarNear = 0, sarKnow = 0

  const rec = cfg.record ? { ships: [], knowCount: [] } : null
  const hzPos = new Array(hazards.length)
  const hzAlive = new Array(hazards.length)

  const learn = (ship, r, t, via, from) => {
    const cur = ship.know.get(r.hid)
    if (cur && cur.t >= r.t) return false
    ship.know.set(r.hid, r)
    if (!ship.firstKnown.has(r.hid)) {
      ship.firstKnown.set(r.hid, t)
      if (via !== 'self' && via !== 'forecast') {
        deliveries++
        events.push({ step: Math.round(t / DT), kind: via, a: from, b: ship.id, hid: r.hid })
      }
    }
    return true
  }

  const valid = (r, t) => t - r.t <= HAZARD_TYPES[r.type].ttl
  const predict = (r, t) => {
    const age = t - r.t
    return { p: offsetKm(r.pos, r.vx * age, r.vy * age), u: r.r + HAZARD_TYPES[r.type].grow * age + 2 }
  }

  /** Bilinen ihbarlara göre rotanın ilerisinde (fırtına dışı) tehdit var mı? */
  function threat(ship, t, sNow) {
    let slow = null
    const v = ship.speedKmh
    const here = pointAt(ship.poly, sNow)
    for (const r of ship.know.values()) {
      if (r.type === 'storm' || !valid(r, t)) continue
      const T = HAZARD_TYPES[r.type]
      const look = T.lookahead
      const now = predict(r, t)
      const maxReach = v * look + now.u + T.grow * look + Math.hypot(r.vx, r.vy) * look + 30
      if (distKm(here, now.p) > maxReach) continue
      for (let h = 0; h <= look; h += 0.5) {
        const sp = sNow + v * h
        if (sp > ship.poly.length + 1) break
        const pr = predict(r, t + h)
        if (distKm(pointAt(ship.poly, sp), pr.p) < pr.u) {
          if (!slow || h < slow.eta) slow = { r, eta: h }
          break
        }
      }
    }
    return { slow }
  }

  /** Fırtına kararı: "devam et" ile "bekle" seçeneklerinde fırtına içinde geçecek
   *  saatleri karşılaştırır. Limandaki gemi için "bekle" = limanda güvende kalmak. */
  const STORM_H = 36
  function stormOverlap(ship, t, sNow, moving, posFn) {
    let hrs = 0
    for (let h = 0; h <= STORM_H; h += 1) {
      const sp = moving ? Math.min(ship.poly.length, sNow + ship.speedKmh * h) : sNow
      if (moving && sp >= ship.poly.length) break
      if (posFn(pointAt(ship.poly, sp), t + h)) hrs += 1
    }
    return hrs
  }
  function stormDecision(ship, t, sNow, inPort) {
    const storms = [...ship.know.values()].filter((r) => r.type === 'storm' && valid(r, t))
    if (!storms.length) return null
    const here = pointAt(ship.poly, sNow)
    const near = storms.filter((r) => distKm(here, predict(r, t).p) < predict(r, t).u + ship.speedKmh * STORM_H + 50 * STORM_H)
    if (!near.length) return null
    const inside = (p, tt) => near.some((r) => { const pr = predict(r, tt); return distKm(p, pr.p) < pr.u })
    const go = stormOverlap(ship, t, sNow, true, inside)
    if (go === 0) return null
    const stay = inPort ? 0 : stormOverlap(ship, t, sNow, false, inside)
    if (stay === 0 && go >= 2) {
      const r = near.reduce((a, b) => (distKm(here, predict(a, t).p) < distKm(here, predict(b, t).p) ? a : b))
      return { r, go, stay }
    }
    return null
  }
  /** Gerçekte bekleme fırtına maruziyetini azalttı mı? (gereksiz bekleme ölçümü) */
  function holdWasUseful(ship, t, sNow, inPort) {
    const truth = (p, tt) => hazards.some((hz) => hz.type === 'storm' && hazardAlive(hz, tt) && distKm(p, hazardPos(hz, tt)) < hz.r)
    const go = stormOverlap(ship, t, sNow, true, truth)
    const stay = inPort ? 0 : stormOverlap(ship, t, sNow, false, truth)
    return stay < go
  }

  const nodeCovered = (ship) => {
    const D = cfg.nodeSpacingKm
    if (!D) return false
    const r = ship.s % D
    return Math.min(r, D - r) <= cfg.nodeRangeKm || ship.poly.length - ship.s <= cfg.nodeRangeKm
  }
  const pushCloud = (r, t, latMin) => pending.push({ r, at: t + latMin / 60 })
  const pullCloud = (ship, t, via) => {
    for (const [, r] of cloud) if (valid(r, t)) learn(ship, r, t, via, null)
  }

  for (let k = 0; k <= steps; k++) {
    const t = k * DT

    for (let i = 0; i < hazards.length; i++) {
      hzAlive[i] = hazardAlive(hazards[i], t)
      if (hzAlive[i]) hzPos[i] = hazardPos(hazards[i], t)
    }
    if (hasCloud) {
      for (let i = pending.length - 1; i >= 0; i--) {
        if (pending[i].at <= t) {
          const { r } = pending[i]
          const cur = cloud.get(r.hid)
          if (!cur || cur.t < r.t) cloud.set(r.hid, r)
          pending.splice(i, 1)
        }
      }
    }

    // 0) Hava tahmini: TÜM senaryolarda gemiler fırtınaları model tahmininden bilir (6 saatte bir,
    //    konum hatası ~50 km). Böylece karşılaştırma yalnızca ihbar ağının etkisini ölçer.
    if (cfg.stormForecast && k % 36 === 0) {
      for (let i = 0; i < hazards.length; i++) {
        const hz = hazards[i]
        if (hz.type !== 'storm' || !hzAlive[i]) continue
        const fr = { id: -1 - k * 1000 - i, hid: i, type: 'storm', t, reporter: -1, forecast: true,
          pos: offsetKm(hzPos[i], 50 * gauss(hrand(seed, i, k, 11), hrand(seed, i, k, 12)), 50 * gauss(hrand(seed, i, k, 13), hrand(seed, i, k, 14))),
          r: hz.r, vx: hz.vx, vy: hz.vy }
        for (const ship of ships) if (ship.state !== STATE.arrived) learn(ship, fr, t, 'forecast', null)
      }
    }

    // 1) Hareket ve karar
    for (const ship of ships) {
      if (ship.state === STATE.arrived) continue
      if (t < ship.departH) { ship.state = STATE.port; continue }
      if (ship.state === STATE.port || ship.state === STATE.portHold) {
        if (hasCloud && cfg.portSync) pullCloud(ship, t, 'port')
        const sd = ship.holdH < cfg.maxHoldH && k % 3 === 0 ? stormDecision(ship, t, 0, true) : (ship.state === STATE.portHold && ship.holdH < cfg.maxHoldH ? ship.lastSd : null)
        if (sd) {
          if (ship.state !== STATE.portHold) events.push({ step: k, kind: 'hold', a: ship.id, hid: sd.r.hid, port: true })
          ship.state = STATE.portHold; ship.holdH += DT; ship.delayH += DT; ship.lastSd = sd
          if (!holdWasUseful(ship, t, 0, true)) unnecessaryHold += DT
          continue
        }
        ship.state = STATE.sailing
        events.push({ step: k, kind: 'depart', a: ship.id })
      }
      const th = threat(ship, t, ship.s)
      const sd = ship.holdH >= cfg.maxHoldH ? null
        : (k % 3 === 0 ? stormDecision(ship, t, ship.s, false) : (ship.state === STATE.hold ? ship.lastSd : null))
      ship.lastSd = sd
      let f = 1
      if (sd) {
        if (ship.state !== STATE.hold) events.push({ step: k, kind: 'hold', a: ship.id, hid: sd.r.hid })
        ship.state = STATE.hold; f = 0; ship.holdH += DT; ship.delayH += DT
        if (!holdWasUseful(ship, t, ship.s, false)) unnecessaryHold += DT
      } else if (th.slow) {
        ship.state = STATE.slow; f = 0.5; ship.slowH += DT; ship.delayH += DT * 0.5
      } else ship.state = STATE.sailing
      ship.s += ship.speedKmh * DT * f
      if (ship.s >= ship.poly.length) {
        ship.s = ship.poly.length; ship.state = STATE.arrived; ship.arrivedAt = t
        events.push({ step: k, kind: 'arrive', a: ship.id })
      }
    }

    // 2) Gözlem, karşılaşma, ihbar
    for (const ship of ships) {
      ship.pos = pointAt(ship.poly, ship.s)
      if (ship.state === STATE.port || ship.state === STATE.portHold || ship.state === STATE.arrived) continue
      for (let i = 0; i < hazards.length; i++) {
        if (!hzAlive[i]) { ship.inside.delete(i); continue }
        const hz = hazards[i]
        const T = HAZARD_TYPES[hz.type]
        const edge = distKm(ship.pos, hzPos[i]) - hz.r
        if (edge < 0) {
          if (!ship.inside.has(i)) {
            ship.inside.add(i)
            const fk = ship.firstKnown.get(i)
            const warned = fk != null && fk < t
            enc.push({ ship: ship.id, hid: i, type: hz.type, t, warned, lead: warned ? t - fk : 0 })
            events.push({ step: k, kind: warned ? 'enc-warned' : 'enc-blind', a: ship.id, hid: i })
          }
          if (hz.type === 'storm') stormExposure += DT
        } else ship.inside.delete(i)

        if (edge <= T.detect && hrand(seed, ship.id, i, k, 1) < T.p) {
          const last = ship.lastOwn.get(i)
          if (last != null && t - last < cfg.reReportH) continue
          ship.lastOwn.set(i, t)
          const nz = T.noise
          const r = {
            id: reports.length, hid: i, type: hz.type, t, reporter: ship.id,
            pos: offsetKm(hzPos[i], nz * gauss(hrand(seed, ship.id, i, k, 2), hrand(seed, ship.id, i, k, 3)),
              nz * gauss(hrand(seed, ship.id, i, k, 4), hrand(seed, ship.id, i, k, 5))),
            r: hz.r * (0.8 + 0.4 * hrand(seed, ship.id, i, k, 6)),
            vx: hz.vx + gauss(hrand(seed, ship.id, i, k, 7), hrand(seed, ship.id, i, k, 8)) * 0.15 * (Math.abs(hz.vx) + 1),
            vy: hz.vy + gauss(hrand(seed, ship.id, i, k, 9), hrand(seed, ship.id, i, k, 10)) * 0.15 * (Math.abs(hz.vy) + 1),
          }
          reports.push(r)
          if (!firstReport.has(i)) {
            firstReport.set(i, t)
            events.push({ step: k, kind: 'report', a: ship.id, hid: i })
          }
          learn(ship, r, t, 'self', ship.id)
          if (cfg.mode === 'voice') {
            for (const o of ships) {
              if (o === ship || o.state === STATE.arrived || o.state === STATE.port || o.state === STATE.portHold) continue
              if (distKm(o.pos, ship.pos) <= cfg.voiceRange && hrand(seed, r.id, o.id, 3) < cfg.voiceP) learn(o, r, t, 'voice', ship.id)
            }
          }
          if (net && ship.sat) pushCloud(r, t, cfg.satLatencyMin)
        }
      }
    }

    // 3) Ağ: gemiden gemiye (çok atlamalı sakla-ilet), uydu, röle düğümleri
    if (net) {
      const active = ships.filter((s) => s.state !== STATE.arrived && s.state !== STATE.port && s.state !== STATE.portHold)
      if (cfg.v2v) {
        for (let a = 0; a < active.length; a++) {
          for (let b = a + 1; b < active.length; b++) {
            const A = active[a], B = active[b]
            if (distKm(A.pos, B.pos) > cfg.v2vRange) continue
            for (const r of [...A.know.values()]) if (!r.forecast && valid(r, t)) learn(B, r, t, 'v2v', A.id)
            for (const r of [...B.know.values()]) if (!r.forecast && valid(r, t)) learn(A, r, t, 'v2v', B.id)
          }
        }
      }
      for (const ship of active) {
        const covered = nodeCovered(ship)
        const satTurn = ship.sat && k % Math.round(cfg.satIntervalH / DT) === ship.id % Math.round(cfg.satIntervalH / DT)
        if (covered) {
          for (const r of ship.know.values()) {
            const c = cloud.get(r.hid)
            if (!r.forecast && (!c || c.t < r.t) && valid(r, t)) pushCloud(r, t, cfg.nodeLatencyMin)
          }
          pullCloud(ship, t, 'node')
        } else if (satTurn) pullCloud(ship, t, 'sat')
      }
    }

    // 4) Kaza/sızıntı: 250 km içindeki gemilerin ne kadarı haberdar? (arama-kurtarma koordinasyonu)
    for (let i = 0; i < hazards.length; i++) {
      if (hazards[i].type !== 'incident' || !hzAlive[i] || !firstReport.has(i)) continue
      for (const ship of ships) {
        if (ship.state === STATE.arrived || ship.state === STATE.port || ship.state === STATE.portHold) continue
        if (distKm(ship.pos, hzPos[i]) > 250) continue
        sarNear += 1
        if (ship.know.has(i)) sarKnow += 1
      }
    }

    if (rec) {
      rec.ships.push(ships.map((s) => [+s.pos[0].toFixed(3), +s.pos[1].toFixed(3), s.state, s.know.size]))
      const kc = new Uint8Array(hazards.length)
      for (const s of ships) for (const hid of s.know.keys()) kc[hid]++
      rec.knowCount.push(kc)
    }
  }

  return summarize({ cfg, world, ships, enc, reports, events, deliveries, unnecessaryHold, stormExposure,
    sarNear, sarKnow, firstReport, rec, steps })
}

function median(xs) {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

function summarize(o) {
  const { enc, ships } = o
  const warned = enc.filter((e) => e.warned)
  const byType = {}
  for (const k of Object.keys(HAZARD_TYPES)) {
    const e = enc.filter((x) => x.type === k)
    byType[k] = { total: e.length, warned: e.filter((x) => x.warned).length }
  }
  const local = enc.filter((e) => e.type !== 'storm')
  const localWarned = local.filter((e) => e.warned)
  return {
    cfg: o.cfg,
    metrics: {
      localEncounters: local.length,
      localWarned: localWarned.length,
      localBlind: local.length - localWarned.length,
      localWarnedShare: local.length ? localWarned.length / local.length : null,
      localMedianLeadH: median(localWarned.map((e) => e.lead)),
      encounters: enc.length,
      warned: warned.length,
      blind: enc.length - warned.length,
      warnedShare: enc.length ? warned.length / enc.length : null,
      medianLeadH: median(warned.map((e) => e.lead)),
      stormExposureH: o.stormExposure,
      holdH: ships.reduce((a, s) => a + s.holdH, 0),
      unnecessaryHoldH: o.unnecessaryHold,
      delayH: ships.reduce((a, s) => a + s.delayH, 0),
      reports: o.reports.length,
      deliveries: o.deliveries,
      arrived: ships.filter((s) => s.arrivedAt != null).length,
      sarAwareShare: o.sarNear ? o.sarKnow / o.sarNear : null,
      byType,
    },
    encounters: enc,
    reports: o.reports,
    events: o.events,
    firstReport: Object.fromEntries(o.firstReport),
    satShips: ships.filter((s) => s.sat).map((s) => s.id),
    rec: o.rec,
    steps: o.steps,
  }
}

export function compareScenarios(world, keys = ['none', 'voice', 'network', 'full'], overrides = {}) {
  return keys.map((k) => ({ key: k, label: SCENARIOS[k].label, short: SCENARIOS[k].short,
    ...runSim(world, { ...SCENARIOS[k], ...(overrides[k] || {}) }).metrics }))
}

/** Röle aralığı taraması: uydusu olmayan gemiler (en kötü durum), yalnız röle + gemiden gemiye. */
export function spacingSweep(world, spacings = [0.1, 1, 10, 40, 100, 250, 600], extra = {}) {
  const totalKm = lanes().reduce((a, l) => a + l.poly.length, 0)
  return spacings.map((D) => ({
    spacingKm: D,
    nodes: Math.ceil(totalKm / D),
    ...runSim(world, { mode: 'network', v2v: true, satShare: 0, nodeSpacingKm: D, ...extra }).metrics,
  }))
}
