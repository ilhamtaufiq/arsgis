// Klien API pengaturan profil KPSPAM (/api/v1/kpspam/profil/*).
// Semua uang integer rupiah. Berkas dokumen diunggah sebagai body mentah
// (pola foto gangguan) dengan metadata di query; unduhan lewat endpoint
// terautentikasi ter-scope unit, bukan berkas statis publik.

import type { Tarif } from './keuanganApi'

export type Profil = {
  network_id: number
  jenis_pengelola: string | null
  nama_pengelola: string | null
  kondisi_kinerja: string | null
  alamat: string | null
  kabupaten: string | null
  desa_id: number | null
  desa_nama: string | null
  kecamatan: string | null
  nama_penanggung_jawab: string | null
  email: string | null
  no_handphone: string | null
  pemilik_aset: string | null
  tarif_laporan_rp_per_m3: number | null
  kebutuhan_biaya_op_tahunan_rp: number | null
  pendamping_penyusunan_rpam: string | null
  tahun_pengesahan_rpam: number | null
  tahun_audit_internal: number | null
  tahun_audit_eksternal: number | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type PrefillProfil = {
  network_id: number
  nama_unit: string
  nama_pengelola_pokmas: string | null
  desa_id: number | null
  desa_nama: string | null
  kecamatan: string | null
}

export type DesaPilihan = { id: number; nama: string; kecamatan: string }

export type DokumenKhusus = {
  id: number
  network_id: number
  jenis: string
  ada: boolean
  legalitas: string | null
  periode_awal: number | null
  periode_akhir: number | null
  tanggal_dokumen: string | null
  punya_berkas: boolean
  nama_asli: string | null
  mime: string | null
  ukuran_bytes: number | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type DokumenKelembagaan = {
  id: number
  network_id: number
  jenis_dokumen: string
  keterangan: string | null
  tanggal: string | null
  nama_asli: string | null
  mime: string
  ukuran_bytes: number
  dibuat_oleh: string
  dibuat_pada: string
}

export type AlokasiOp = {
  id: number
  network_id: number
  tahun_anggaran: number
  sumber_dana: string
  pagu_rp: number
  catatan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type PerbandinganOp = {
  tahun: number
  kebutuhan_rp: number | null
  total_pagu_rp: number
  realisasi_kas_keluar_rp: number
  selisih_kebutuhan_pagu_rp: number | null
  selisih_pagu_realisasi_rp: number
}

export type Sdm = {
  id: number
  network_id: number
  jabatan: string
  nama_lengkap: string | null
  atasan_id: number | null
  urutan: number
  tingkat: number
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type KelengkapanProfil = {
  persen: number
  terpenuhi: number
  total: number
  belum_lengkap: string[]
}

export type ProfilUnit = {
  prefill: PrefillProfil
  profil: Profil | null
  tarif_aktif: Tarif[]
  dokumen_khusus: DokumenKhusus[]
  dokumen_kelembagaan: DokumenKelembagaan[]
  alokasi_op: AlokasiOp[]
  perbandingan_op: PerbandinganOp
  sdm: Sdm[]
  kelengkapan: KelengkapanProfil
  desa_pilihan: DesaPilihan[]
}

export type IsianProfil = {
  jenis_pengelola: string | null
  nama_pengelola: string | null
  kondisi_kinerja: string | null
  alamat: string | null
  kabupaten: string | null
  desa_id: number | null
  nama_penanggung_jawab: string | null
  email: string | null
  no_handphone: string | null
  pemilik_aset: string | null
  tarif_laporan_rp_per_m3: number | null
  kebutuhan_biaya_op_tahunan_rp: number | null
}

export type IsianRpam = {
  pendamping_penyusunan_rpam: string | null
  tahun_pengesahan_rpam: number | null
  tahun_audit_internal: number | null
  tahun_audit_eksternal: number | null
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

async function ambil<T>(url: string, gagal: string): Promise<T> {
  const body = await bacaJson<{ data: T }>(await fetch(url), gagal)
  return body.data
}

async function kirim<T>(
  url: string,
  method: 'POST' | 'PUT',
  payload: unknown,
  gagal: string,
): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const body = await bacaJson<{ data: T }>(res, gagal)
  return body.data
}

const dasar = '/api/v1/kpspam/profil'

export const fetchProfil = (networkId: number) =>
  ambil<ProfilUnit>(`${dasar}?network_id=${networkId}`, 'Profil KPSPAM gagal dimuat')

export const fetchKelengkapanProfil = (networkId: number) =>
  ambil<KelengkapanProfil>(
    `${dasar}/ringkas?network_id=${networkId}`,
    'Kelengkapan profil gagal dimuat',
  )

export const simpanProfil = (networkId: number, isian: IsianProfil) =>
  kirim<Profil>(dasar, 'PUT', { network_id: networkId, ...isian }, 'Profil gagal disimpan')

export const simpanRpam = (networkId: number, isian: IsianRpam) =>
  kirim<Profil>(`${dasar}/rpam`, 'PUT', { network_id: networkId, ...isian }, 'RPAM gagal disimpan')

export type IsianDokumenKhususApi = {
  ada: boolean
  legalitas: string | null
  periode_awal: number | null
  periode_akhir: number | null
  tanggal_dokumen: string | null
}

export const simpanDokumenKhusus = (
  networkId: number,
  jenis: string,
  isian: IsianDokumenKhususApi,
) =>
  kirim<DokumenKhusus>(
    `${dasar}/dokumen-khusus/${jenis}`,
    'PUT',
    { network_id: networkId, ...isian },
    'Dokumen khusus gagal disimpan',
  )

async function unggah<T>(url: string, berkas: File, gagal: string): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': berkas.type || 'application/octet-stream' },
    body: berkas,
  })
  const body = await bacaJson<{ data: T }>(res, gagal)
  return body.data
}

export function unggahDokumenKhusus(
  networkId: number,
  jenis: string,
  isian: IsianDokumenKhususApi,
  berkas: File,
) {
  const params = new URLSearchParams({ network_id: String(networkId), nama_file: berkas.name })
  if (isian.legalitas) params.set('legalitas', isian.legalitas)
  if (isian.periode_awal !== null) params.set('periode_awal', String(isian.periode_awal))
  if (isian.periode_akhir !== null) params.set('periode_akhir', String(isian.periode_akhir))
  if (isian.tanggal_dokumen) params.set('tanggal_dokumen', isian.tanggal_dokumen)
  return unggah<DokumenKhusus>(
    `${dasar}/dokumen-khusus/${jenis}?${params}`,
    berkas,
    'Berkas dokumen khusus gagal diunggah',
  )
}

export function unggahDokumenKelembagaan(
  networkId: number,
  isian: { jenis_dokumen: string; keterangan: string | null; tanggal: string | null },
  berkas: File,
) {
  const params = new URLSearchParams({
    network_id: String(networkId),
    nama_file: berkas.name,
    jenis_dokumen: isian.jenis_dokumen,
  })
  if (isian.keterangan) params.set('keterangan', isian.keterangan)
  if (isian.tanggal) params.set('tanggal', isian.tanggal)
  return unggah<DokumenKelembagaan>(
    `${dasar}/dokumen-kelembagaan?${params}`,
    berkas,
    'Dokumen kelembagaan gagal diunggah',
  )
}

export const hapusDokumenKelembagaan = (id: number, alasan: string) =>
  kirim<{ id: number; dihapus: boolean }>(
    `${dasar}/dokumen-kelembagaan/${id}/hapus`,
    'POST',
    { alasan },
    'Dokumen kelembagaan gagal dihapus',
  )

/** URL unduhan terautentikasi ter-scope unit. */
export const urlUnduhBerkas = (sumber: 'khusus' | 'kelembagaan', id: number) =>
  `${dasar}/berkas/${sumber}/${id}`

export type IsianAlokasiOp = {
  tahun_anggaran: number
  sumber_dana: string
  pagu_rp: number
  catatan: string | null
}

export const tambahAlokasiOp = (networkId: number, isian: IsianAlokasiOp) =>
  kirim<AlokasiOp>(`${dasar}/alokasi-op`, 'POST', { network_id: networkId, ...isian }, 'Alokasi biaya OP gagal disimpan')

export const ubahAlokasiOp = (id: number, isian: IsianAlokasiOp) =>
  kirim<AlokasiOp>(`${dasar}/alokasi-op/${id}`, 'PUT', isian, 'Alokasi biaya OP gagal diubah')

export const hapusAlokasiOp = (id: number, alasan: string) =>
  kirim<{ id: number; dihapus: boolean }>(
    `${dasar}/alokasi-op/${id}/hapus`,
    'POST',
    { alasan },
    'Alokasi biaya OP gagal dihapus',
  )

export type IsianSdm = {
  jabatan: string
  nama_lengkap: string | null
  atasan_id: number | null
  urutan: number
}

export const tambahSdm = (networkId: number, isian: IsianSdm) =>
  kirim<Sdm>(`${dasar}/sdm`, 'POST', { network_id: networkId, ...isian }, 'Jabatan gagal disimpan')

export const ubahSdm = (id: number, isian: IsianSdm) =>
  kirim<Sdm>(`${dasar}/sdm/${id}`, 'PUT', isian, 'Jabatan gagal diubah')

export const hapusSdm = (id: number, alasan: string) =>
  kirim<{ id: number; dihapus: boolean }>(
    `${dasar}/sdm/${id}/hapus`,
    'POST',
    { alasan },
    'Jabatan gagal dihapus',
  )
