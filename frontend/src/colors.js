import { scaleLinear } from 'd3-scale'

// Risk: deniz yeşili-gri → kehribar → işaret turuncusu → koyu erik
const riskStops = [0, 0.2, 0.35, 0.5, 0.65, 0.85, 1]
const riskCols = ['#C9D9D6', '#DCD9A8', '#F1C76B', '#F0954A', '#E8562A', '#A8273B', '#5B1A3A']
const hsStops = [0, 2, 4, 6, 8, 10, 13, 16]
const hsCols = ['#D5E3E8', '#B7D0DA', '#8FB3C6', '#6D93B0', '#F0954A', '#E8562A', '#A8273B', '#5B1A3A']
const windStops = [0, 8, 14, 20, 25, 30, 35]
const windCols = ['#D5E3E8', '#A9C6D3', '#7FA5BE', '#F1C76B', '#E8562A', '#A8273B', '#5B1A3A']

const scales = {
  risk: scaleLinear().domain(riskStops).range(riskCols).clamp(true),
  hs: scaleLinear().domain(hsStops).range(hsCols).clamp(true),
  wind: scaleLinear().domain(windStops).range(windCols).clamp(true),
}

const grad = (stops, cols, max) =>
  `linear-gradient(90deg, ${cols.map((c, i) => `${c} ${(stops[i] / max) * 100}%`).join(', ')})`

export const LAYERS = {
  risk: { label: 'Sefer riski (seçili gemi tipi)', gradient: grad(riskStops, riskCols, 1), ticks: ['%0', '%35', '%65', '%100'] },
  hs: { label: 'Belirgin dalga yüksekliği (m)', gradient: grad(hsStops, hsCols, 16), ticks: ['0', '4', '8', '12', '16'] },
  wind: { label: 'Rüzgâr hızı (m/s)', gradient: grad(windStops, windCols, 35), ticks: ['0', '10', '20', '30'] },
}

export const colorFor = (layer, v) => scales[layer](v)
