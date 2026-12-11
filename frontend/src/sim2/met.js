// Kıyı direklerinin ölçtüğü meteoroloji ve oşinografi alanları (senaryo).
// Değerler fiziksel olarak makul ama kurgusaldır: bir rüzgâr olayı, bir sis bankası,
// kuzeybatıdan gelen bir fırtına cephesi ve gelgit akıntıları.
import { toXY } from './proj.js'

const D2R = Math.PI / 180
const gauss = (x, s) => Math.exp(-(x * x) / (2 * s * s))
const clamp01 = (x) => Math.max(0, Math.min(1, x))
const hyp = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])

const DECEPTION = toXY(-62.97, -60.6)
const BELLOWS = toXY(-63.0, -60.56)
const LEMAIRE = toXY(-65.07, -63.98)
const FOG = toXY(-64.25, -62.1)

// Fırtına cephesi: kuzeybatıdan güneydoğuya 25 km/sa ilerler, t=18'de Güney Shetland'a varır
const FRONT_DIR = [Math.sin(150 * D2R), Math.cos(150 * D2R)] // 150°: güneydoğu (x doğu, y kuzey)
const FRONT_REF = toXY(-62.3, -59.8)
const frontArrival = (xy) => 18 + ((xy[0] - FRONT_REF[0]) * FRONT_DIR[0] + (xy[1] - FRONT_REF[1]) * FRONT_DIR[1]) / 25

export const tide = (xy, t) => Math.sin((2 * Math.PI * t) / 12.42 + xy[1] / 150)

export function meteo(xy, t) {
  const ta = frontArrival(xy)
  const frontWind = clamp01((t - ta + 1) / 4) // cephe geçerken rüzgâr artar
  const preFront = clamp01((t - (ta - 9)) / 9) // cepheden 9 saat önce basınç düşmeye başlar
  const dDec = hyp(xy, DECEPTION)
  const decWind = 22 * gauss(t - 9, 1.6) * gauss(dDec, 30)
  const decP = 2.5 * clamp01((t - 6) / 3) * (1 - clamp01((t - 11) / 4)) * gauss(dDec, 35)

  const wind = 11 + 3 * Math.sin((2 * Math.PI * t) / 24 + xy[0] / 90) + decWind + 21 * frontWind
  const windDir = (frontWind > 0.3 ? 300 : 250) + 15 * Math.sin(t / 3) // nereden esiyor (derece)
  const pressure = 989 + 1.5 * Math.sin((2 * Math.PI * t) / 24) - decP - 15 * preFront + 4 * clamp01((t - ta - 3) / 6)
  const airTemp = -0.5 + xy[1] / 90 + 1.8 * Math.sin((2 * Math.PI * (t - 8)) / 24) - 4 * frontWind
  const dFog = hyp(xy, FOG)
  const fogOn = clamp01((t - 10.5) / 0.7) * (1 - clamp01((t - 14.5) / 1))
  const visibility = dFog < 40 && fogOn > 0 ? Math.max(0.3, 20 - fogOn * 19.7 * clamp01(1.25 - dFog / 40)) : 20
  return { wind, windDir: ((windDir % 360) + 360) % 360, pressure, airTemp, visibility }
}

export function ocean(xy, t, wind) {
  const tid = tide(xy, t)
  const site = 1 + 3.2 * gauss(hyp(xy, BELLOWS), 6) + 2.2 * gauss(hyp(xy, LEMAIRE), 8)
  const current = 0.25 + 0.55 * site * Math.abs(tid)
  const currentDir = tid >= 0 ? 35 : 215 // nereye akıyor
  const waveH = 0.35 + 0.0105 * Math.pow(wind, 1.45)
  return { current, currentDir, waveH, seaLevel: 0.75 * tid, waterTemp: -0.6 + 0.4 * Math.sin((2 * Math.PI * t) / 24) + xy[1] / 400 }
}

export const THRESH = { wind: 28, pDrop3h: 4, visibility: 1.0, current: 2.0 }
