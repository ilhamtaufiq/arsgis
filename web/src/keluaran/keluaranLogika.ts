// Logika murni keluaran tahap 6: label, penyaringan fitur untuk
// album/unduhan peta, proyeksi koordinat peta vektor skematik, dan
// baris teks profil. Tanpa DOM/jsPDF supaya dapat diuji unit.
//
// Peta keluaran adalah peta vektor skematik dari geometri GeoJSON,
// tanpa basemap raster. Titik SR dibuang kecuali unduhan peta
// internal yang memilih menyertakannya secara eksplisit; properti
// pribadi selalu dibuang.

import type { Feature, FeatureCollection, Geometry, Position } from 'geojson'
import type { Role } from '../api'
import type { AgregatPublik, ProfilWilayah, RingkasanPerumdam } from './keluaranApi'

export const LABEL_KEBERFUNGSIAN: Record<string, string> = {
  berfungsi_baik: 'Berfungsi baik',
  berfungsi_sebagian: 'Berfungsi sebagian',
  tidak_berfungsi: 'Tidak berfungsi',
  belum_dinilai: 'Belum dinilai',
}

export const LABEL_VERIFIKASI: Record<string, string> = {
  draf: 'Draf (belum terverifikasi)',
  diajukan: 'Diajukan (belum terverifikasi)',
  perlu_perbaikan: 'Perlu perbaikan (belum terverifikasi)',
  terverifikasi: 'Terverifikasi',
}

export const LABEL_BENTUK_PENGELOLA: Record<string, string> = {
  kpspam: 'KPSPAM',
  bum_desa: 'BUM Desa',
  pokmas: 'Pokmas',
  unit_desa: 'Unit desa',
  lainnya: 'Lainnya',
}

export function formatBilangan(n: number | null | undefined): string {
  if (n === null || n === undefined) return 'belum diisi'
  return n.toLocaleString('id-ID')
}

export function formatDesimal(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined) return 'belum diisi'
  return n.toLocaleString('id-ID', {
    minimumFractionDigits: desimal,
    maximumFractionDigits: desimal,
  })
}

/** Dasbor publik kosong: belum ada sistem terverifikasi sama sekali. */
export function agregatPublikKosong(agregat: AgregatPublik): boolean {
  return agregat.kabupaten.jumlah_sistem === 0
}

export function ringkasanPerumdamKosong(ringkasan: RingkasanPerumdam): boolean {
  return ringkasan.jumlah_wilayah === 0
}

/** Properti yang tidak boleh masuk album/profil/unduhan tanpa SR. */
export const PROPERTI_PRIBADI = [
  'nama_pelanggan',
  'pelanggan',
  'nomor_hp',
  'no_hp',
  'telepon',
  'nik',
  'nama_pengurus',
  'pengurus',
] as const

export type HasilSaringFitur = {
  fitur: Feature[]
  srDibuang: number
}

/**
 * Saring fitur untuk album/unduhan: fitur `sr` dibuang kecuali
 * `sertakanSr` benar (hanya unduhan internal eksplisit), properti
 * pribadi selalu dibuang.
 */
export function saringFiturKeluaran(
  fitur: Feature[],
  sertakanSr = false,
): HasilSaringFitur {
  const bersih: Feature[] = []
  let srDibuang = 0
  for (const f of fitur) {
    const jenis = (f.properties as { feature_type?: string } | null)?.feature_type
    if (jenis === 'sr' && !sertakanSr) {
      srDibuang += 1
      continue
    }
    const properties = { ...(f.properties ?? {}) } as Record<string, unknown>
    for (const kunci of PROPERTI_PRIBADI) delete properties[kunci]
    bersih.push({ ...f, properties })
  }
  return { fitur: bersih, srDibuang }
}

/**
 * Peran yang boleh mengunduh peta (cermin backend EksporGeospasial):
 * editor, admin, kpspam. Viewer, kepala desa, bendahara, dan tanpa
 * login ditolak; backend tetap memeriksa ulang.
 */
export function bolehUnduhPeta(role: Role | null | undefined): boolean {
  return role === 'editor' || role === 'admin' || role === 'kpspam'
}

/** Titik SR hanya boleh ikut unduhan bila peran boleh membaca data pelanggan. */
export function bolehSertakanSr(role: Role | null | undefined): boolean {
  return bolehUnduhPeta(role)
}

// ---------------------------------------------------------------------------
// Proyeksi peta vektor skematik
// ---------------------------------------------------------------------------

export type KotakPeta = { x: number; y: number; lebar: number; tinggi: number }

