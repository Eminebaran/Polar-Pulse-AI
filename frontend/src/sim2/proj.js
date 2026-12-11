// Yerel projeksiyon (km). Bölge küçük olduğu için sinüzoidal yaklaşım yeterli.
export const LAT0 = -64.3, LON0 = -62.5
const RAD = Math.PI / 180
export const toXY = (lat, lon) => [(lon - LON0) * 111.32 * Math.cos(lat * RAD), (lat - LAT0) * 110.57]
export const toLL = (x, y) => {
  const lat = y / 110.57 + LAT0
  return [lat, x / (111.32 * Math.cos(lat * RAD)) + LON0]
}
