import { describe, expect, it } from 'vitest'
import { formatJarak, formatKm, formatLuas, formatPersen, formatRupiah, formatTanggal } from './format'

describe('format id-ID', () => {
  it('persen dua desimal dengan koma', () => {
    expect(formatPersen(92.72727272727273)).toBe('92,73%')
    expect(formatPersen(null)).toBe('–')
  })
  it('km dua desimal, nol tidak jadi deretan nol', () => {
    expect(formatKm(0)).toBe('0,00 km')
    expect(formatKm(7.6)).toBe('7,60 km')
  })
  it('jarak dan luas metrik', () => {
    expect(formatJarak(850)).toBe('850 m')
    expect(formatJarak(1500)).toBe('1,50 km')
    expect(formatLuas(5000)).toBe('5.000 m²')
    expect(formatLuas(25000)).toBe('2,50 ha')
  })
  it('rupiah id-ID tanpa desimal, null jadi strip', () => {
    expect(formatRupiah(1_500_000_000)).toContain('1.500.000.000')
    expect(formatRupiah(0)).toContain('0')
    expect(formatRupiah(null)).toBe('–')
  })
  it('tanggal ISO dan bentuk Postgres jadi manusiawi', () => {
    expect(formatTanggal('2026-11-09T16:03:21+00')).not.toContain('T16:03')
    expect(formatTanggal('2026-11-09 16:03:21+00')).toContain('2026')
    expect(formatTanggal('bukan-tanggal')).toBe('bukan-tanggal')
    expect(formatTanggal(null)).toBe('–')
  })
})
