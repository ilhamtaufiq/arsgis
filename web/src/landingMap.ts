import type { Geometry, Position } from 'geojson'

/** Proyeksi lon/lat sederhana (equirectangular terkoreksi cos lintang tengah)
 * untuk menggambar poligon desa sebagai SVG di landing. Bukan untuk pengukuran. */
export function projectPaths(
  geometries: (Geometry | null)[],
  width = 800,
  height = 620,
  pad = 12,
): (string | null)[] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const ringsOf = (g: Geometry | null): Position[][] => {
    if (!g) return []
    if (g.type === 'Polygon') return g.coordinates
    if (g.type === 'MultiPolygon') return g.coordinates.flat()
    return []
  }
  const all = geometries.map(ringsOf)
  for (const rings of all)
    for (const ring of rings)
      for (const [lon, lat] of ring) {
        if (lon < minX) minX = lon
        if (lon > maxX) maxX = lon
        if (lat < minY) minY = lat
        if (lat > maxY) maxY = lat
      }
  if (!Number.isFinite(minX)) return geometries.map(() => null)
  const kx = Math.cos((((minY + maxY) / 2) * Math.PI) / 180)
  const scale = Math.min((width - pad * 2) / ((maxX - minX) * kx), (height - pad * 2) / (maxY - minY))
  const ox = (width - (maxX - minX) * kx * scale) / 2
  const oy = (height - (maxY - minY) * scale) / 2
  const px = (lon: number) => (ox + (lon - minX) * kx * scale).toFixed(1)
  const py = (lat: number) => (oy + (maxY - lat) * scale).toFixed(1)
  return all.map((rings) => {
    if (!rings.length) return null
    return rings
      .map((ring) => ring.map(([lon, lat], i) => `${i === 0 ? 'M' : 'L'}${px(lon)} ${py(lat)}`).join('') + 'Z')
      .join('')
  })
}
