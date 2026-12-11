// Antarktika Yarımadası turizm koridoru: senaryo verisi
// Konumlar gerçek yerlerdir; olaylar sunum için kurgulanmış örnek bir gündür.

export const CATEGORIES = {
  weather: { label: 'Hava', color: '#2F6FB3', soft: '#DCE8F5' },
  danger: { label: 'Tehlike', color: '#D2491F', soft: '#F8E1D8' },
  animal: { label: 'Hayvan', color: '#2F7A57', soft: '#DCEFE5' },
}

export const PLACES = [
  { name: 'Kral George Adası', lat: -62.08, lon: -58.6 },
  { name: 'Half Moon Adası', lat: -62.6, lon: -59.92 },
  { name: 'Deception Adası', lat: -62.96, lon: -60.62 },
  { name: 'Gerlache Boğazı', lat: -64.15, lon: -61.95 },
  { name: 'Cuverville Adası', lat: -64.68, lon: -62.62 },
  { name: 'Paradise Limanı', lat: -64.88, lon: -62.88 },
  { name: 'Port Lockroy', lat: -64.825, lon: -63.49 },
  { name: 'Lemaire Kanalı', lat: -65.07, lon: -63.98 },
  { name: 'Petermann Adası', lat: -65.17, lon: -64.15 },
  { name: 'Adelaide Adası', lat: -67.25, lon: -68.7 },
  { name: 'Horseshoe Adası (Türk Bilim Üssü)', lat: -67.82, lon: -67.28 },
]

/** Düşük maliyetli kıyı modülleri: güneş paneli + GPS + AIS alıcısı + LoRa + rüzgâr/sıcaklık/basınç */
export const MODULES = [
  { id: 'm-kg', name: 'Kral George modülü', lat: -62.17, lon: -58.48 },
  { id: 'm-hm', name: 'Half Moon modülü', lat: -62.595, lon: -59.905 },
  { id: 'm-dc', name: 'Deception modülü', lat: -63.0, lon: -60.56 },
  { id: 'm-ge', name: 'Gerlache modülü', lat: -64.15, lon: -61.6 },
  { id: 'm-cv', name: 'Cuverville modülü', lat: -64.68, lon: -62.63 },
  { id: 'm-pl', name: 'Port Lockroy modülü', lat: -64.825, lon: -63.49 },
  { id: 'm-pt', name: 'Petermann modülü', lat: -65.175, lon: -64.14 },
  { id: 'm-hs', name: 'Horseshoe modülü', lat: -67.83, lon: -67.25 },
]
export const MODULE_RANGE_KM = 25
export const MODULE_SPEC = [
  ['Enerji', 'Güneş paneli + soğuğa dayanıklı LiFePO4 batarya'],
  ['Konum', 'GPS (sabit nokta referansı)'],
  ['Gemi takibi', 'AIS alıcısı: menzildeki geminin konumu ve hızı'],
  ['İletişim', 'LoRa (gemi ve modüller arası) + Iridium SBD (buluta)'],
  ['Sensörler', 'Rüzgâr, sıcaklık, basınç'],
  ['Kurulum', 'Kayaya vidasız ağırlık tabanlı, iz bırakmayan'],
]

// Gemiler: durak listesi (lat, lon, bekleme saati, yaklaşma mesafesi km).
// Gerçek deniz rotası scripts/build_routes.mjs ile kıyıdan en az 1 km uzakta kalacak şekilde hesaplanır.
export const SHIPS = [
  {
    id: 'aurora', name: 'Aurora Sky', kind: 'Kruvaziyer', people: '180 yolcu', kn: 12, start: 0,
    stops: [[-61.35, -60.4], [-62.57, -59.86, 1.5], [-63.08, -60.45], [-64.0, -61.75], [-64.67, -62.6, 2], [-64.82, -63.47, 1.5], [-65.16, -64.12]],
  },
  {
    id: 'albatros', name: 'Ocean Albatros', kind: 'Kruvaziyer', people: '120 yolcu', kn: 12, start: 2.5,
    stops: [[-62.2, -58.5], [-62.99, -60.56, 1, 0.3], [-63.6, -61.2], [-64.0, -61.75], [-64.87, -62.87]],
  },
  {
    id: 'petrel', name: 'Ice Petrel', kind: 'Keşif gemisi', people: '60 yolcu', kn: 10, start: 0,
    stops: [[-65.16, -64.12], [-64.82, -63.47], [-64.0, -61.75], [-63.08, -60.45], [-61.4, -60.6]],
  },
  {
    id: 'horseshoe', name: 'Horseshoe Seferi', kind: 'Türk araştırma gemisi', people: '35 bilim insanı', kn: 14, start: 0,
    stops: [[-63.15, -61.35], [-64.0, -61.75], [-64.82, -63.47], [-67.82, -67.28]],
  },
]

/**
 * Senaryolu ihbarlar. by: gemi id ya da modül id
 * effect: { radiusKm, slowKn } → bu bölgede ihbarı almış gemiler yavaşlar
 */
