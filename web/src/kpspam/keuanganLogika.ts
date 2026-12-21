// Logika murni tab Keuangan KPSPAM: format rupiah integer, periode, dan
// label. Uang tidak pernah float; persen kolektibilitas datang dari backend
// sebagai persepuluh persen integer.

const nfRupiah = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** Rp1.234.567 — pemisah ribuan id-ID, tanpa desimal. */
export function formatRp(nilai: number | null | undefined): string {
  if (nilai === null || nilai === undefined) return '—'
  const tanda = nilai < 0 ? '-' : ''
  return `${tanda}Rp${nfRupiah.format(Math.abs(Math.trunc(nilai)))}`
}

/** Angka ribuan id-ID tanpa awalan Rp, untuk tabel padat. */
export function formatAngkaRp(nilai: number | null | undefined): string {
  if (nilai === null || nilai === undefined) return '—'
  return nfRupiah.format(Math.trunc(nilai))
}

/** Persepuluh persen integer dari backend (875) menjadi "87,5%". */
export function formatPersenX10(x10: number | null | undefined): string {
  if (x10 === null || x10 === undefined) return '—'
  return `${Math.trunc(x10 / 10)},${Math.abs(x10 % 10)}%`
}

/** Periode berjalan YYYY-MM dari tanggal lokal peramban. */
export function periodeBerjalan(sekarang = new Date()): string {
  return `${sekarang.getFullYear()}-${String(sekarang.getMonth() + 1).padStart(2, '0')}`
}

export function geserPeriode(periode: string, delta: number): string {
  const tahun = Number(periode.slice(0, 4))
  const bulan = Number(periode.slice(5, 7))
  const total = tahun * 12 + (bulan - 1) + delta
  const y = Math.floor(total / 12)
  const m = ((total % 12) + 12) % 12
  return `${y}-${String(m + 1).padStart(2, '0')}`
}

const NAMA_BULAN = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
]

/** "2026-12" menjadi "Desember 2026". */
export function labelPeriode(periode: string): string {
  const bulan = Number(periode.slice(5, 7))
  return `${NAMA_BULAN[bulan - 1] ?? periode} ${periode.slice(0, 4)}`
}

/** Label pendek sumbu grafik: "Des 26". */
export function labelPeriodePendek(periode: string): string {
  const bulan = Number(periode.slice(5, 7))
  return `${(NAMA_BULAN[bulan - 1] ?? '').slice(0, 3)} ${periode.slice(2, 4)}`
}

/**
 * Baca isian rupiah integer dari form. Menerima pemisah ribuan titik dan
 * awalan Rp; desimal ditolak (null), tidak dibulatkan diam-diam.
 */
export function parseRupiahInput(teks: string): number | null {
  const bersih = teks.trim().replace(/^rp/i, '').trim().replace(/\./g, '').replace(/\s/g, '')
  if (bersih === '') return null
  if (!/^-?\d+$/.test(bersih)) return null
  const nilai = Number(bersih)
  return Number.isSafeInteger(nilai) ? nilai : null
}

/** Baca isian bilangan bulat (stand meter, m3). Desimal ditolak. */
export function parseBulatInput(teks: string): number | null {
  const bersih = teks.trim()
  if (!/^-?\d+$/.test(bersih)) return null
  const nilai = Number(bersih)
  return Number.isSafeInteger(nilai) ? nilai : null
}

export const LABEL_GOLONGAN: Record<string, string> = {
  sosial: 'Sosial',
  rumah_tangga: 'Rumah tangga',
  niaga: 'Niaga',
  industri: 'Industri',
  khusus: 'Khusus',
}

export const GOLONGAN_SEMUA = ['sosial', 'rumah_tangga', 'niaga', 'industri', 'khusus'] as const

export const LABEL_STATUS_TAGIHAN: Record<string, string> = {
  belum_bayar: 'Belum bayar',
  sebagian: 'Sebagian',
  lunas: 'Lunas',
  batal: 'Batal',
}

export const LABEL_STATUS_BACAAN: Record<string, string> = {
  belum_dibaca: 'Belum dibaca',
  tercatat: 'Tercatat',
  anomali: 'Anomali',
  tanpa_meter: 'Tanpa meter',
}

export const LABEL_METODE: Record<string, string> = {
  tunai: 'Tunai',
  transfer: 'Transfer',
  qris_manual: 'QRIS (manual)',
}

export const LABEL_KATEGORI_KAS: Record<string, string> = {
  iuran: 'Iuran pelanggan',
  listrik_pompa: 'Listrik pompa',
  honor_gaji: 'Honor / gaji',
  perbaikan_suku_cadang: 'Perbaikan / suku cadang',
  bahan_kimia: 'Bahan kimia',
  administrasi: 'Administrasi',
  lain_lain: 'Lain-lain',
}

export const KATEGORI_KAS_MANUAL = [
  'listrik_pompa',
  'honor_gaji',
  'perbaikan_suku_cadang',
  'bahan_kimia',
  'administrasi',
  'lain_lain',
] as const

/** Siapa boleh mengubah keuangan di frontend; backend tetap menolak sendiri. */
export function bolehKelolaKeuangan(role: string | null | undefined): boolean {
  return role === 'kpspam' || role === 'admin'
}

/** Siapa boleh membaca keuangan (tab tampil); viewer/kepala desa tidak. */
export function bolehBacaKeuangan(role: string | null | undefined): boolean {
  return role === 'kpspam' || role === 'admin' || role === 'editor' || role === 'bendahara'
}
