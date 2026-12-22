// Klien API neraca air dan dasbor target internal (/api/v1/neraca*,
// penyesuaian KAK tahap 4). Seluruhnya agregat per sistem/desa/
// kecamatan; tidak ada data pelanggan perorangan. Agregat resmi hanya
// data terverifikasi tahap 2; mode internal menandai yang belum
// terverifikasi.

export type AsumsiNeraca = {
  standar_liter_per_orang_hari: number
  kehilangan_persen: number
  jiwa_per_sr: number
}

export type MetaAsumsi = {
  asumsi: AsumsiNeraca
  asumsi_tersimpan: boolean
  asumsi_diubah_sementara: boolean
  standar_di_bawah_spm: boolean
  rumus: string
}

export type Rekap = {
  jumlah_sistem: number
  jumlah_belum_terverifikasi: number
  sr_terpasang: number
  sr_mengalir: number
  sistem_tanpa_data_sr: number
  jiwa_terlayani: number
  sistem_tanpa_data_jiwa: number
  berfungsi_baik: number
  berfungsi_sebagian: number
  tidak_berfungsi: number
  keberfungsian_belum_dinilai: number
  neraca_cukup: number
  neraca_kekurangan_air: number
  neraca_belum_cukup_data: number
  potensi_tambah_sr: number
}

export type RekapWilayah = {
  sasaran: Rekap
  bukan_sasaran: Rekap
  belum_terpetakan: Rekap
  seluruh_kabupaten: Rekap
}

export type RekapKecamatan = {
  kecamatan: string
  sistem_sasaran: number
  sistem_belum_terpetakan: number
  rekap: Rekap
}

export type RekapDesa = {
  kecamatan: string
  desa: string
  wilayah_sasaran: string | null
  rekap: Rekap
}

