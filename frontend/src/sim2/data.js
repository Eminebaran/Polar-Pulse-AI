// Antarktika Yarımadası turizm koridoru: senaryo verisi
// Konumlar gerçek yerlerdir; olaylar sunum için kurgulanmış örnek bir gündür.

export const CATEGORIES = {
  weather: { label: 'Hava', color: '#2F6FB3', soft: '#DCE8F5' },
  danger: { label: 'Tehlike', color: '#D2491F', soft: '#F8E1D8' },
  animal: { label: 'Hayvan', color: '#2F7A57', soft: '#DCEFE5' },
  rule: { label: 'Koruma alanı', color: '#8A3D8F', soft: '#F1E2F1' },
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
  { name: 'Trinity Adası', lat: -63.78, lon: -60.75 },
  { name: 'Melchior Adaları', lat: -64.32, lon: -62.97 },
  { name: 'Biscoe Adaları', lat: -65.85, lon: -66.1 },
  { name: 'Adelaide Adası', lat: -67.25, lon: -68.7 },
  { name: 'Horseshoe Adası', lat: -67.82, lon: -67.28 },
]

/**
 * Kıyı direkleri: rotalar boyunca kıyıya yakın yerlerde en az MAST_SPACING_KM arayla otomatik yerleşir.
 * Alt kısmı su altında (akıntı, dalga, gelgit, su sıcaklığı), üst kısmı iletişim + meteoroloji.
 */
export const MAST_SPACING_KM = 50
export const MODULE_RANGE_KM = 30 // telsiz ufku: 10 m direk + 25 m gemi anteni ≈ 33 km
export const MAST_SPEC = {
  'Su üstü (direğin tepesi)': [
    ['Meteoroloji', 'Rüzgâr hızı ve yönü, basınç, hava sıcaklığı, nem, görüş mesafesi'],
    ['Gemi takibi', 'AIS alıcısı: menzildeki geminin konumu, hızı ve rotası'],
    ['İletişim', 'VHF/LoRa ile gemiler ve komşu direklerle; Iridium uydu ile buluta'],
    ['Enerji', 'Güneş paneli + soğuğa dayanıklı LiFePO4 batarya; kutup gecesinde düşük güç modu'],
  ],
  'Su altı (direğin alt kısmı)': [
    ['Akıntı', 'Akıntı hızı ve yönü (akustik/elektromanyetik akıntı ölçer)'],
    ['Dalga ve gelgit', 'Basınç sensörü: dalga yüksekliği ve su seviyesi'],
    ['Su sıcaklığı', 'Sıcaklık sensörü'],
    ['Koruma', 'Buz ve aysberg sürtünmesine karşı korunaklı koyda, kaya yüzeyine sabit'],
  ],
}

// Gemiler: durak listesi (MMSI numaraları kurgusaldır; ilk 3 hane bayrak ülkesinin MID kodu) (lat, lon, bekleme saati, yaklaşma mesafesi km).
// Gerçek deniz rotası scripts/build_routes.mjs ile kıyıdan en az 1 km uzakta kalacak şekilde hesaplanır.
export const SHIPS = [
  {
    id: 'aurora', name: 'Aurora Sky', mmsi: '311000101', flag: 'Bahamalar', kind: 'Kruvaziyer', people: '180 yolcu', kn: 12, start: 0,
    stops: [[-61.35, -60.4], [-62.57, -59.86, 1.5], [-63.08, -60.45], [-64.0, -61.75], [-64.67, -62.6, 2], [-64.82, -63.47, 1.5], [-65.16, -64.12]],
  },
  {
    id: 'albatros', name: 'Ocean Albatros', mmsi: '256000102', flag: 'Malta', kind: 'Kruvaziyer', people: '120 yolcu', kn: 12, start: 2.5,
    stops: [[-62.2, -58.5], [-62.99, -60.56, 1, 0.3], [-63.6, -61.2], [-64.0, -61.75], [-64.87, -62.87]],
  },
  {
    id: 'petrel', name: 'Ice Petrel', mmsi: '257000103', flag: 'Norveç', kind: 'Keşif gemisi', people: '60 yolcu', kn: 10, start: 0,
    stops: [[-65.16, -64.12], [-64.82, -63.47], [-64.0, -61.75], [-63.08, -60.45], [-61.4, -60.6]],
  },
  {
    id: 'horseshoe', name: 'Horseshoe Seferi', mmsi: '271000104', flag: 'Türkiye', kind: 'Türk araştırma gemisi', people: '35 bilim insanı', kn: 14, start: 0,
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
  { t: 3.0, cat: 'animal', icon: '🐧', title: 'Çenesi kayışlı penguen kolonisi', land: true, by: 'aurora', lat: -62.598, lon: -59.92, ttl: 999,
    detail: 'Half Moon Adası\'nda çenesi kayışlı penguen kolonisi; çıkarma alanı kalabalık.',
    advice: 'Çıkarma alanı yoğun; zodiac sırasını ayarlayın.', effect: null },
  { t: 5.0, cat: 'danger', icon: '🧊', title: 'Tabular aysberg ve buz parçaları', by: 'petrel', lat: -64.27, lon: -62.02, ttl: 24,
    detail: 'Yaklaşık 60 m yüksekliğinde tabular aysberg; çevresinde radarda zor görülen küçük buz parçaları var. Saatte ~0,5 km güneybatıya sürükleniyor.',
    advice: 'Hızı 6 knot\'a düşürün, aysbergden en az 2 km uzak durun.', effect: { radiusKm: 6, slowKn: 6 } },
  { t: 9.0, cat: 'animal', icon: '🐬', title: 'Orka grubu', by: 'albatros', lat: -63.55, lon: -61.1, ttl: 5,
    detail: 'Yaklaşık 8 orka; buz kenarında fok avlıyor.',
    advice: 'Hızı düşürün, motoru rölantide tutarak izleyin.', effect: { radiusKm: 5, slowKn: 6 } },
  { t: 13.0, cat: 'animal', icon: '🦭', title: 'Leopar foku sahilde', land: true, by: 'albatros', lat: -64.685, lon: -62.6, ttl: 6,
    detail: 'Cuverville çıkarma alanının yakınında leopar foku; papua (gentoo) penguenlerini avlıyor.',
    advice: 'Zodiac\'lar fokla mesafeyi korusun; yolcuları kıyıda bilgilendirin.', effect: null },
  { t: 15.5, cat: 'animal', icon: '🦭', title: 'Buz üzerinde Weddell fokları', by: 'horseshoe', lat: -65.7, lon: -65.3, ttl: 8,
    detail: 'Buz parçaları üzerinde dinlenen yaklaşık 15 Weddell foku.',
    advice: 'Fotoğraf için yavaşlayın; buz parçalarına çarpmayın.', effect: null },
]

export const SIM_HOURS = 32
export const SAFE_KM = { caution: 1.0, danger: 0.5 }
