import type { Bbox, FeatureType } from './types'

/**
 * Peta dasar bersama untuk /peta, /simulasi, dan pemilih lokasi laporan.
 * Modul ini murni (tanpa Leaflet) supaya konfigurasinya bisa diuji unit;
 * pembuatan lapisannya ada di PetaDasar.tsx.
 */

export type PilihanPetaDasar = 'peta' | 'satelit-esri' | 'satelit-sentinel'

export const OPSI_PETA_DASAR: { id: PilihanPetaDasar; label: string; keterangan: string }[] = [
  { id: 'peta', label: 'Peta', keterangan: 'Peta jalan PMTiles Cianjur dari server sendiri' },
  { id: 'satelit-esri', label: 'Satelit Esri', keterangan: 'Citra satelit Esri World Imagery, tajam sampai level rumah' },
  {
    id: 'satelit-sentinel',
    label: 'Satelit Sentinel-2',
    keterangan: 'Citra Sentinel-2 cloudless 2024 (EOX), resolusi 10 meter',
  },
]

/** Kunci localStorage pilihan peta dasar; berlaku sama di /peta dan /simulasi. */
export const KUNCI_PETA_DASAR = 'arsgis:peta-dasar'

/** Tampilan awal bersama /peta dan /simulasi. */
export const PUSAT_AWAL_PETA: [number, number] = [-6.82, 107.14]
export const ZOOM_AWAL_PETA = 13
export const ZOOM_MAKS_PETA = 18

/** Basemap PMTiles self-hosted (diekstrak dari OSM, disajikan backend di /basemap). */
export const BASEMAP_PMTILES_URL = '/basemap/basemap-cianjur.pmtiles'
export const ATRIBUSI_PMTILES =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, <a href="https://protomaps.com">Protomaps</a>'
/** PMTiles diekstrak sampai zoom 15; di atas itu tile zoom 15 diskalakan. */
export const ZOOM_DATA_MAKS_PMTILES = 15

export const ATRIBUSI_ESRI =
  'Tiles &copy; Esri — Source: Esri, Maxar, Earthstar Geographics, and the GIS User Community'
export const SATELIT_ESRI_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'
/** Label nama jalan/tempat di atas citra satelit, supaya orientasi tidak hilang. */
export const LABEL_ESRI_URL =
  'https://services.arcgisonline.com/arcgis/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'

export const ATRIBUSI_SENTINEL =
  'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2024)'
export const SATELIT_SENTINEL_URL =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg'

export type DeskripsiLapisanDasar = {
  jenis: 'pmtiles' | 'xyz'
  url: string
  atribusi: string
  /** Zoom tile asli terdalam; di atasnya tile diskalakan. */
  zoomAsliMaks?: number
  /** Lapisan label referensi di atas citra (bukan citra itu sendiri). */
  label?: boolean
}

/**
 * Lapisan yang menyusun satu pilihan peta dasar, dari bawah ke atas.
 * Kedua satelit memakai label referensi Esri yang sama; atribusi citra dan
 * label sama-sama tampil di kontrol atribusi peta.
 */
export function lapisanPetaDasar(pilihan: PilihanPetaDasar): DeskripsiLapisanDasar[] {
  if (pilihan === 'satelit-esri') {
    return [
      { jenis: 'xyz', url: SATELIT_ESRI_URL, atribusi: ATRIBUSI_ESRI, zoomAsliMaks: 19 },
      { jenis: 'xyz', url: LABEL_ESRI_URL, atribusi: ATRIBUSI_ESRI, zoomAsliMaks: 19, label: true },
    ]
  }
  if (pilihan === 'satelit-sentinel') {
    return [
      // Resolusi 10 m: tile asli sampai zoom 14, di atasnya diskalakan.
      { jenis: 'xyz', url: SATELIT_SENTINEL_URL, atribusi: ATRIBUSI_SENTINEL, zoomAsliMaks: 14 },
      { jenis: 'xyz', url: LABEL_ESRI_URL, atribusi: ATRIBUSI_ESRI, zoomAsliMaks: 19, label: true },
    ]
  }
  return [{ jenis: 'pmtiles', url: BASEMAP_PMTILES_URL, atribusi: ATRIBUSI_PMTILES, zoomAsliMaks: ZOOM_DATA_MAKS_PMTILES }]
}