export type TargetCapaian = {
  id: number
  sumber: string
  tahun: number
  cakupan_wilayah: string
  kecamatan: string | null
  kode_kemendagri_desa: string | null
  desa_sasaran: string | null
  target_persen: number | null
  target_jiwa: number | null
  target_sr: number | null
  keterangan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type HasilRekonsiliasi = {
  target_belum_diatur: boolean
  capaian_jiwa: number
  capaian_sr_mengalir: number
  persen_terhadap_target_jiwa: number | null
  persen_terhadap_target_sr: number | null
  selisih_jiwa: number | null
  selisih_sr: number | null
}

export type BarisRekonsiliasi = {
  target: TargetCapaian | null
  sumber: string
  tahun: number | null
  cakupan_wilayah: string
  hasil: HasilRekonsiliasi
}

export type DasborNeraca = {
  hanya_resmi: boolean
  scope_terbatas_unit: boolean
  wilayah_resmi: RekapWilayah
  wilayah_internal: RekapWilayah
  per_kecamatan: RekapKecamatan[]
  per_desa: RekapDesa[]
  rekonsiliasi: BarisRekonsiliasi[]
  sasaran_kak: {
    jumlah_desa: number
    cianjur_utara: number
    cianjur_tengah: number
    sumber: string
  }
  spm_sinkron: {
    jumlah_desa: number
    sr: number
    jiwa: number
    per_kecamatan: { kecamatan: string; jumlah_desa: number; sr: number; jiwa: number }[]
  }
}

export type HasilNeraca = {
  status: 'cukup' | 'kekurangan_air' | 'belum_cukup_data'
  alasan_belum_cukup: string[]
  debit_andal_lps: number | null
  ketersediaan_liter_per_hari: number | null
  jiwa_terlayani: number | null
  jiwa_estimasi: boolean
  kebutuhan_bersih_liter_per_hari: number | null
  kebutuhan_total_liter_per_hari: number | null
  sisa_liter_per_hari: number | null
  sisa_lps: number | null
  tingkat_pemanfaatan_persen: number | null
  potensi_tambah_sr: number | null
  jiwa_per_sr_dipakai: number | null
  jiwa_per_sr_dari_data: boolean
  penanda: string[]
  rekomendasi: string[]
}

export type SistemNeraca = {
  network_id: number
  nama_sistem: string
  desa_id: number | null
  desa: string | null
  kecamatan: string | null
  kode_kemendagri_desa: string | null
  wilayah_sasaran: string
  wilayah: string | null
  cara_pemetaan: string
  status_verifikasi: string
  masuk_agregat_resmi: boolean
  kinerja_tahun: number | null
  kinerja_triwulan: number | null
  sr_terpasang: number | null
  sr_mengalir: number | null
  jiwa_sr: number | null
  jiwa_non_sr: number | null
  jiwa_terlayani_tercatat: number | null
  status_keberfungsian: string
  jumlah_sumber: number
  sumber_berdebit_kemarau: number
  neraca: HasilNeraca
}

export type PengaturanNeraca = {
  asumsi: AsumsiNeraca
  tersimpan: boolean
  diperbarui_oleh: string | null
  diperbarui_pada: string | null
}

export type IsianTarget = {
  sumber: string | null
  tahun: number | null
  cakupan_wilayah: string | null
  kecamatan: string | null
  kode_kemendagri_desa: string | null
  target_persen: number | null
  target_jiwa: number | null
  target_sr: number | null
  keterangan: string | null
}

export type PilihanNeraca = {
  hanyaResmi: boolean
  /** Penggantian sementara asumsi; null berarti asumsi tersimpan/bawaan. */
  asumsiSementara: AsumsiNeraca | null
}

function queryNeraca(pilihan: PilihanNeraca): string {
  const params = new URLSearchParams()
  if (pilihan.hanyaResmi) params.set('resmi', '1')
  if (pilihan.asumsiSementara) {
    params.set('standar', String(pilihan.asumsiSementara.standar_liter_per_orang_hari))
    params.set('kehilangan', String(pilihan.asumsiSementara.kehilangan_persen))
    params.set('jiwa_per_sr', String(pilihan.asumsiSementara.jiwa_per_sr))
  }
  const teks = params.toString()
  return teks ? `?${teks}` : ''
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

export async function fetchDasborNeraca(
  pilihan: PilihanNeraca,
): Promise<{ data: DasborNeraca; meta: MetaAsumsi }> {
  const res = await fetch(`/api/v1/neraca/dasbor${queryNeraca(pilihan)}`)
  return bacaJson(res, 'Dasbor neraca gagal dimuat')
}

export async function fetchSistemNeraca(
  pilihan: PilihanNeraca,
): Promise<{ data: SistemNeraca[]; meta: { jumlah_belum_terverifikasi: number } }> {
  const res = await fetch(`/api/v1/neraca/sistem${queryNeraca(pilihan)}`)
  return bacaJson(res, 'Daftar sistem neraca gagal dimuat')
}

export function urlEksporNeraca(format: 'csv' | 'xlsx', pilihan: PilihanNeraca): string {
  const query = queryNeraca(pilihan)
  return `/api/v1/neraca/ekspor${query ? `${query}&` : '?'}format=${format}`
}

export async function fetchPengaturanNeraca(): Promise<PengaturanNeraca> {
  const res = await fetch('/api/v1/neraca/pengaturan')
  const body = await bacaJson<{ data: PengaturanNeraca }>(res, 'Pengaturan neraca gagal dimuat')
  return body.data
}

export async function simpanPengaturanNeraca(asumsi: AsumsiNeraca): Promise<PengaturanNeraca> {
  const res = await fetch('/api/v1/neraca/pengaturan', json('PUT', asumsi))
  const body = await bacaJson<{ data: PengaturanNeraca }>(res, 'Pengaturan neraca gagal disimpan')
  return body.data
}

export async function fetchTargetCapaian(): Promise<TargetCapaian[]> {
  const res = await fetch('/api/v1/neraca/target')
  const body = await bacaJson<{ data: TargetCapaian[] }>(res, 'Target capaian gagal dimuat')
  return body.data
}

export async function tambahTargetCapaian(isian: IsianTarget): Promise<TargetCapaian> {
  const res = await fetch('/api/v1/neraca/target', json('POST', isian))
  const body = await bacaJson<{ data: TargetCapaian }>(res, 'Target capaian gagal disimpan')
  return body.data
}

export async function ubahTargetCapaian(id: number, isian: IsianTarget): Promise<TargetCapaian> {
  const res = await fetch(`/api/v1/neraca/target/${id}`, json('PUT', isian))
  const body = await bacaJson<{ data: TargetCapaian }>(res, 'Target capaian gagal disimpan')
  return body.data
}

export async function hapusTargetCapaian(id: number, alasan: string): Promise<void> {
  const res = await fetch(`/api/v1/neraca/target/${id}/hapus`, json('POST', { alasan }))
  await bacaJson(res, 'Target capaian gagal dihapus')
}
