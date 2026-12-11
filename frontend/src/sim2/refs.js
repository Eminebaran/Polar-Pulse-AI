// Gerçek referans katmanları: COMNAP tesisleri ve Antarktika Antlaşması koruma alanları (ASPA / ASMA)
import comnap from './comnap.json' with { type: 'json' }
import { toXY } from './proj.js'

export const STATIONS = comnap.facilities.map((s) => ({ ...s, xy: toXY(s.lat, s.lon) }))
export const STATION_SOURCE = comnap.source

const dm = (d, m = 0, s = 0) => -(d + m / 60 + s / 3600) // güney enlem / batı boylam → negatif
const rFromArea = (km2) => Math.sqrt(km2 / Math.PI)

/**
 * Koruma alanları. Konumlar ATCM yönetim planlarındaki merkez koordinatlarıdır.
 * Kesin sınırlar çokgendir; burada daire ya da enlem–boylam kutusu ile YAKLAŞIK gösterilir.
 * marine: deniz alanı içeriyor → gemi rotası açısından önemli.
 */
export const PROTECTED = [
  // Deniz ASPA'ları: 2024'te ASPA 152 ve 153 tek alan olarak ASPA 182 altında birleştirildi (Measure 17 (2024)).
  { id: 'aspa182a', kind: 'ASPA', code: 'ASPA 182', name: 'Batı Bransfield Boğazı', marine: true, alert: true,
    shape: { type: 'box', s: dm(63, 35), n: dm(63, 20), w: dm(62, 30), e: dm(61, 45) }, note: 'eski ASPA 152 sınırları (2015 planı)',
    why: 'Low Adası çevresinde 200 m\'ye kadar sığ deniz tabanı; bilimsel balık ve bentik canlı örneklemesi yapılan referans alan.' },
  { id: 'aspa182b', kind: 'ASPA', code: 'ASPA 182', name: 'Doğu Dallmann Koyu', marine: true, alert: true,
    shape: { type: 'box', s: dm(64, 20), n: dm(64, 0), w: dm(62, 50), e: dm(62, 18) }, note: 'eski ASPA 153 sınırları (2015 planı); doğu sınırı Brabant Adası kıyısı',
    why: 'Brabant Adası açıklarında deniz tabanı ekosistemi; ABD Palmer araştırmalarının örnekleme alanı.' },
  { id: 'aspa144', kind: 'ASPA', code: 'ASPA 144', name: 'Chile Koyu (Discovery Koyu)', marine: true, alert: true,
    shape: { type: 'circle', lat: dm(62, 29), lon: dm(59, 40), rKm: 2 }, why: 'Greenwich Adası\'nda sığ deniz tabanı topluluğu.' },
  { id: 'aspa146', kind: 'ASPA', code: 'ASPA 146', name: 'South Bay, Doumer Adası', marine: true, alert: true,
    shape: { type: 'circle', lat: dm(64, 51), lon: dm(63, 34), rKm: 1.5 }, why: 'Sığ deniz tabanı (bentik) ekosistemi; Yelcho istasyonu yakınında.' },
  { id: 'aspa145', kind: 'ASPA', code: 'ASPA 145', name: 'Port Foster (Deception)', marine: true, alert: false,
    shape: { type: 'circle', lat: -62.95, lon: -60.62, rKm: 1.2 }, note: 'iki ayrı deniz tabanı alt bölgesi; konum temsilî',
    why: 'Volkanik kaldera içindeki deniz tabanı canlıları.' },
  // Kara ASPA'ları (çıkarma izne tabi)
  { id: 'aspa113', kind: 'ASPA', code: 'ASPA 113', name: 'Litchfield Adası', shape: { type: 'circle', lat: dm(64, 46), lon: dm(64, 6), rKm: rFromArea(0.34) },
    verified: true, why: 'Arthur Limanı\'nda zengin yosun örtüsü ve kuş kolonileri; Palmer istasyonunun 1,5 km batısı.' },
  { id: 'aspa139', kind: 'ASPA', code: 'ASPA 139', name: 'Biscoe Point', shape: { type: 'circle', lat: dm(64, 48), lon: dm(63, 47), rKm: 0.8 },
    verified: true, why: 'Penguen kolonileri ve bitki örtüsü; ASMA 7 içinde.' },
  { id: 'aspa134', kind: 'ASPA', code: 'ASPA 134', name: 'Cierva Point ve açık adalar', shape: { type: 'circle', lat: dm(64, 10), lon: dm(61, 1), rKm: 2 },
    verified: true, why: 'Kuş kolonileri ve karasal bitki örtüsü; Primavera istasyonu yanında.' },
  { id: 'aspa108', kind: 'ASPA', code: 'ASPA 108', name: 'Green Island, Berthelot Adaları', shape: { type: 'circle', lat: dm(65, 19), lon: dm(64, 9), rKm: 0.6 },
    why: 'Yosun örtüsü; Vernadsky istasyonu yakınında.' },
  { id: 'aspa129', kind: 'ASPA', code: 'ASPA 129', name: 'Rothera Point', shape: { type: 'circle', lat: dm(67, 34), lon: dm(68, 8), rKm: 0.3 },
    verified: true, why: 'İstasyon etkisini izlemek için kontrol alanı (5 m kontur üstü; kıyı dahil değil).' },
  { id: 'aspa117', kind: 'ASPA', code: 'ASPA 117', name: 'Avian Adası', shape: { type: 'circle', lat: dm(67, 46), lon: dm(68, 54), rKm: rFromArea(0.49) + 0.1 },
    verified: true, why: 'Adélie penguen ve kuş kolonileri; kıyıdan 100 m\'lik deniz şeridi dahil.' },
  { id: 'aspa107', kind: 'ASPA', code: 'ASPA 107', name: 'Emperor Adası (Dion Adaları)', shape: { type: 'circle', lat: dm(67, 52), lon: dm(68, 42), rKm: 0.5 },
    why: 'Yarımadanın batısındaki imparator penguen kolonisi.' },
  { id: 'aspa115', kind: 'ASPA', code: 'ASPA 115', name: 'Lagotellerie Adası', shape: { type: 'circle', lat: dm(67, 53, 20), lon: dm(67, 25, 30), rKm: rFromArea(1.58) },
    verified: true, why: 'Bitki örtüsü ve kuşlar; Horseshoe Adası\'nın güney ucunun 3,25 km batısı.' },
  { id: 'aspa181', kind: 'ASPA', code: 'ASPA 181', name: 'Farrier Col, Horseshoe Adası', shape: { type: 'circle', lat: -67.84, lon: -67.2, rKm: 1.2 },
    note: 'konum yaklaşık; kesin sınır Measure 16 (2024) planında', why: '2024\'te ilan edildi; Türk Bilim Araştırma Kampı ile aynı adada.' },
  { id: 'aspa126', kind: 'ASPA', code: 'ASPA 126', name: 'Byers Yarımadası', shape: { type: 'circle', lat: dm(62, 38), lon: dm(61, 5), rKm: 5 },
    why: 'Livingston Adası\'nda göller, fosiller ve bitki örtüsü.' },
  { id: 'aspa149', kind: 'ASPA', code: 'ASPA 149', name: 'Cape Shirreff', shape: { type: 'circle', lat: dm(62, 28), lon: dm(60, 47), rKm: 2.5 },
    why: 'Kürklü fok ve penguen kolonileri; uzun süreli izleme alanı.' },
  { id: 'aspa112', kind: 'ASPA', code: 'ASPA 112', name: 'Coppermine Yarımadası', shape: { type: 'circle', lat: dm(62, 23), lon: dm(59, 42), rKm: 1 },
    why: 'Robert Adası\'nda bitki örtüsü.' },
  { id: 'aspa133', kind: 'ASPA', code: 'ASPA 133', name: 'Harmony Point', shape: { type: 'circle', lat: dm(62, 18), lon: dm(59, 14), rKm: 2 },
    why: 'Nelson Adası\'nda büyük kuş kolonileri.' },
  { id: 'aspa150', kind: 'ASPA', code: 'ASPA 150', name: 'Ardley Adası', shape: { type: 'circle', lat: dm(62, 13), lon: dm(58, 56), rKm: 0.8 },
    why: 'Papua ve Adélie penguen kolonileri.' },
  { id: 'aspa171', kind: 'ASPA', code: 'ASPA 171', name: 'Narębski Point', shape: { type: 'circle', lat: dm(62, 14), lon: dm(58, 46), rKm: 1 },
    why: 'Barton Yarımadası\'nda bitki örtüsü ve kuşlar.' },
  { id: 'aspa132', kind: 'ASPA', code: 'ASPA 132', name: 'Potter Yarımadası', shape: { type: 'circle', lat: dm(62, 15), lon: dm(58, 40), rKm: 1.2 },
    why: 'Fil foku ve penguen kolonileri.' },
  { id: 'aspa128', kind: 'ASPA', code: 'ASPA 128', name: 'Admiralty Koyu batı kıyısı', shape: { type: 'circle', lat: dm(62, 11), lon: dm(58, 27), rKm: 4 },
    why: 'Uzun süreli kuş ve fok izleme alanı.' },
  { id: 'aspa151', kind: 'ASPA', code: 'ASPA 151', name: 'Lions Rump', shape: { type: 'circle', lat: dm(62, 8), lon: dm(58, 7), rKm: 1.5 },
    why: 'Kral George Adası\'nda bozulmamış kıyı ekosistemi.' },
  { id: 'aspa148', kind: 'ASPA', code: 'ASPA 148', name: 'Mount Flora, Hope Koyu', shape: { type: 'circle', lat: dm(63, 25), lon: dm(57, 1), rKm: 1 },
    why: 'Jura dönemi bitki fosilleri.' },
  // ASMA: yönetilen alanlar (giriş serbest, yönetim planındaki kurallar geçerli)
  { id: 'asma1', kind: 'ASMA', code: 'ASMA 1', name: 'Admiralty Koyu', marine: true, shape: { type: 'circle', lat: dm(62, 9), lon: dm(58, 28), rKm: rFromArea(370) },
    note: 'daire yaklaşımı', why: 'Çok uluslu istasyonlar (Arctowski, Ferraz, Machu Picchu) ve yoğun bilimsel çalışma.' },
  { id: 'asma4', kind: 'ASMA', code: 'ASMA 4', name: 'Deception Adası', marine: true, alert: true, shape: { type: 'circle', lat: -62.95, lon: -60.63, rKm: 8.5 },
    note: 'daire yaklaşımı', why: 'Aktif volkan; İspanya ve Arjantin istasyonları, ASPA 140 ve 145 alt alanları, ziyaretçi bölgeleri (Whalers Bay).' },
  { id: 'asma7', kind: 'ASMA', code: 'ASMA 7', name: 'Güneybatı Anvers Adası ve Palmer Havzası', marine: true, alert: true,
    shape: { type: 'circle', lat: dm(64, 50), lon: dm(64, 0), rKm: rFromArea(3275) * 0.8 },
    note: 'daire yaklaşımı (gerçek alan 3.275 km²)', why: 'Palmer LTER uzun süreli ekoloji alanı; ziyaretçi, operasyon ve kısıtlı bölgeler tanımlı.' },
]

