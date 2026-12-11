// Donanım paket tipleri (firmware ile aynı numaralar) → simülasyon işareti
export const HW_TYPES = {
  1: { key: 'BALINA', label: 'Balina', cat: 'animal', icon: '🐋', effect: { radiusKm: 5, slowKn: 8 }, ttl: 6 },
  2: { key: 'ORKA', label: 'Orka', cat: 'animal', icon: '🐬', effect: { radiusKm: 5, slowKn: 8 }, ttl: 5 },
  3: { key: 'FOK', label: 'Fok', cat: 'animal', icon: '🦭', effect: { radiusKm: 3, slowKn: 8 }, ttl: 6 },
  4: { key: 'PENGUEN', label: 'Penguen', cat: 'animal', icon: '🐧', effect: { radiusKm: 3, slowKn: 8 }, ttl: 12 },
  5: { key: 'AYSBERG', label: 'Aysberg', cat: 'danger', icon: '🧊', effect: { radiusKm: 6, slowKn: 6 }, ttl: 24 },
  6: { key: 'DENIZ BUZU', label: 'Deniz buzu', cat: 'danger', icon: '❄️', effect: { radiusKm: 8, slowKn: 5 }, ttl: 24 },
  7: { key: 'HAVA', label: 'Hava değişimi', cat: 'weather', icon: '💨', effect: { radiusKm: 15, slowKn: 8 }, ttl: 6 },
  8: { key: 'SOS', label: 'SOS / kaza', cat: 'danger', icon: '🆘', effect: { radiusKm: 10, slowKn: 6 }, ttl: 12 },
}
export const ADVICE = {
  animal: 'Bölgede hızı düşürün, hayvanlara 100 m\'den fazla yaklaşmayın.',
  danger: 'Bölgede hızı düşürün, gözcü verin; gerekirse rotayı açığa kaydırın.',
  weather: 'Dar geçişleri ve çıkarma operasyonlarını erteleyin; hızı düşürün.',
}
// Kart kimliği → simülasyondaki gemi
export const NODE_SHIP = { A: 'petrel', B: 'horseshoe' }
