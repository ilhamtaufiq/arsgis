import { useCallback, useEffect, useRef, useState } from 'react'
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
import { fetchMetadataCitra, labelInfoCitra, type InfoCitraEsri } from './citraEsri'
import type { Bbox } from './types'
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

/** Pemilih peta dasar bersama: Peta | Satelit Esri. */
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

/**
 * Label info citra Esri di titik tengah peta, hanya saat basemap Satelit
 * Esri aktif. Metadata diambil dari identify World Imagery dengan
 * debounce; peta yang digeser sedikit tidak memicu permintaan baru.
 * Gagal/tidak ada metadata ditampilkan apa adanya, tanpa tanggal karangan.
 * Atribusi Esri di kontrol atribusi peta tidak diubah.
 */
export function InfoCitraEsri({ aktif, bbox }: { aktif: boolean; bbox: Bbox | null }) {
  const [info, setInfo] = useState<InfoCitraEsri | null | undefined>(undefined)
  const terakhirRef = useRef<{ lat: number; lng: number; lebar: number } | null>(null)

  useEffect(() => {
    if (!aktif || !bbox) return
    const lat = (bbox.south + bbox.north) / 2
    const lng = (bbox.west + bbox.east) / 2
    const lebar = Math.max(bbox.east - bbox.west, 1e-9)
    const terakhir = terakhirRef.current
    if (
      terakhir &&
      Math.abs(lat - terakhir.lat) < lebar * 0.1 &&
      Math.abs(lng - terakhir.lng) < lebar * 0.1 &&
      lebar / terakhir.lebar > 0.67 &&
      lebar / terakhir.lebar < 1.5
    ) {
      return
    }
    const kontrol = new AbortController()
    const jeda = setTimeout(() => {
      terakhirRef.current = { lat, lng, lebar }
      void fetchMetadataCitra(bbox, { signal: kontrol.signal })
        .then((hasil) => {
          if (!kontrol.signal.aborted) setInfo(hasil)
        })
        .catch(() => {
          // Pembatalan saja yang sampai sini; kegagalan lain sudah null.
        })
    }, 800)
    return () => {
      clearTimeout(jeda)
      kontrol.abort()
    }
  }, [aktif, bbox])

  if (!aktif) return null
  return (
    <div className="info-citra-esri" role="status">
      {info === undefined ? 'Citra Esri: memuat info tanggal…' : labelInfoCitra(info)}
    </div>
  )
}
