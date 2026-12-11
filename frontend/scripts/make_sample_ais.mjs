// SENTETİK örnek AIS izi üretir (gerçek gemi verisi DEĞİLDİR). Sütun düzeni MarineTraffic CSV dışa aktarmasına benzer.
// Amaç: AIS içe aktarma özelliğini denemek. İz, Dallmann Koyu'ndaki ASPA 182'den geçerek Melchior Adaları'nda demirler.
// Çalıştır: node scripts/make_sample_ais.mjs → public/ornek_ais_izi.csv
import { writeFileSync } from 'node:fs'
import { nearestShore, onLand, toLL, toXY } from '../src/sim2/model.js'

const WP = [ // lat, lon, hız (knot), bekleme (saat)
  [-62.95, -63.30, 11], [-63.70, -63.05, 11], [-64.05, -62.70, 9], [-64.22, -62.80, 6], [-64.31, -62.93, 4, 2.0], [-64.22, -63.30, 10], [-63.90, -63.70, 10],
]
const STEP_MIN = 5
const t0 = Date.parse('2026-12-12T09:00:00Z')
const rows = []
let tMin = 0
for (let i = 1; i < WP.length; i++) {
  const a = toXY(WP[i - 1][0], WP[i - 1][1]), b = toXY(WP[i][0], WP[i][1])
  const km = Math.hypot(b[0] - a[0], b[1] - a[1]), kn = WP[i - 1][2]
  const cog = ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360
  const n = Math.max(1, Math.round((km / (kn * 1.852)) * 60 / STEP_MIN))
  for (let k = 0; k < n; k++) {
    const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
    if (onLand(p) || nearestShore(p).km < 0.5) throw new Error(`iz karaya çok yakın: ${toLL(...p)}`)
    const [lat, lon] = toLL(...p)
    rows.push([lat, lon, kn, cog, tMin]); tMin += STEP_MIN
  }
  const dwell = WP[i][3]
  if (dwell) for (let m = 0; m < dwell * 60; m += 15) { rows.push([WP[i][0], WP[i][1], 0, cog, tMin]); tMin += 15 }
}
const last = WP[WP.length - 1]; rows.push([last[0], last[1], last[2], 200, tMin])
const iso = (m) => new Date(t0 + m * 60000).toISOString().replace('.000Z', 'Z')
const csv = ['# SENTETIK ORNEK - gercek gemi verisi degildir. Sutun duzeni MarineTraffic CSV disa aktarmasina benzer.',
  'MMSI,SHIPNAME,LAT,LON,SPEED,COURSE,TIMESTAMP',
  ...rows.map(([la, lo, sp, co, m]) => `999000001,ORNEK AIS GEMISI,${la.toFixed(5)},${lo.toFixed(5)},${sp.toFixed(1)},${co.toFixed(0)},${iso(m)}`)].join('\n')
writeFileSync(new URL('../public/ornek_ais_izi.csv', import.meta.url), csv + '\n')
console.log(rows.length, 'kayıt,', (tMin / 60).toFixed(1), 'saat')
