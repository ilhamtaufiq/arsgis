// Klien API keluaran (/api/v1/publik*, /api/v1/keluaran*; penyesuaian
// KAK tahap 6). Dasbor publik dan profil publik tanpa login hanya
// agregat terverifikasi; profil internal mengikuti BacaSimamad,
// album mengikuti ekspor geospasial, impor Perumdam hanya admin.
// Titik SR dan data pelanggan perorangan tidak ada di tipe ini.

import type { FeatureCollection } from 'geojson'

export type RekapPublik = {
  jumlah_sistem: number
  sr_terpasang: number
  sr_mengalir: number
  sistem_tanpa_data_sr: number
  jiwa_terlayani: number
  sistem_tanpa_data_jiwa: number
  berfungsi_baik: number
  berfungsi_sebagian: number
  tidak_berfungsi: number
  keberfungsian_belum_dinilai: number
}

export type SistemAgregat = {
  network_id: number
  nama_sistem: string
  kode_simspam: string | null
  kode_kemendagri_desa: string | null
  desa: string | null
  kecamatan: string | null
  status_verifikasi: string
  sr_terpasang: number | null
  sr_mengalir: number | null
  jiwa_terlayani: number | null
  status_keberfungsian: string
}

export type AgregatPublik = {
  kabupaten: RekapPublik
  per_kecamatan: { kecamatan: string; rekap: RekapPublik }[]
  per_desa: {
    kecamatan: string
    desa: string
    kode_kemendagri_desa: string | null
    rekap: RekapPublik
  }[]
  per_sistem: SistemAgregat[]
  jumlah_sistem_belum_terverifikasi: number
}

export type RingkasanPerumdam = {
  jumlah_wilayah: number
  total_luas_km2: number
  sumber_terakhir: string | null
  tanggal_data_terakhir: string | null
}

export type SistemProfil = {
  network_id: number
  nama_sistem: string
  kode_simspam: string | null
  desa: string | null
  kecamatan: string | null
  bentuk_pengelola: string | null
  status_keaktifan: string | null
  status_verifikasi: string
  kinerja_tahun: number | null
  kinerja_triwulan: number | null
  sr_terpasang: number | null
  sr_mengalir: number | null
  hu_terpasang: number | null
  hu_mengalir: number | null
  jiwa_terlayani: number | null
  kontinuitas_jam_per_hari: number | null
  status_keberfungsian: string
  persen_keberfungsian: number | null
  kualitas_hasil: string | null
  debit_kemarau_total_lps: number | null
  neraca_status: string | null
  neraca_sisa_lps: number | null
  neraca_potensi_tambah_sr: number | null
  neraca_alasan: string[]
}

export type ProfilWilayah = {
  jenis: string
  judul: string
  kecamatan: string | null
  desa: string | null
  publik: boolean
  sistem: SistemProfil[]
  jumlah_sistem: number
  sr_terpasang: number
  sr_mengalir: number
  jiwa_terlayani: number
  sistem_tanpa_data_sr: number
  sistem_tanpa_data_jiwa: number
  tanggal_data: string
  atribusi: string
}

export type AlbumPeta = {
  cakupan: string
  judul: string
  kecamatan: string | null
  desa: string | null
  fitur: FeatureCollection
  perumdam: FeatureCollection
  jumlah_fitur: number
  jumlah_pipa: number
  jumlah_hidran_umum: number
  jumlah_aset_lain: number
  panjang_pipa_m: number
  sr_terpasang: number
  sr_mengalir: number
  jumlah_sistem_terverifikasi: number
  terpotong: boolean
  tanggal_data: string
  atribusi: string
  keterbatasan: string
}

export type CakupanPerumdam = {
  id: number
  nama_wilayah: string
  sumber: string
  tanggal_data: string
  catatan: string | null
  luas_km2: number
  batch_id: string
  diunggah_oleh: string
  diunggah_pada: string
}

export type RiwayatPerumdam = {
  id: number
  batch_id: string
  sumber: string
  tanggal_data: string
  catatan: string | null
  jumlah_fitur: number
  jumlah_titik: number
  total_luas_km2: number
  diunggah_oleh: string
  diunggah_pada: string
}

export type PratinjauPerumdam = {
  jumlah_fitur: number
  jumlah_titik: number
  total_luas_km2: number
  nama_wilayah: string[]
  peringatan: string[]
}

