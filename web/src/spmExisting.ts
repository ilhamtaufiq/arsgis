import type { CapaianTahun, UnitDesa } from './desaDetailApi'

/**
 * Indikator gap/prioritas dari data yang benar-benar ada.
 * Ambang cakupan rendah: di bawah 25% (cakupan SPM kabupaten ±13,6%, target SPM 100%).
 */
export const AMBANG_CAKUPAN_RENDAH = 25

export function cakupanRendah(persen: number | null | undefined): boolean {
  return persen !== null && persen !== undefined && !Number.isNaN(persen) && persen < AMBANG_CAKUPAN_RENDAH
}

/** True bila belum ada satu pun field existing terisi (mis. APIAMIS lama belum mengirimnya). */
export function existingKosong(u: UnitDesa): boolean {
  return (
    u.anggaran_total === null &&
    u.status === null &&
    u.tahun_dibangun === null &&
    u.lokasi === null &&
    u.lokasi_detail === null &&
    u.capaian_per_tahun.length === 0
  )
}

/** Badge gap satu unit, hanya dari data nyata: aset terpetakan dan kelengkapan data existing. */
export function badgeGapUnit(u: UnitDesa): string[] {
  const badge: string[] = []
  if (u.jumlah_aset_terpetakan === 0) badge.push('Belum ada aset terpetakan')
  if (existingKosong(u)) badge.push('Data existing belum tersedia')
  return badge
}

/** Capaian per tahun urut menaik; baris tahun sama digabung apa adanya urutan aslinya. */
export function urutCapaian(capaian: CapaianTahun[]): CapaianTahun[] {
  return [...capaian].sort((a, b) => a.tahun - b.tahun)
}

/** Lebar bar tren SR dalam persen terhadap SR tahun terbesar. 0 bila tidak ada data positif. */
export function barPersen(nilai: number, maks: number): number {
  if (maks <= 0 || nilai <= 0) return 0
  return Math.min(100, Math.round((nilai / maks) * 100))
}

export function srTerbesar(capaian: CapaianTahun[]): number {
  return capaian.reduce((maks, c) => Math.max(maks, c.sr), 0)
}
