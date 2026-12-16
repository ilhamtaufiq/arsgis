import { useCallback, useEffect, useState } from 'react'
import L from 'leaflet'
import { leafletLayer } from 'protomaps-leaflet'
import {
  KUNCI_PETA_DASAR,
  OPSI_PETA_DASAR,
  ZOOM_MAKS_PETA,
  bacaPilihanPetaDasar,
  lapisanPetaDasar,
  simpanPilihanPetaDasar,
  type PilihanPetaDasar,
} from './petaDasar'
import './peta-dasar.css'

/**
 * Buat grup lapisan peta dasar untuk satu pilihan. Pemanggil menambahkan grup
 * ini ke peta dan membuang grup lama saat pilihan berganti; lapisan data di
 * pane overlay/marker tetap di atasnya karena tile berada di pane tile.
 */
export function buatLapisanPetaDasar(pilihan: PilihanPetaDasar): L.LayerGroup {
  const grup = L.layerGroup()
  for (const lapisan of lapisanPetaDasar(pilihan)) {
    if (lapisan.jenis === 'pmtiles') {
      // maxDataZoom: PMTiles diekstrak sampai zoom 15, di atas itu tile
      // zoom 15 diskalakan supaya label tidak membesar tanpa batas.
      leafletLayer({
        url: lapisan.url,
        flavor: 'light',
        lang: 'id',
        attribution: lapisan.atribusi,
        maxDataZoom: lapisan.zoomAsliMaks,
      }).addTo(grup)
    } else {
      L.tileLayer(lapisan.url, {
        attribution: lapisan.atribusi,
        maxNativeZoom: lapisan.zoomAsliMaks,
        maxZoom: ZOOM_MAKS_PETA,
      }).addTo(grup)
    }
  }
  return grup
}

/**
 * Pilihan peta dasar yang diingat di localStorage dan berlaku sama di /peta
 * dan /simulasi. Perubahan di tab lain ikut terbaca lewat event storage.
 */
export function usePilihanPetaDasar(): [PilihanPetaDasar, (p: PilihanPetaDasar) => void] {
  const [pilihan, setPilihan] = useState<PilihanPetaDasar>(() => bacaPilihanPetaDasar())

  useEffect(() => {
    const dengar = (e: StorageEvent) => {
      if (e.key === KUNCI_PETA_DASAR) setPilihan(bacaPilihanPetaDasar())
    }
    window.addEventListener('storage', dengar)
    return () => window.removeEventListener('storage', dengar)
  }, [])

  const pilih = useCallback((p: PilihanPetaDasar) => {
    simpanPilihanPetaDasar(p)
    setPilihan(p)
  }, [])

  return [pilihan, pilih]
}

/** Pemilih peta dasar bersama: Peta | Satelit Esri | Satelit Sentinel-2. */
export function PemilihPetaDasar({
  pilihan,
  onPilih,
}: {
  pilihan: PilihanPetaDasar
  onPilih: (p: PilihanPetaDasar) => void
}) {
  return (
    <div className="peta-dasar-pemilih" role="group" aria-label="Peta dasar">
      {OPSI_PETA_DASAR.map((opsi) => (
        <button
          key={opsi.id}
          type="button"
          aria-pressed={pilihan === opsi.id}
          title={opsi.keterangan}
          onClick={() => onPilih(opsi.id)}
        >
          {opsi.label}
        </button>
      ))}
    </div>
  )
}