export const RULES = {
  ASPA: { label: 'Özel Korunan Alan', color: '#B0306A', entry: 'Giriş yalnızca ulusal yetkili makamdan alınmış izinle; çıkarma ve demirleme yapılmaz.' },
  ASMA: { label: 'Özel Yönetilen Alan', color: '#6E56B8', entry: 'Giriş serbest; yönetim planındaki bölge kuralları (ziyaretçi bölgesi, kısıtlı bölge) geçerli.' },
}

// Geometri (yerel km)
for (const a of PROTECTED) {
  const sh = a.shape
  if (sh.type === 'circle') { a.xy = toXY(sh.lat, sh.lon); a.rKm = sh.rKm }
  else {
    a.poly = [[sh.n, sh.w], [sh.n, sh.e], [sh.s, sh.e], [sh.s, sh.w]].map(([la, lo]) => toXY(la, lo))
    a.xy = [a.poly.reduce((s, p) => s + p[0], 0) / 4, a.poly.reduce((s, p) => s + p[1], 0) / 4]
  }
}
function inPoly(p, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
/** Nokta alanın içinde mi (pay km kadar genişletilmiş daire). */
export function inArea(a, p, pad = 0) {
  if (a.poly) return inPoly(p, a.poly)
  return Math.hypot(p[0] - a.xy[0], p[1] - a.xy[1]) <= a.rKm + pad
}
export const areasAt = (p, pad = 0) => PROTECTED.filter((a) => inArea(a, p, pad))
