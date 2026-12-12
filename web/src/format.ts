/** Format angka dan tanggal untuk tampilan, selalu locale Indonesia. */

const nf2 = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf0 = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

export function formatAngka(n: number): string {
  return nf0.format(n)
}

const rupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})

/** Rupiah tanpa desimal, mis. 1500000000 → "Rp1.500.000.000". Null menjadi "–". */
export function formatRupiah(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '–' : rupiah.format(n)
}

/** Persen dua desimal, mis. 92.7272… → "92,73%". */
export function formatPersen(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '–' : `${nf2.format(n)}%`
}

/** Panjang km dua desimal, mis. 0 → "0,00 km" (bukan deretan nol mentah dari API). */
export function formatKm(n: number | null | undefined): string {
  return n === null || n === undefined || Number.isNaN(n) ? '–' : `${nf2.format(n)} km`
}

/** Jarak metrik: meter di bawah 1 km, km dua desimal di atasnya. */
export function formatJarak(meter: number): string {
  return meter < 1000 ? `${nf0.format(meter)} m` : formatKm(meter / 1000)
}

/** Luas metrik: m², lalu ha, lalu km². */
export function formatLuas(m2: number): string {
  if (m2 < 10_000) return `${nf0.format(m2)} m²`
  if (m2 < 1_000_000) return `${nf2.format(m2 / 10_000)} ha`
  return `${nf2.format(m2 / 1_000_000)} km²`
}

/**
 * Tanggal-jam manusiawi Indonesia. Menerima ISO penuh maupun bentuk Postgres
 * "2026-11-09 16:03:21+00" / "2026-11-09T16:03:21+00" yang Date() tolak di
 * sebagian browser. Nilai yang benar-benar tidak terbaca dikembalikan apa adanya.
 */
export function formatTanggal(s: string | null | undefined): string {
  if (!s) return '–'
  const normal = s
    .replace(' ', 'T')
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/([+-]\d{2}:\d{2}):\d{2}$/, '$1')
  const d = new Date(normal)
  if (Number.isNaN(d.getTime())) return s
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
