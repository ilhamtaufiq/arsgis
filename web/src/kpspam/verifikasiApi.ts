// Klien API verifikasi berjenjang (/api/v1/kpspam/verifikasi*).
// Status data per sistem/desa, validasi otomatis, berita acara, dan
// metadata akurasi titik aset/SR. Data pelanggan perorangan tidak ada
// di sini; metadata akurasi menempel pada titik SR tanpa nama pelanggan.

export type StatusVerifikasi = {
  network_id: number
  nama_unit: string
  desa_id: number | null
  desa_nama: string | null
  kecamatan: string | null
  status: string
  tahap: string
  putaran: number
  masuk_agregat_resmi: boolean
  diajukan_oleh: string | null
  diajukan_pada: string | null
  diperiksa_oleh: string | null
  diperiksa_pada: string | null
  ditetapkan_oleh: string | null
  ditetapkan_pada: string | null
  diperbarui_oleh: string | null
  diperbarui_pada: string | null
}

export type TemuanValidasi = {
  tingkat: 'galat' | 'peringatan'
  kode: string
  pesan: string
}

export type RingkasanValidasi = {
  total_titik: number
  di_luar_batas_desa: number
  batas_desa_tersedia: boolean
  akurasi_melebihi_aset_utama: number
  akurasi_melebihi_sr_hu: number
  akurasi_belum_diisi: number
  kk_desa: number | null
  jumlah_galat: number
  jumlah_peringatan: number
}

export type TitikPerhatian = {
  feature_id: number
  kode_aset: string
  nama: string | null
  feature_type: string
  akurasi_m: number | null
  batas_akurasi_m: number | null
  melebihi_batas: boolean
  di_luar_batas_desa: boolean
}

export type BeritaAcara = {
  id: number
  network_id: number
  nama_unit: string
  desa_nama: string | null
  kecamatan: string | null
  nomor: string | null
  tanggal: string
  tempat: string | null
  nama_kepala_desa: string
  nama_ketua_pengelola: string
  status: string
  catatan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type RiwayatVerifikasi = {
  id: number
  putaran: number
  aksi: string
  status_sebelum: string
  status_sesudah: string
  tahap_sebelum: string
  tahap_sesudah: string
  catatan: string | null
  hasil_validasi: TemuanValidasi[]
  pelaku: string
  peran: string
  dibuat_pada: string
}

export type VerifikasiUnit = {
  status: StatusVerifikasi
  validasi: TemuanValidasi[]
  ringkasan: RingkasanValidasi
  titik_perhatian: TitikPerhatian[]
  berita_acara: BeritaAcara[]
  riwayat: RiwayatVerifikasi[]
}

export type AkurasiTitik = {
  feature_id: number
  network_id: number
  kode_aset: string
  nama: string | null
  feature_type: string
  akurasi_m: number | null
  metode: string | null
  alat_aplikasi: string | null
  waktu_ambil: string | null
  foto_bercap_waktu: boolean
  foto_ref: string | null
  catatan: string | null
  batas_akurasi_m: number | null
  melebihi_batas: boolean
  diperbarui_oleh: string | null
  diperbarui_pada: string | null
}

export type IsianBeritaAcara = {
  nomor: string | null
  tanggal: string | null
  tempat: string | null
  nama_kepala_desa: string | null
  nama_ketua_pengelola: string | null
  status: string | null
  catatan: string | null
}

export type IsianAkurasi = {
  akurasi_m: number | null
  metode: string | null
  alat_aplikasi: string | null
  waktu_ambil: string | null
  foto_bercap_waktu: boolean
  foto_ref: string | null
  catatan: string | null
}

async function bacaJson<T>(res: Response, gagal: string): Promise<T> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `${gagal} (${res.status})`)
  }
  return (await res.json()) as T
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

export async function fetchVerifikasi(networkId: number): Promise<VerifikasiUnit> {
  const res = await fetch(`/api/v1/kpspam/verifikasi?network_id=${networkId}`)
  const body = await bacaJson<{ data: VerifikasiUnit }>(res, 'Data verifikasi gagal dimuat')
  return body.data
}

/** Daftar status; `hanyaResmi` menyaring agregat resmi (terverifikasi). */
export async function fetchDaftarVerifikasi(
  hanyaResmi: boolean,
): Promise<StatusVerifikasi[]> {
  const res = await fetch(`/api/v1/kpspam/verifikasi/daftar${hanyaResmi ? '?resmi=1' : ''}`)
  const body = await bacaJson<{ data: StatusVerifikasi[] }>(
    res,
    'Daftar verifikasi gagal dimuat',
  )
  return body.data
}

export async function transisiVerifikasi(
  networkId: number,
  aksi: string,
  catatan: string | null,
): Promise<VerifikasiUnit> {
  const res = await fetch(
    '/api/v1/kpspam/verifikasi/transisi',
    json('POST', { network_id: networkId, aksi, catatan }),
  )
  const body = await bacaJson<{ data: VerifikasiUnit }>(res, 'Transisi verifikasi gagal')
  return body.data
}

export async function tambahBeritaAcara(
  networkId: number,
  isian: IsianBeritaAcara,
): Promise<BeritaAcara> {
  const res = await fetch(
    '/api/v1/kpspam/verifikasi/berita-acara',
    json('POST', { network_id: networkId, ...isian }),
  )
  const body = await bacaJson<{ data: BeritaAcara }>(res, 'Berita acara gagal disimpan')
  return body.data
}

export async function ubahBeritaAcara(
  id: number,
  isian: IsianBeritaAcara,
): Promise<BeritaAcara> {
  const res = await fetch(`/api/v1/kpspam/verifikasi/berita-acara/${id}`, json('PUT', isian))
  const body = await bacaJson<{ data: BeritaAcara }>(res, 'Berita acara gagal disimpan')
  return body.data
}

export async function hapusBeritaAcara(id: number, alasan: string): Promise<void> {
  const res = await fetch(
    `/api/v1/kpspam/verifikasi/berita-acara/${id}/hapus`,
    json('POST', { alasan }),
  )
  await bacaJson(res, 'Berita acara gagal dihapus')
}

export function urlEksporBeritaAcara(id: number): string {
  return `/api/v1/kpspam/verifikasi/berita-acara/${id}/ekspor`
}

export async function fetchAkurasiTitik(featureId: number): Promise<AkurasiTitik> {
  const res = await fetch(`/api/v1/kpspam/verifikasi/akurasi/${featureId}`)
  const body = await bacaJson<{ data: AkurasiTitik }>(res, 'Metadata akurasi gagal dimuat')
  return body.data
}

export async function simpanAkurasiTitik(
  featureId: number,
  isian: IsianAkurasi,
): Promise<AkurasiTitik> {
  const res = await fetch(`/api/v1/kpspam/verifikasi/akurasi/${featureId}`, json('PUT', isian))
  const body = await bacaJson<{ data: AkurasiTitik }>(res, 'Metadata akurasi gagal disimpan')
  return body.data
}
