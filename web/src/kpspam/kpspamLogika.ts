import type { Network } from '../types'
import type { AsetUnit } from './kpspamApi'

// Logika murni halaman /kpspam, dipisah supaya bisa dites tanpa React.

/**
 * Unit yang dibuka pertama kali. `units` sudah tersaring backend: untuk akun
 * kpspam isinya hanya unit tugas, untuk editor/admin semua unit. Parameter
 * `?unit=` dipakai bila unitnya ada di daftar itu; selain itu unit pertama.
 * Null berarti belum ada unit yang bisa dibuka (mis. kpspam tanpa penugasan).
 */
export function pilihUnitAwal(units: Network[], unitParam: number | null): number | null {
  if (unitParam !== null && units.some((u) => u.id === unitParam)) return unitParam
  return units[0]?.id ?? null
}

/** Unit dari query string, misalnya /kpspam?unit=3. Null bila tidak valid. */
export function bacaUnitParam(search: string): number | null {
  const id = Number(new URLSearchParams(search).get('unit'))
  return Number.isInteger(id) && id > 0 ? id : null
}

/**
 * Tautan ke peta existing dengan unit terkunci, aset tersorot bila disebut,
 * dan pelanggan tersorot di panel SR bila disebut.
 */
export function tautanPeta(unitId: number, asetId?: number, pelangganId?: number): string {
  let tautan = `/peta?unit=${unitId}`
  if (asetId !== undefined) tautan += `&aset=${asetId}`
  if (pelangganId !== undefined) tautan += `&pelanggan=${pelangganId}`
  return tautan
}

/** Parameter deep-link peta: unit yang dikunci, aset dan pelanggan yang disorot. */
export function bacaTautanPeta(search: string): { unit: number | null; aset: number | null; pelanggan: number | null } {
  const params = new URLSearchParams(search)
  const baca = (nama: string) => {
    const id = Number(params.get(nama))
    return Number.isInteger(id) && id > 0 ? id : null
  }
  return { unit: baca('unit'), aset: baca('aset'), pelanggan: baca('pelanggan') }
}

/** Label kelompok diameter pipa. Null berarti diameter ruas belum tercatat. */
export function labelDiameter(diameterMm: number | null): string {
  return diameterMm === null ? 'Diameter belum tercatat' : `Ø ${diameterMm} mm`
}

export const LABEL_KONDISI: Record<string, string> = {
  baik: 'Baik',
  rusak_ringan: 'Rusak ringan',
  rusak_berat: 'Rusak berat',
  tidak_berfungsi: 'Tidak berfungsi',
}

export function labelKondisi(kondisi: string | null): string {
  if (!kondisi || kondisi.trim() === '') return 'Belum tercatat'
  return LABEL_KONDISI[kondisi] ?? kondisi
}

export const LABEL_JENIS_GANGGUAN: Record<string, string> = {
  pipa_bocor: 'Pipa bocor',
  air_mati: 'Air mati',
  kualitas_keruh: 'Kualitas keruh',
  lainnya: 'Lainnya',
}

export const LABEL_STATUS_GANGGUAN: Record<string, string> = {
  dilaporkan: 'Dilaporkan',
  ditangani: 'Ditangani',
  selesai: 'Selesai',
}

const nf = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 })

function angka(n: number | null | undefined): string | null {
  return n === null || n === undefined ? null : nf.format(n)
}

/**
 * Ringkasan atribut utama satu aset untuk daftar: diameter/material pipa,
 * kapasitas tampung, debit sumber, head/daya pompa, kedalaman/jenis pompa
 * sumur bor. Bagian yang belum tercatat dilewati; kosong berarti belum ada.
 */
export function atributUtamaAset(a: AsetUnit): string {
  const bagian: (string | null)[] = []
  if (a.feature_type === 'pipa') {
    bagian.push(a.diameter_mm === null ? null : `Ø ${a.diameter_mm} mm`, a.material)
  }
  if (['reservoir', 'bak_penahan_tekanan', 'menara_air'].includes(a.feature_type)) {
    const v = angka(a.kapasitas_m3)
    bagian.push(v === null ? null : `Kapasitas ${v} m³`)
  }
  if (['bronkaptering', 'intake', 'pompa', 'meter_induk', 'sumur_bor'].includes(a.feature_type)) {
    const v = angka(a.debit_lps)
    bagian.push(v === null ? null : `Debit ${v} L/detik`)
  }
  if (a.feature_type === 'pompa') {
    const head = angka(a.head_m)
    const daya = angka(a.daya_kw)
    bagian.push(head === null ? null : `Head ${head} m`, daya === null ? null : `Daya ${daya} kW`)
  }
  if (a.feature_type === 'sumur_bor') {
    const dalam = angka(a.kedalaman_m)
    bagian.push(dalam === null ? null : `Kedalaman ${dalam} m`, a.jenis_pompa)
  }
  return bagian.filter(Boolean).join(' · ')
}
