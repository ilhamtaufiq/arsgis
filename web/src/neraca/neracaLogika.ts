// Logika tampilan neraca air dan dasbor target: label, format angka,
// dan validasi isian sisi klien. Perhitungan neraca sendiri ada di
// backend (pipa-core) supaya satu sumber kebenaran; berkas ini tidak
// menghitung ulang neraca.

import type { AsumsiNeraca, BarisRekonsiliasi } from './neracaApi'

export const LABEL_STATUS_NERACA: Record<string, string> = {
  cukup: 'Cukup',
  kekurangan_air: 'Kekurangan air',
  belum_cukup_data: 'Belum cukup data',
}

export const LABEL_KEBERFUNGSIAN: Record<string, string> = {
  berfungsi_baik: 'Berfungsi baik',
  berfungsi_sebagian: 'Berfungsi sebagian',
  tidak_berfungsi: 'Tidak berfungsi',
  belum_dinilai: 'Belum dinilai',
}

export const LABEL_WILAYAH_SASARAN: Record<string, string> = {
  sasaran: 'Desa sasaran KAK',
  bukan_sasaran: 'Bukan desa sasaran',
  belum_terpetakan: 'Belum terpetakan',
}

export const LABEL_CARA_PEMETAAN: Record<string, string> = {
  kode_kemendagri: 'kode Kemendagri',
  nama_kecamatan_desa: 'nama kecamatan-desa',
  belum_terpetakan: 'belum terpetakan',
}

export const LABEL_PENANDA: Record<string, string> = {
  kekurangan_air: 'Kekurangan air',
  tidak_berfungsi: 'Tidak berfungsi',
  berfungsi_sebagian: 'Berfungsi sebagian',
  belum_cukup_data: 'Belum cukup data',
  standar_di_bawah_spm: 'Standar di bawah SPM',
}

export const LABEL_SUMBER_TARGET: Record<string, string> = {
  jakstrada: 'Jakstrada SPAM',
  spm_rpjmd: 'SPM RPJMD',
  rispam: 'RISPAM',
  lainnya: 'Lainnya',
}

export const LABEL_CAKUPAN_TARGET: Record<string, string> = {
  sasaran: '179 desa sasaran',
  kabupaten: 'Seluruh kabupaten',
  kecamatan: 'Kecamatan',
  desa: 'Desa',
}

export const LABEL_STATUS_VERIFIKASI: Record<string, string> = {
  draf: 'Draf',
  diajukan: 'Diajukan',
  perlu_perbaikan: 'Perlu perbaikan',
  terverifikasi: 'Terverifikasi',
}

const nf0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })
const nf2 = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 0, maximumFractionDigits: 2 })

/** Angka bulat locale Indonesia; kosong menjadi penanda belum ada data. */
export function formatBilangan(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '–' : nf0.format(n)
}

/** Angka desimal maksimal dua angka di belakang koma. */
export function formatDesimal(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '–' : nf2.format(n)
}

export function formatPersenSatuDesimal(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return `${new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(n)}%`
}

/**
 * Baca isian angka formulir (koma atau titik desimal). Kosong berarti
 * null (belum diisi), bukan nol; teks bukan angka menjadi NaN agar
 * pemanggil menolaknya.
 */
export function bacaAngka(teks: string): number | null {
  const mentah = teks.trim()
  if (mentah === '') return null
  // Koma adalah pemisah desimal Indonesia dan titik pemisah ribuan
  // ("1.500,5"); tanpa koma, titik dibaca sebagai desimal ("1.5").
  const bersih = mentah.includes(',')
    ? mentah.replace(/\./g, '').replace(',', '.')
    : mentah
  const nilai = Number(bersih)
  return Number.isNaN(nilai) ? Number.NaN : nilai
}

/** Nilai awal input angka dari angka tersimpan, tanpa pemisah ribuan. */
export function teksAngka(n: number | null | undefined): string {
  if (n === null || n === undefined) return ''
  return String(n).replace('.', ',')
}

/** Validasi asumsi sama dengan backend; pesan kosong berarti sah. */
export function validasiAsumsi(asumsi: AsumsiNeraca): string | null {
  if (
    !Number.isFinite(asumsi.standar_liter_per_orang_hari) ||
    asumsi.standar_liter_per_orang_hari < 1 ||
    asumsi.standar_liter_per_orang_hari > 1000
  ) {
    return 'Standar kebutuhan harus antara 1 dan 1000 liter/orang/hari.'
  }
  if (
    !Number.isFinite(asumsi.kehilangan_persen) ||
    asumsi.kehilangan_persen < 0 ||
    asumsi.kehilangan_persen > 90
  ) {
    return 'Kehilangan air perkiraan harus antara 0 dan 90 persen.'
  }
  if (!Number.isFinite(asumsi.jiwa_per_sr) || asumsi.jiwa_per_sr < 1 || asumsi.jiwa_per_sr > 20) {
    return 'Asumsi jiwa per SR harus antara 1 dan 20.'
  }
  return null
}

/** Judul satu baris rekonsiliasi: sumber, tahun, dan cakupan tertulis. */
export function judulRekonsiliasi(baris: BarisRekonsiliasi): string {
  const sumber = LABEL_SUMBER_TARGET[baris.sumber] ?? baris.sumber
  const cakupan =
    baris.cakupan_wilayah === 'kecamatan' && baris.target?.kecamatan
      ? `Kecamatan ${baris.target.kecamatan}`
      : baris.cakupan_wilayah === 'desa' && baris.target
        ? `Desa ${baris.target.desa_sasaran ?? baris.target.kode_kemendagri_desa ?? ''}`.trim()
        : (LABEL_CAKUPAN_TARGET[baris.cakupan_wilayah] ?? baris.cakupan_wilayah)
  return baris.tahun ? `${sumber} ${baris.tahun} — ${cakupan}` : `${sumber} — ${cakupan}`
}

/** Keterangan target satu baris; target kosong disebut belum diatur. */
export function keteranganTarget(baris: BarisRekonsiliasi): string {
  if (baris.hasil.target_belum_diatur || !baris.target) {
    return 'Target belum diatur'
  }
  const bagian: string[] = []
  if (baris.target.target_persen !== null) {
    bagian.push(`target ${formatDesimal(baris.target.target_persen)}%`)
  }
  if (baris.target.target_jiwa !== null) {
    bagian.push(`target ${formatBilangan(baris.target.target_jiwa)} jiwa`)
  }
  if (baris.target.target_sr !== null) {
    bagian.push(`target ${formatBilangan(baris.target.target_sr)} SR`)
  }
  return bagian.join(', ')
}
