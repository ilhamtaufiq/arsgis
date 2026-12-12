import L from 'leaflet'
import '@geoman-io/leaflet-geoman-free'
import '@geoman-io/leaflet-geoman-free/dist/leaflet-geoman.css'
import type { FeatureCollection } from 'geojson'
import { exportFileName } from './fileName'
import { useMapStore } from './store'
import { formatJarak, formatLuas } from './format'

// Gambar pengguna disimpan di satu grup. Satu peta aktif pada satu waktu, jadi cukup satu grup.
let drawn: L.FeatureGroup | null = null

const DRAW_STYLE: L.PathOptions = { color: '#DF5E3A', weight: 2, fillColor: '#DF5E3A', fillOpacity: 0.15 }

/** Pasang geoman dan grup gambar ke peta. Mengembalikan fungsi pelepas. */
export function attachDrawing(map: L.Map): () => void {
  const group = L.featureGroup().addTo(map)
  drawn = group
  map.pm.setGlobalOptions({ layerGroup: group, pathOptions: DRAW_STYLE, templineStyle: DRAW_STYLE, hintlineStyle: DRAW_STYLE })
  map.pm.setLang('id')

  const sync = () => useMapStore.getState().setDrawnCount(group.getLayers().length)
  const onCreate = (e: { layer: L.Layer }) => {
    sync()
    // Hasil ukur untuk garis (jarak) dan poligon (luas + keliling).
    const layer = e.layer as L.Polyline
    if (typeof layer.getLatLngs === 'function') {
      const pts = (layer.getLatLngs() as L.LatLng[]).flat(2) as L.LatLng[]
      if (pts.length >= 2) {
        let jarak = 0
        for (let i = 1; i < pts.length; i++) jarak += pts[i - 1].distanceTo(pts[i])
        const tertutup = pts[0].equals(pts[pts.length - 1]) || e.layer instanceof L.Polygon
        if (tertutup && pts.length >= 3) {
          if (!pts[0].equals(pts[pts.length - 1])) jarak += pts[pts.length - 1].distanceTo(pts[0])
          useMapStore.getState().setHasilUkur(`Luas ${formatLuas(luasSferis(pts))} · keliling ${formatJarak(jarak)}`)
        } else {
          useMapStore.getState().setHasilUkur(`Jarak ${formatJarak(jarak)}`)
        }
      }
    }
    // Selesai satu bentuk, kembali ke mode biasa supaya klik berikutnya tidak menggambar lagi.
    useMapStore.getState().setDrawMode(null)
  }
  map.on('pm:create', onCreate)
  group.on('layerremove', sync)

  // Esc membatalkan gambar yang belum selesai.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && useMapStore.getState().drawMode) useMapStore.getState().setDrawMode(null)
  }
  document.addEventListener('keydown', onKey)

  // Mode gambar mengikuti store.
  const unsubscribe = useMapStore.subscribe((state, prev) => {
    if (state.drawMode === prev.drawMode) return
    if (state.drawMode === 'rectangle') map.pm.enableDraw('Rectangle')
    else if (state.drawMode === 'line') map.pm.enableDraw('Line')
    else if (state.drawMode === 'polygon') map.pm.enableDraw('Polygon')
    else map.pm.disableDraw()
  })

  return () => {
    unsubscribe()
    document.removeEventListener('keydown', onKey)
    map.off('pm:create', onCreate)
    map.pm.disableDraw()
    group.remove()
    drawn = null
  }
}

/** Semua gambar sebagai GeoJSON (EPSG:4326). Kosong bila belum ada gambar. */
export function drawnGeoJson(): FeatureCollection {
  return (drawn?.toGeoJSON() as FeatureCollection | undefined) ?? { type: 'FeatureCollection', features: [] }
}

export function clearDrawn(): void {
  drawn?.clearLayers()
  useMapStore.getState().setDrawnCount(0)
  useMapStore.getState().setHasilUkur(null)
}

/** Luas poligon di permukaan bumi (rumus sferis Chamberlain–Duquette), m². */
function luasSferis(pts: L.LatLng[]): number {
  const R = 6378137
  let total = 0
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % pts.length]
    total += ((b.lng - a.lng) * Math.PI) / 180 * (2 + Math.sin((a.lat * Math.PI) / 180) + Math.sin((b.lat * Math.PI) / 180))
  }
  return Math.abs((total * R * R) / 2)
}

/** Unduh gambar sebagai berkas GeoJSON. Mengembalikan jumlah fitur yang diekspor, 0 bila tidak ada. */
export function downloadDrawn(): number {
  const data = drawnGeoJson()
  if (data.features.length === 0) return 0
  const blob = new Blob([JSON.stringify(data)], { type: 'application/geo+json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = exportFileName()
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return data.features.length
}