export type IsianImporPerumdam = {
  sumber: string
  tanggal_data: string
  catatan: string | null
  geojson: unknown
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

/** Agregat publik tahap 5: hanya terverifikasi, tanpa data pribadi. */
export async function fetchAgregatPublik(): Promise<AgregatPublik> {
  const res = await fetch('/api/v1/publik/agregat')
  const body = await bacaJson<{ data: AgregatPublik }>(res, 'Agregat publik gagal dimuat')
  return body.data
}

export async function fetchPerumdamPublik(): Promise<{
  ringkasan: RingkasanPerumdam
  geojson: FeatureCollection
}> {
  const res = await fetch('/api/v1/publik/perumdam')
  const body = await bacaJson<{
    data: { ringkasan: RingkasanPerumdam; geojson: FeatureCollection }
  }>(res, 'Cakupan Perumdam gagal dimuat')
  return body.data
}

export type PilihanProfil = {
  jenis: 'desa' | 'sistem'
  networkId?: number
  desa?: string
  kecamatan?: string
}

function paramsProfil(pilihan: PilihanProfil): URLSearchParams {
  const params = new URLSearchParams({ jenis: pilihan.jenis })
  if (pilihan.networkId !== undefined) params.set('network_id', String(pilihan.networkId))
  if (pilihan.desa) params.set('desa', pilihan.desa)
  if (pilihan.kecamatan) params.set('kecamatan', pilihan.kecamatan)
  return params
}

export async function fetchProfilPublik(pilihan: PilihanProfil): Promise<ProfilWilayah> {
  const res = await fetch(`/api/v1/publik/profil?${paramsProfil(pilihan).toString()}`)
  const body = await bacaJson<{ data: ProfilWilayah }>(res, 'Profil publik gagal dimuat')
  return body.data
}

export async function fetchProfilInternal(pilihan: PilihanProfil): Promise<ProfilWilayah> {
  const res = await fetch(`/api/v1/keluaran/profil?${paramsProfil(pilihan).toString()}`)
  const body = await bacaJson<{ data: ProfilWilayah }>(res, 'Profil gagal dimuat')
  return body.data
}

export async function fetchAlbum(pilihan: {
  cakupan: 'desa' | 'kecamatan'
  desa?: string
  kecamatan?: string
}): Promise<AlbumPeta> {
  const params = new URLSearchParams({ cakupan: pilihan.cakupan })
  if (pilihan.desa) params.set('desa', pilihan.desa)
  if (pilihan.kecamatan) params.set('kecamatan', pilihan.kecamatan)
  const res = await fetch(`/api/v1/keluaran/album?${params.toString()}`)
  const body = await bacaJson<{ data: AlbumPeta }>(res, 'Album peta gagal dimuat')
  return body.data
}

export async function fetchPerumdamInternal(): Promise<{
  daftar: CakupanPerumdam[]
  ringkasan: RingkasanPerumdam
  riwayat: RiwayatPerumdam[]
}> {
  const res = await fetch('/api/v1/keluaran/perumdam')
  const body = await bacaJson<{
    data: {
      daftar: CakupanPerumdam[]
      ringkasan: RingkasanPerumdam
      riwayat: RiwayatPerumdam[]
    }
  }>(res, 'Cakupan Perumdam gagal dimuat')
  return body.data
}

export async function pratinjauImporPerumdam(
  isian: IsianImporPerumdam,
): Promise<PratinjauPerumdam> {
  const res = await fetch('/api/v1/keluaran/perumdam/pratinjau', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(isian),
  })
  const body = await bacaJson<{ data: PratinjauPerumdam }>(res, 'Pratinjau impor gagal')
  return body.data
}

export async function imporPerumdam(
  isian: IsianImporPerumdam,
): Promise<{ pratinjau: PratinjauPerumdam; tersimpan: CakupanPerumdam[] }> {
  const res = await fetch('/api/v1/keluaran/perumdam', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(isian),
  })
  const body = await bacaJson<{
    data: { pratinjau: PratinjauPerumdam; tersimpan: CakupanPerumdam[] }
  }>(res, 'Impor cakupan Perumdam gagal')
  return body.data
}

export async function hapusPerumdam(id: number, alasan: string): Promise<void> {
  const res = await fetch(`/api/v1/keluaran/perumdam/${id}/hapus`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ alasan }),
  })
  await bacaJson(res, 'Hapus cakupan Perumdam gagal')
}

/**
 * Pemeriksaan izin unduh peta ke backend sebelum menggambar PDF/PNG.
 * Peran tanpa izin ditolak backend (403); titik SR hanya diizinkan
 * bila diminta eksplisit dan peran boleh membaca data pelanggan.
 */
export async function cekIzinUnduhPeta(
  sertakanSr: boolean,
): Promise<{ diizinkan: boolean; sertakan_sr: boolean }> {
  const params = new URLSearchParams()
  if (sertakanSr) params.set('sertakan_sr', '1')
  const res = await fetch(`/api/v1/keluaran/unduh-peta/izin?${params.toString()}`)
  const body = await bacaJson<{ data: { diizinkan: boolean; sertakan_sr: boolean } }>(
    res,
    'Izin unduh peta ditolak',
  )
  return body.data
}
