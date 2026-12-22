import type { KinerjaTriwulan, TurunanKeuangan } from './simamadApi'

// Logika murni tab SIMAMAD, dipisah supaya bisa dites tanpa React.
// Aturan yang menentukan tetap di backend (pipa-core::simamad); di sini
// hanya label, format, penggabungan turunan keuangan, dan pemeriksaan
// awal formulir.

export const LABEL_BENTUK_PENGELOLA: Record<string, string> = {
  kpspam: 'KPSPAM',
  bum_desa: 'BUM Desa',
  pokmas: 'Pokmas',
  unit_desa: 'Unit desa',
  lainnya: 'Lainnya',
}

export const LABEL_STATUS_KEAKTIFAN: Record<string, string> = {
  aktif: 'Aktif',
  tidak_aktif: 'Tidak aktif',
  belum_beroperasi: 'Belum beroperasi',
}

export const LABEL_KEBERFUNGSIAN: Record<string, string> = {
  tidak_berfungsi: 'Tidak berfungsi',
  berfungsi_sebagian: 'Berfungsi sebagian',
  berfungsi_baik: 'Berfungsi baik',
  belum_dinilai: 'Belum dinilai',
}

export const LABEL_HASIL_KUALITAS: Record<string, string> = {
  memenuhi: 'Memenuhi syarat',
  tidak_memenuhi: 'Tidak memenuhi syarat',
  belum_diuji: 'Belum diuji',
}

export const LABEL_JENIS_SUMBER: Record<string, string> = {
  mata_air: 'Mata air',
  sumur_bor: 'Sumur bor',
  air_permukaan: 'Air permukaan',
  lainnya: 'Lainnya',
}

export const LABEL_STATUS_IZIN: Record<string, string> = {
  berizin: 'Berizin',
  dalam_proses: 'Dalam proses perizinan',
  belum_berizin: 'Belum berizin',
  tidak_diketahui: 'Tidak diketahui',
}

export const LABEL_BAGIAN_RIWAYAT: Record<string, string> = {
  sistem: 'Identitas sistem',
  kinerja: 'Kinerja triwulan',
  kualitas_air: 'Kualitas air',
  sumber_air: 'Sumber air',
}

/**
 * Status keberfungsian menurut ambang KAK: <40% tidak berfungsi,
 * 40–80% berfungsi sebagian, >80% berfungsi baik. Cerminan aturan
 * backend untuk pratinjau formulir; nilai resmi dari API.
 */
export function statusKeberfungsian(
  mengalir: number | null,
  terpasang: number | null,
): string {
  if (mengalir === null || terpasang === null || terpasang <= 0) return 'belum_dinilai'
  const kiri = mengalir * 100
  if (kiri < 40 * terpasang) return 'tidak_berfungsi'
  if (kiri <= 80 * terpasang) return 'berfungsi_sebagian'
  return 'berfungsi_baik'
}

/** Persen satu desimal locale Indonesia, mis. 40 → "40,0%". */
export function formatPersenSatuDesimal(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return `${n.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`
}

/** Desimal isian formulir: koma atau titik diterima, kosong menjadi null. */
export function desimalAtauNull(teks: string): number | null {
  const bersih = teks.trim().replace(/\s/g, '').replace(',', '.')
  if (bersih === '' || bersih === '-') return null
  const n = Number(bersih)
  return Number.isFinite(n) ? n : null
}

/** Kode wilayah Kemendagri desa: provinsi.kabupaten.kecamatan.desa. */
export function kodeKemendagriValid(kode: string): boolean {
  return /^\d{2}\.\d{2}\.\d{2}\.\d{4}$/.test(kode.trim())
}

export type IsianKinerjaFormulir = {
  tahun: string
  triwulan: string
  srTerpasang: string
  srMengalir: string
  huTerpasang: string
  huMengalir: string
  kuTerpasang: string
  kuMengalir: string
  kontinuitas: string
  jumlahPembayar: string
}

function angkaFormulir(teks: string): number | null {
  const bersih = teks.replace(/[^\d-]/g, '')
  if (bersih === '' || bersih === '-') return null
  const n = Number(bersih)
  return Number.isInteger(n) ? n : null
}

