import { describe, expect, it } from 'vitest'
import {
  bolehBacaKeuangan,
  bolehKelolaKeuangan,
  formatPersenX10,
  formatRp,
  geserPeriode,
  labelPeriode,
  parseBulatInput,
  parseRupiahInput,
  periodeBerjalan,
} from './keuanganLogika'

describe('formatRp', () => {
  it('memakai pemisah ribuan id-ID tanpa desimal', () => {
    expect(formatRp(0)).toBe('Rp0')
    expect(formatRp(25000)).toBe('Rp25.000')
    expect(formatRp(1234567)).toBe('Rp1.234.567')
    expect(formatRp(-5000)).toBe('-Rp5.000')
    expect(formatRp(null)).toBe('—')
  })
})

describe('formatPersenX10', () => {
  it('persepuluh persen integer menjadi persen satu desimal', () => {
    expect(formatPersenX10(875)).toBe('87,5%')
    expect(formatPersenX10(1000)).toBe('100,0%')
    expect(formatPersenX10(0)).toBe('0,0%')
    expect(formatPersenX10(null)).toBe('—')
  })
})

describe('periode', () => {
  it('periode berjalan dan geser lintas tahun', () => {
    expect(periodeBerjalan(new Date(2026, 11, 20))).toBe('2026-12')
    expect(geserPeriode('2026-12', 1)).toBe('2027-01')
    expect(geserPeriode('2026-01', -1)).toBe('2025-12')
    expect(geserPeriode('2026-12', -5)).toBe('2026-07')
    expect(labelPeriode('2026-12')).toBe('Desember 2026')
  })
})

describe('parse isian integer', () => {
  it('rupiah menerima pemisah ribuan dan awalan Rp, menolak desimal', () => {
    expect(parseRupiahInput('25.000')).toBe(25000)
    expect(parseRupiahInput('Rp 1.234.567')).toBe(1234567)
    expect(parseRupiahInput('25000,50')).toBeNull()
    expect(parseRupiahInput('')).toBeNull()
    expect(parseRupiahInput('abc')).toBeNull()
  })

  it('stand meter desimal ditolak', () => {
    expect(parseBulatInput('123')).toBe(123)
    expect(parseBulatInput('12,5')).toBeNull()
    expect(parseBulatInput('12.5')).toBeNull()
  })
})

describe('izin keuangan frontend', () => {
  it('editor dan bendahara baca-saja, viewer dan kepala desa tanpa akses', () => {
    expect(bolehKelolaKeuangan('kpspam')).toBe(true)
    expect(bolehKelolaKeuangan('admin')).toBe(true)
    expect(bolehKelolaKeuangan('editor')).toBe(false)
    expect(bolehKelolaKeuangan('bendahara')).toBe(false)
    expect(bolehBacaKeuangan('editor')).toBe(true)
    expect(bolehBacaKeuangan('bendahara')).toBe(true)
    expect(bolehBacaKeuangan('viewer')).toBe(false)
    expect(bolehBacaKeuangan('kepala_desa')).toBe(false)
    expect(bolehBacaKeuangan(null)).toBe(false)
  })
})
