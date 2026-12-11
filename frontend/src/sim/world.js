// Antarktika deniz yolları, tehlike tipleri ve rastgele dünya üretimi
import { buildPolyline, mulberry32, offsetKm, pointAt } from './geo.js'

export const KN = 1.852 // knot → km/sa

// Gerçek liman/istasyonlar; ara noktalar karaları dolaşmak için elle seçildi
export const LANES = [
  {
    id: 'drake-cuverville', name: 'Ushuaia → Gerlache Boğazı (kruvaziyer)', kind: 'cruise', weight: 7,
    wps: [[-54.81, -68.3], [-55.3, -66.9], [-56.4, -65.8], [-61.0, -62.6], [-62.9, -61.6], [-64.4, -62.3], [-64.68, -62.63]],
    from: 'Ushuaia', to: 'Cuverville Adası',
  },
  {
    id: 'drake-horseshoe', name: 'Ushuaia → Horseshoe Adası (Türk Bilim Üssü)', kind: 'research', weight: 3,
    wps: [[-54.81, -68.3], [-55.3, -66.9], [-56.4, -65.8], [-61.3, -64.2], [-64.3, -66.2], [-65.7, -68.6], [-66.9, -70.4], [-67.95, -69.4], [-67.82, -67.3]],
    from: 'Ushuaia', to: 'Horseshoe Adası',
  },
  {
    id: 'scotia-krill', name: 'Stanley → Güney Georgia → Güney Orkney (kril balıkçılığı)', kind: 'fishing', weight: 5,
    wps: [[-51.69, -57.85], [-53.6, -45.0], [-54.28, -36.5], [-57.5, -40.5], [-60.72, -45.6], [-62.1, -58.4]],
    from: 'Stanley', to: 'Kral George Adası',
  },
  {
    id: 'cape-neumayer', name: 'Cape Town → Neumayer III (Atka Körfezi)', kind: 'supply', weight: 3,
    wps: [[-33.92, 18.42], [-45.0, 10.0], [-60.0, 1.0], [-70.6, -8.2]],
    from: 'Cape Town', to: 'Neumayer III',
  },
  {
    id: 'hobart-casey', name: 'Hobart → Casey İstasyonu', kind: 'supply', weight: 3,
    wps: [[-42.88, 147.33], [-47.0, 145.5], [-55.0, 130.0], [-66.28, 110.53]],
    from: 'Hobart', to: 'Casey',
  },
  {
    id: 'lyttelton-mcmurdo', name: 'Lyttelton → McMurdo (Ross Denizi)', kind: 'supply', weight: 4,
    wps: [[-43.61, 172.72], [-44.2, 174.0], [-55.0, 176.5], [-66.0, 178.5], [-72.0, 175.0], [-76.0, 168.5], [-77.84, 166.65]],
    from: 'Lyttelton', to: 'McMurdo',
  },
]

export const SHIP_KINDS = {
  cruise: { label: 'Kruvaziyer', kn: 14 },
  research: { label: 'Araştırma gemisi', kn: 12 },
  fishing: { label: 'Kril balıkçısı', kn: 10 },
  supply: { label: 'İkmal / buzkıran', kn: 12 },
}

/**
 * Tehlike tipleri.
 *  detect: kenara olan mesafe (km) bu değerin altındaysa gemi fark edebilir; 0 = içine girince
 *  p: 10 dakikalık adım başına fark etme olasılığı
 *  noise: bildirilen konum hatası (km, std)
 *  ttl: bildirimin geçerlilik süresi (sa); grow: belirsizlik büyümesi (km/sa)
 *  action: hold = bekle / kalkışı ertele, slow = hızı düşürerek dikkatli geçiş
 */
export const HAZARD_TYPES = {
  storm: { label: 'Fırtına', icon: '🌀', detect: 0, p: 1.0, noise: 40, ttl: 18, grow: 4, action: 'hold', lookahead: 36 },
  fog: { label: 'Yoğun sis', icon: '🌫️', detect: 0, p: 0.5, noise: 10, ttl: 12, grow: 3, action: 'slow', lookahead: 4 },
  iceberg: { label: 'Aysberg / buz parçası', icon: '🧊', detect: 22, p: 0.25, noise: 1.5, ttl: 96, grow: 0.8, action: 'slow', lookahead: 4 },
  seaice: { label: 'Deniz buzu', icon: '❄️', detect: 15, p: 0.4, noise: 5, ttl: 72, grow: 1, action: 'slow', lookahead: 6 },
  whale: { label: 'Balina sürüsü', icon: '🐋', detect: 5, p: 0.15, noise: 1, ttl: 8, grow: 4, action: 'slow', lookahead: 3 },
  incident: { label: 'Kaza / yakıt sızıntısı', icon: '⚠️', detect: 35, p: 0.5, noise: 2, ttl: 72, grow: 0.5, action: 'slow', lookahead: 6 },
}

const SHIP_NAMES = ['Kutup Yıldızı', 'Aurora Sky', 'Southern Ranger', 'Ice Petrel', 'Ocean Albatros', 'Polar Pioneer',
  'Weddell Star', 'Mavi Pusula', 'Cape Voyager', 'Ross Explorer', 'Scotia Trader', 'Kril Avcısı', 'Antarctic Dawn',
  'Drake Spirit', 'Penguen', 'Atka Supply', 'Southern Cross', 'Ege Kaşifi', 'Fram Bay', 'Shackleton Star',
  'Erebus Line', 'Terra Nova', 'Malvina Hope', 'Georgia Pride', 'Neptün', 'Krill Harvester', 'Ice Bird', 'Kuzgun',
  'Halley Bay', 'Orca Runner', 'Yelken', 'Petrel Dawn', 'Endurance II', 'Nimrod Way', 'Baltık', 'Deniz Kızı']