/**
 * Pemeriksaan awal kinerja triwulan sebelum kirim. Mengembalikan pesan
 * galat pertama, atau null bila siap. Backend memeriksa ulang.
 */
export function galatKinerja(isian: IsianKinerjaFormulir): string | null {
  const tahun = angkaFormulir(isian.tahun)
  if (tahun === null || tahun < 2000 || tahun > 2100) return 'Tahun kinerja harus antara 2000 dan 2100.'
  const triwulan = angkaFormulir(isian.triwulan)
  if (triwulan === null || triwulan < 1 || triwulan > 4) return 'Triwulan harus antara 1 dan 4.'
  const pasangan: [string, string, string][] = [
    ['SR', isian.srTerpasang, isian.srMengalir],
    ['HU', isian.huTerpasang, isian.huMengalir],
    ['KU', isian.kuTerpasang, isian.kuMengalir],
  ]
  for (const [label, terpasangTeks, mengalirTeks] of pasangan) {
    const terpasang = angkaFormulir(terpasangTeks)
    const mengalir = angkaFormulir(mengalirTeks)
    if (terpasang !== null && terpasang < 0) return `${label} terpasang tidak boleh negatif.`
    if (mengalir !== null && mengalir < 0) return `${label} mengalir tidak boleh negatif.`
    if (terpasang === null && mengalir !== null)
      return `${label} mengalir tidak bisa diisi sebelum ${label} terpasang diisi.`
    if (terpasang !== null && mengalir !== null && mengalir > terpasang)
      return `${label} mengalir (${mengalir}) tidak boleh melebihi ${label} terpasang (${terpasang}).`
  }
  const kontinuitas = desimalAtauNull(isian.kontinuitas)
  if (isian.kontinuitas.trim() !== '' && (kontinuitas === null || kontinuitas < 0 || kontinuitas > 24))
    return 'Kontinuitas harus antara 0 dan 24 jam per hari.'
  const pembayar = angkaFormulir(isian.jumlahPembayar)
  const srTerpasang = angkaFormulir(isian.srTerpasang)
  if (pembayar !== null && pembayar < 0) return 'Jumlah pembayar tidak boleh negatif.'
  if (pembayar !== null && srTerpasang !== null && pembayar > srTerpasang)
    return `Jumlah pembayar (${pembayar}) tidak boleh melebihi SR terpasang (${srTerpasang}).`
  return null
}

export type BarisKinerjaGabungan = {
  tahun: number
  triwulan: number
  kinerja: KinerjaTriwulan | null
  turunan: TurunanKeuangan | null
}

/**
 * Gabungkan kinerja manual dan turunan keuangan transaksional per
 * tahun-triwulan, terbaru dulu. Periode yang hanya punya salah satu
 * tetap tampil; sisi yang kosong berarti belum ada datanya, bukan nol.
 */
export function gabungKinerjaTurunan(
  kinerja: KinerjaTriwulan[],
  turunan: TurunanKeuangan[],
): BarisKinerjaGabungan[] {
  const peta = new Map<string, BarisKinerjaGabungan>()
  for (const k of kinerja) {
    peta.set(`${k.tahun}-${k.triwulan}`, {
      tahun: k.tahun,
      triwulan: k.triwulan,
      kinerja: k,
      turunan: null,
    })
  }
  for (const t of turunan) {
    const kunci = `${t.tahun}-${t.triwulan}`
    const baris = peta.get(kunci)
    if (baris) baris.turunan = t
    else peta.set(kunci, { tahun: t.tahun, triwulan: t.triwulan, kinerja: null, turunan: t })
  }
  return [...peta.values()].sort((a, b) => b.tahun - a.tahun || b.triwulan - a.triwulan)
}

/** Ringkasan satu baris riwayat untuk tampilan daftar. */
export function ringkasRiwayat(bagian: string, sebelum: unknown): string {
  const label = LABEL_BAGIAN_RIWAYAT[bagian] ?? bagian
  return sebelum === null || sebelum === undefined ? `${label} ditambah` : `${label} diubah`
}
