// Klien API model SIMAMAD dan kinerja periodik (/api/v1/kpspam/simamad*).
// Seluruhnya agregat per sistem; uang integer rupiah. Turunan keuangan
// triwulan dihitung backend dari keuangan transaksional existing dan
// hanya dibaca, tidak pernah ditulis dari sini.

export type UnitSimamad = {
  network_id: number
  nama_unit: string
  unit_spam_id: number | null
  desa_id: number | null
  desa_nama: string | null
  kecamatan: string | null
  kode_bps: string | null
  is_simspam: boolean | null
}

export type SistemSimamad = {
  network_id: number
  kode_simspam: string | null
  kode_kemendagri_desa: string | null
  bentuk_pengelola: string | null
  dasar_pembentukan: string | null
  tahun_pembentukan: number | null
  status_keaktifan: string | null
  catatan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type KinerjaTriwulan = {
  id: number
  network_id: number
  tahun: number
  triwulan: number
  sr_terpasang: number | null
  sr_mengalir: number | null
  hu_terpasang: number | null
  hu_mengalir: number | null
  ku_terpasang: number | null
  ku_mengalir: number | null
  kk_sr: number | null
  jiwa_sr: number | null
  kk_non_sr: number | null
  jiwa_non_sr: number | null
  kontinuitas_jam_per_hari: number | null
  iuran_terkumpul_rp: number | null
  biaya_om_rp: number | null
  jumlah_pembayar: number | null
  catatan: string | null
  status_keberfungsian: string
  persen_keberfungsian: number | null
  dasar_keberfungsian: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type KualitasAir = {
  id: number
  network_id: number
  tanggal_pemeriksaan: string
  hasil: string
  parameter_tidak_memenuhi: string | null
  catatan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type SumberAir = {
  id: number
  network_id: number
  nama_sumber: string
  jenis_sumber: string | null
  debit_hujan_lps: number | null
  debit_kemarau_lps: number | null
  metode_pengukuran: string | null
  tanggal_pengukuran: string | null
  status_izin: string | null
  ada_konflik: boolean
  keterangan_konflik: string | null
  catatan: string | null
  diperbarui_oleh: string
  diperbarui_pada: string
}

export type TurunanKeuangan = {
  tahun: number
  triwulan: number
  iuran_rp: number
  biaya_om_rp: number
  jumlah_pembayaran: number
  jumlah_pembayar: number
  jumlah_transaksi_kas: number
}

export type RiwayatSimamad = {
  id: number
  bagian: string
  objek_id: number | null
  sebelum: unknown
  sesudah: unknown
  diubah_oleh: string
  diubah_pada: string
}

export type SimamadUnit = {
  unit: UnitSimamad
  sistem: SistemSimamad | null
  kinerja: KinerjaTriwulan[]
  kualitas_air: KualitasAir[]
  sumber_air: SumberAir[]
  turunan_keuangan: TurunanKeuangan[]
  riwayat: RiwayatSimamad[]
}

export type IsianSistem = {
  kode_simspam: string | null
  kode_kemendagri_desa: string | null
  bentuk_pengelola: string | null
  dasar_pembentukan: string | null
  tahun_pembentukan: number | null
  status_keaktifan: string | null
  catatan: string | null
}

export type IsianKinerja = {
  tahun: number
  triwulan: number
  sr_terpasang: number | null
  sr_mengalir: number | null
  hu_terpasang: number | null
  hu_mengalir: number | null
  ku_terpasang: number | null
  ku_mengalir: number | null
  kk_sr: number | null
  jiwa_sr: number | null
  kk_non_sr: number | null
  jiwa_non_sr: number | null
  kontinuitas_jam_per_hari: number | null
  iuran_terkumpul_rp: number | null
  biaya_om_rp: number | null
  jumlah_pembayar: number | null
  catatan: string | null
}

export type IsianKualitasAir = {
  tanggal_pemeriksaan: string
  hasil: string
  parameter_tidak_memenuhi: string | null
  catatan: string | null
}

export type IsianSumberAir = {
  nama_sumber: string
  jenis_sumber: string | null
  debit_hujan_lps: number | null
  debit_kemarau_lps: number | null
  metode_pengukuran: string | null
  tanggal_pengukuran: string | null
  status_izin: string | null
  ada_konflik: boolean
  keterangan_konflik: string | null
  catatan: string | null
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

const dasar = '/api/v1/kpspam/simamad'

export const fetchSimamad = (networkId: number) =>
  ambil<SimamadUnit>(`${dasar}?network_id=${networkId}`, 'Data SIMAMAD gagal dimuat')

export const simpanSistem = (networkId: number, isian: IsianSistem) =>
  kirim<SistemSimamad>(
    `${dasar}/sistem`,
    'PUT',
    { network_id: networkId, ...isian },
    'Identitas sistem gagal disimpan',
  )

export const simpanKinerja = (networkId: number, isian: IsianKinerja) =>
  kirim<KinerjaTriwulan>(
    `${dasar}/kinerja`,
    'PUT',
    { network_id: networkId, ...isian },
    'Kinerja triwulan gagal disimpan',
  )

export const tambahKualitasAir = (networkId: number, isian: IsianKualitasAir) =>
  kirim<KualitasAir>(
    `${dasar}/kualitas-air`,
    'POST',
    { network_id: networkId, ...isian },
    'Pemeriksaan kualitas air gagal disimpan',
  )

export const ubahKualitasAir = (id: number, isian: IsianKualitasAir) =>
  kirim<KualitasAir>(
    `${dasar}/kualitas-air/${id}`,
    'PUT',
    isian,
    'Pemeriksaan kualitas air gagal disimpan',
  )

export const hapusKualitasAir = (id: number, alasan: string) =>
  kirim<{ id: number; dihapus: boolean }>(
    `${dasar}/kualitas-air/${id}/hapus`,
    'POST',
    { alasan },
    'Pemeriksaan kualitas air gagal dihapus',
  )

export const tambahSumberAir = (networkId: number, isian: IsianSumberAir) =>
  kirim<SumberAir>(
    `${dasar}/sumber-air`,
    'POST',
    { network_id: networkId, ...isian },
    'Sumber air gagal disimpan',
  )

export const ubahSumberAir = (id: number, isian: IsianSumberAir) =>
  kirim<SumberAir>(`${dasar}/sumber-air/${id}`, 'PUT', isian, 'Sumber air gagal disimpan')

export const hapusSumberAir = (id: number, alasan: string) =>
  kirim<{ id: number; dihapus: boolean }>(
    `${dasar}/sumber-air/${id}/hapus`,
    'POST',
    { alasan },
    'Sumber air gagal dihapus',
  )