let _lanes = null
export function lanes() {
  if (!_lanes) _lanes = LANES.map((l) => ({ ...l, poly: buildPolyline(l.wps) }))
  return _lanes
}
export const totalLaneKm = () => lanes().reduce((a, l) => a + l.poly.length, 0)

/** Seed'den dünya üretir: gemi seferleri + tehlikeler. Aynı seed → aynı dünya. */
export function generateWorld({ seed = 7, ships = 28, hours = 240, hazardScale = 1 } = {}) {
  const rnd = mulberry32(seed)
  const L = lanes()
  const wsum = L.reduce((a, l) => a + l.weight, 0)
  const pickLane = () => {
    let x = rnd() * wsum
    for (const l of L) { if ((x -= l.weight) <= 0) return l }
    return L[0]
  }
  const shipList = []
  for (let i = 0; i < ships; i++) {
    const lane = pickLane()
    const kind = SHIP_KINDS[lane.kind]
    shipList.push({
      id: i, name: SHIP_NAMES[i % SHIP_NAMES.length] + (i >= SHIP_NAMES.length ? ` ${Math.floor(i / SHIP_NAMES.length) + 1}` : ''),
      lane: lane.id, kind: lane.kind, kindLabel: kind.label,
      speedKmh: kind.kn * KN * (0.9 + rnd() * 0.2),
      departH: Math.round(rnd() * Math.min(110, hours * 0.45)),
    })
  }

  const hz = []
  const add = (type, o) => hz.push({ id: hz.length, type, ...o })
  const lanePoint = (latMax = -40, latMin = -80) => {
    for (let k = 0; k < 50; k++) {
      const l = L[Math.floor(rnd() * L.length)]
      const s = rnd() * l.poly.length
      const p = pointAt(l.poly, s)
      if (p[0] <= latMax && p[0] >= latMin) return { lane: l, s, p }
    }
    return null
  }
  const n = (x) => Math.max(1, Math.round(x * hazardScale))

  // Fırtınalar: bir rotayı belirli bir saatte keseceği şekilde batıdan gelir (batı rüzgâr kuşağı)
  for (let i = 0; i < n(7); i++) {
    const lp = lanePoint(-46, -64)
    if (!lp) continue
    const vx = 30 + rnd() * 15, vy = -2 - rnd() * 4
    const crossH = 20 + rnd() * (hours - 60)
    const lead = 20 + rnd() * 30
    add('storm', {
      start: offsetKm(lp.p, -vx * lead, -vy * lead), t0: Math.max(0, crossH - lead), life: lead + 30 + rnd() * 40,
      vx, vy, r: 170 + rnd() * 150, sev: 0.7 + rnd() * 0.3,
    })
  }
  for (let i = 0; i < n(8); i++) {
    const lp = lanePoint(-50, -75)
    if (!lp) continue
    add('fog', { start: offsetKm(lp.p, -rnd() * 60, (rnd() - 0.5) * 40), t0: rnd() * (hours - 30), life: 10 + rnd() * 20,
      vx: 8 + rnd() * 8, vy: (rnd() - 0.5) * 4, r: 25 + rnd() * 45, sev: 0.5 })
  }
  for (let i = 0; i < n(16); i++) {
    const lp = lanePoint(-56, -78)
    if (!lp) continue
    const a = rnd() * Math.PI * 2, sp = 0.3 + rnd() * 0.6
    add('iceberg', { start: offsetKm(lp.p, (rnd() - 0.5) * 12, (rnd() - 0.5) * 12), t0: 0, life: hours + 1,
      vx: Math.cos(a) * sp - 0.3, vy: Math.sin(a) * sp, r: 2 + rnd() * 4, sev: 0.9 })
  }
  for (let i = 0; i < n(5); i++) {
    const lp = lanePoint(-63, -78)
    if (!lp) continue
    add('seaice', { start: offsetKm(lp.p, (rnd() - 0.5) * 30, (rnd() - 0.5) * 30), t0: 0, life: hours + 1,
      vx: -0.5 + rnd() * 0.4, vy: (rnd() - 0.5) * 0.6, r: 20 + rnd() * 30, sev: 0.6 })
  }
  for (let i = 0; i < n(12); i++) {
    const lp = lanePoint(-50, -70)
    if (!lp) continue
    const a = rnd() * Math.PI * 2
    add('whale', { start: offsetKm(lp.p, (rnd() - 0.5) * 6, (rnd() - 0.5) * 6), t0: rnd() * (hours - 30), life: 8 + rnd() * 22,
      vx: Math.cos(a) * 3.5, vy: Math.sin(a) * 3.5, r: 3, sev: 0.6 })
  }
  for (let i = 0; i < n(3); i++) {
    const lp = lanePoint(-50, -75)
    if (!lp) continue
    add('incident', { start: offsetKm(lp.p, (rnd() - 0.5) * 8, (rnd() - 0.5) * 8), t0: 10 + rnd() * (hours - 80), life: 24 + rnd() * 40,
      vx: 0.4, vy: -0.2, r: 8, sev: 1.0 })
  }
  return { seed, hours, ships: shipList, hazards: hz }
}

/** Tehlikenin t saatindeki konumu (sabit hızla sürüklenme). */
export function hazardPos(h, t) {
  const dt = t - h.t0
  return offsetKm(h.start, h.vx * dt, h.vy * dt)
}
export const hazardAlive = (h, t) => t >= h.t0 && t <= h.t0 + h.life
