const AYLAR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']

export function fmtTime(iso, withYear = false) {
  if (!iso) return '–'
  const d = new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z')
  const hh = String(d.getUTCHours()).padStart(2, '0')
  return `${d.getUTCDate()} ${AYLAR[d.getUTCMonth()]}${withYear ? ' ' + d.getUTCFullYear() : ''}, ${hh}:00 UTC`
}
export const pct = (p) => (p == null ? '–' : `%${Math.round(p * 100)}`)
export const usd = (x) => (x == null ? '–' : '$' + Math.round(x).toLocaleString('tr-TR'))
export const levelKey = (p) => (p == null ? 'none' : p < 0.35 ? 'low' : p < 0.65 ? 'medium' : 'high')
export const toMs = (iso) => new Date(iso.endsWith('Z') || iso.includes('+') ? iso : iso + 'Z').getTime()