type Penyimpanan = Pick<Storage, 'getItem' | 'setItem'>

function penyimpananBawaan(): Penyimpanan | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Pilihan tersimpan; nilai tidak dikenal/kosong/rusak jatuh ke 'peta'. */
export function bacaPilihanPetaDasar(penyimpanan: Penyimpanan | null = penyimpananBawaan()): PilihanPetaDasar {
  try {
    const nilai = penyimpanan?.getItem(KUNCI_PETA_DASAR)
    return OPSI_PETA_DASAR.some((o) => o.id === nilai) ? (nilai as PilihanPetaDasar) : 'peta'
  } catch {
    return 'peta'
  }
}

export function simpanPilihanPetaDasar(
  pilihan: PilihanPetaDasar,
  penyimpanan: Penyimpanan | null = penyimpananBawaan(),
): void {
  try {
    penyimpanan?.setItem(KUNCI_PETA_DASAR, pilihan)
  } catch {
    // Penyimpanan penuh/diblokir: pilihan tetap berlaku selama halaman terbuka.
  }
}

/** Keadaan toggle lapisan referensi di halaman simulasi. */
export type LapisanReferensi = { batasDesa: boolean; asetExisting: boolean }

export const KUNCI_LAPISAN_REFERENSI = 'arsgis:simulasi-lapisan-referensi'
export const LAPISAN_REFERENSI_DEFAULT: LapisanReferensi = { batasDesa: true, asetExisting: true }

export function bacaLapisanReferensi(penyimpanan: Penyimpanan | null = penyimpananBawaan()): LapisanReferensi {
  try {
    const mentah = penyimpanan?.getItem(KUNCI_LAPISAN_REFERENSI)
    if (!mentah) return LAPISAN_REFERENSI_DEFAULT
    const nilai = JSON.parse(mentah) as Partial<LapisanReferensi>
    return {
      batasDesa: typeof nilai.batasDesa === 'boolean' ? nilai.batasDesa : true,
      asetExisting: typeof nilai.asetExisting === 'boolean' ? nilai.asetExisting : true,
    }
  } catch {
    return LAPISAN_REFERENSI_DEFAULT
  }
}

export function simpanLapisanReferensi(
  lapisan: LapisanReferensi,
  penyimpanan: Penyimpanan | null = penyimpananBawaan(),
): void {
  try {
    penyimpanan?.setItem(KUNCI_LAPISAN_REFERENSI, JSON.stringify(lapisan))
  } catch {
    // Sama seperti pilihan peta dasar: gagal menyimpan tidak menghalangi pemakaian.
  }
}

/** Semua jenis fitur aset; sama dengan yang diminta /peta. */
export const SEMUA_JENIS_FITUR: FeatureType[] = [
  'pipa',
  'valve',
  'reservoir',
  'sr',
  'bronkaptering',
  'bak_penahan_tekanan',
  'menara_air',
  'hidran_umum',
  'intake',
  'pompa',
  'meter_induk',
  'tapping',
  'mata_air',
]

/**
 * Jenis fitur yang boleh diminta sebagai lapisan referensi. Sambungan rumah
 * (sr) adalah data pelanggan: hanya diminta untuk peran pembaca data
 * pelanggan, sama seperti di /peta.
 */
export function jenisFiturReferensi(bolehDataPelanggan: boolean): FeatureType[] {
  return SEMUA_JENIS_FITUR.filter((t) => bolehDataPelanggan || t !== 'sr')
}

/** Sama dengan `Bbox::MAX_SPAN_DEG` di backend (pipa-core). */
export const MAX_BBOX_DEG = 2

/** Backend menolak bbox yang lebih lebar dari MAX_BBOX_DEG (400). */
export function bboxTerlaluLebar(bbox: Bbox | null): boolean {
  return bbox !== null && (bbox.east - bbox.west > MAX_BBOX_DEG || bbox.north - bbox.south > MAX_BBOX_DEG)
}