function kumpulkanPosisi(geometri: Geometry | null, keluar: Position[]): void {
  if (!geometri) return
  switch (geometri.type) {
    case 'Point':
      keluar.push(geometri.coordinates)
      break
    case 'MultiPoint':
    case 'LineString':
      keluar.push(...geometri.coordinates)
      break
    case 'MultiLineString':
    case 'Polygon':
      for (const garis of geometri.coordinates) keluar.push(...garis)
      break
    case 'MultiPolygon':
      for (const poligon of geometri.coordinates)
        for (const cincin of poligon) keluar.push(...cincin)
      break
    case 'GeometryCollection':
      for (const g of geometri.geometries) kumpulkanPosisi(g, keluar)
      break
  }
}

export type ProyeksiPeta = {
  /** Petakan [lng, lat] ke koordinat kotak gambar. */
  petakan: (posisi: Position) => [number, number]
  /** Lebar wilayah dalam km (pendekatan) untuk batang skala. */
  lebarKm: number
  kosong: boolean
}

/**
 * Proyeksi ekuirektangular setempat: bujur diskalakan cos lintang
 * tengah supaya bentuk wilayah tidak gepeng. Seluruh fitur muat di
 * kotak dengan margin; wilayah kosong ditandai jujur.
 */
export function buatProyeksi(fitur: Feature[], kotak: KotakPeta): ProyeksiPeta {
  const posisi: Position[] = []
  for (const f of fitur) kumpulkanPosisi(f.geometry, posisi)
  const valid = posisi.filter(
    (p) => Number.isFinite(p[0]) && Number.isFinite(p[1]),
  )
  if (valid.length === 0) {
    return { petakan: () => [kotak.x, kotak.y], lebarKm: 0, kosong: true }
  }
  let minLng = Infinity
  let maksLng = -Infinity
  let minLat = Infinity
  let maksLat = -Infinity
  for (const [lng, lat] of valid) {
    minLng = Math.min(minLng, lng)
    maksLng = Math.max(maksLng, lng)
    minLat = Math.min(minLat, lat)
    maksLat = Math.max(maksLat, lat)
  }
  const latTengah = (minLat + maksLat) / 2
  const skalaLng = Math.cos((latTengah * Math.PI) / 180)
  const lebarDerajat = Math.max((maksLng - minLng) * skalaLng, 0.0001)
  const tinggiDerajat = Math.max(maksLat - minLat, 0.0001)
  const skala = Math.min(kotak.lebar / lebarDerajat, kotak.tinggi / tinggiDerajat)
  const geserX = kotak.x + (kotak.lebar - lebarDerajat * skala) / 2
  const geserY = kotak.y + (kotak.tinggi - tinggiDerajat * skala) / 2
  return {
    petakan: ([lng, lat]) => [
      geserX + (lng - minLng) * skalaLng * skala,
      geserY + (maksLat - lat) * skala,
    ],
    lebarKm: lebarDerajat * 111.32,
    kosong: false,
  }
}

/** Pilihan batang skala yang rapi untuk lebar wilayah tertentu. */
export function batangSkalaKm(lebarKm: number): number {
  const pilihan = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50]
  let hasil = pilihan[0]
  for (const p of pilihan) {
    if (p <= lebarKm / 4) hasil = p
  }
  return hasil
}

// ---------------------------------------------------------------------------
// Baris teks profil (dipakai PDF dan pratinjau)
// ---------------------------------------------------------------------------

export function barisRingkasanProfil(profil: ProfilWilayah): [string, string][] {
  return [
    ['Jumlah sistem', formatBilangan(profil.jumlah_sistem)],
    [
      'SR mengalir / terpasang',
      `${formatBilangan(profil.sr_mengalir)} / ${formatBilangan(profil.sr_terpasang)}`,
    ],
    ['Jiwa terlayani tercatat', formatBilangan(profil.jiwa_terlayani)],
    [
      'Sistem tanpa data SR / jiwa',
      `${formatBilangan(profil.sistem_tanpa_data_sr)} / ${formatBilangan(profil.sistem_tanpa_data_jiwa)}`,
    ],
    [
      'Status data',
      profil.publik
        ? 'Hanya data terverifikasi'
        : 'Data internal; status verifikasi tertulis per sistem',
    ],
  ]
}

export function teksKosongProfil(profil: ProfilWilayah): string | null {
  if (profil.jumlah_sistem > 0) return null
  return profil.publik
    ? 'Belum ada data terverifikasi untuk wilayah ini. Profil ini tidak memuat angka contoh.'
    : 'Belum ada sistem tercatat untuk wilayah ini dalam cakupan akun Anda.'
}

export function namaBerkasProfil(profil: ProfilWilayah): string {
  const dasar = profil.judul
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${dasar || 'profil'}${profil.publik ? '-publik' : ''}.pdf`
}

export function namaBerkasAlbum(judul: string): string {
  const dasar = judul
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return `${dasar || 'album-peta'}-a3.pdf`
}

/** Gabungkan beberapa FeatureCollection menjadi daftar fitur. */
export function gabungFitur(...koleksi: (FeatureCollection | undefined)[]): Feature[] {
  return koleksi.flatMap((k) => k?.features ?? [])
}