export const EVENTS = [
  { t: 0.6, cat: 'animal', icon: '🐧', title: 'Adélie penguen kolonisi', land: true, by: 'petrel', lat: -65.17, lon: -64.13, ttl: 999,
    detail: 'Petermann Adası\'nın kuzey sahilinde yaklaşık 3.000 çift; kuluçka dönemi.',
    advice: 'Karaya çıkarken kolonilere 5 m\'den fazla yaklaşmayın.', effect: null },
  { t: 1.3, cat: 'danger', icon: '🧊', title: 'Lemaire Kanalı\'nda deniz buzu', by: 'petrel', lat: -65.06, lon: -63.95, ttl: 24,
    detail: 'Kanalın güney çıkışında yaklaşık %60 buz örtüsü. Geçiş mümkün ama yavaş.',
    advice: 'Kanalda hızı 5 knot\'a düşürün; buz sınıfı olmayan gemiler beklesin.', effect: { radiusKm: 8, slowKn: 5 } },
  { t: 1.9, cat: 'animal', icon: '🐋', title: 'Kambur balina grubu', by: 'aurora', lat: -62.38, lon: -59.62, ttl: 6,
    detail: '6 kambur balina, beslenme davranışı gösteriyor; yavaşça kuzeydoğuya ilerliyor.',
    advice: 'Bölgede hızı 8 knot\'a düşürün, balinalara 100 m\'den fazla yaklaşmayın.', effect: { radiusKm: 6, slowKn: 8 } },
  { t: 3.0, cat: 'animal', icon: '🐧', title: 'Çenesi kayışlı penguen kolonisi', land: true, by: 'm-hm', lat: -62.598, lon: -59.92, ttl: 999,
    detail: 'Half Moon Adası\'nda çenesi kayışlı penguen kolonisi; modülün kamerası çıkarma alanında yoğunluk görüyor.',
    advice: 'Çıkarma alanı yoğun; zodiac sırasını ayarlayın.', effect: null },
  { t: 5.0, cat: 'danger', icon: '🧊', title: 'Tabular aysberg ve buz parçaları', by: 'petrel', lat: -64.27, lon: -62.02, ttl: 24,
    detail: 'Yaklaşık 60 m yüksekliğinde tabular aysberg; çevresinde radarda zor görülen küçük buz parçaları var. Saatte ~0,5 km güneybatıya sürükleniyor.',
    advice: 'Hızı 6 knot\'a düşürün, aysbergden en az 2 km uzak durun.', effect: { radiusKm: 6, slowKn: 6 } },
  { t: 7.5, cat: 'weather', icon: '💨', title: 'Rüzgâr hızlanıyor', by: 'm-dc', lat: -63.0, lon: -60.6, ttl: 8,
    detail: 'Deception modülü: rüzgâr 15 knot\'tan 32 knot\'a çıktı, basınç son 3 saatte 6 hPa düştü.',
    advice: 'Neptune\'s Bellows dar geçişini rüzgâr düşene kadar (≈4 saat) ertelemeyi düşünün.', effect: { radiusKm: 18, slowKn: 7 } },
  { t: 9.0, cat: 'animal', icon: '🐬', title: 'Orka grubu', by: 'albatros', lat: -63.55, lon: -61.1, ttl: 5,
    detail: 'Yaklaşık 8 orka; buz kenarında fok avlıyor.',
    advice: 'Hızı düşürün, motoru rölantide tutarak izleyin.', effect: { radiusKm: 5, slowKn: 6 } },
  { t: 11.0, cat: 'weather', icon: '🌫️', title: 'Yoğun sis, görüş 300 m', by: 'aurora', lat: -64.4, lon: -62.2, ttl: 4,
    detail: 'Gerlache Boğazı\'nın güneyinde sis bankası; görüş yaklaşık 300 m.',
    advice: 'Hızı 6 knot\'a düşürün, radar gözcüsü ve ses işareti kullanın.', effect: { radiusKm: 10, slowKn: 6 } },
  { t: 13.0, cat: 'animal', icon: '🦭', title: 'Leopar foku sahilde', land: true, by: 'm-cv', lat: -64.685, lon: -62.6, ttl: 6,
    detail: 'Cuverville çıkarma alanının yakınında leopar foku; papua (gentoo) penguenlerini avlıyor.',
    advice: 'Zodiac\'lar fokla mesafeyi korusun; yolcuları kıyıda bilgilendirin.', effect: null },
  { t: 15.5, cat: 'animal', icon: '🦭', title: 'Buz üzerinde Weddell fokları', by: 'horseshoe', lat: -65.7, lon: -65.3, ttl: 8,
    detail: 'Buz parçaları üzerinde dinlenen yaklaşık 15 Weddell foku.',
    advice: 'Fotoğraf için yavaşlayın; buz parçalarına çarpmayın.', effect: null },
  { t: 18.0, cat: 'weather', icon: '🌀', title: 'Yaklaşan fırtına', by: 'm-pl', lat: -64.6, lon: -63.2, ttl: 24,
    detail: 'Port Lockroy modülünde basınç düşüşü + hava tahmini: yarın öğleden sonra 40 knot rüzgâr ve 5 m dalga bekleniyor (Drake Geçidi).',
    advice: 'Kuzeye dönüş planlayan gemiler Drake geçişini 24 saat ertelesin.', effect: null },
]

export const SIM_HOURS = 32
export const SAFE_KM = { caution: 1.0, danger: 0.5 }
