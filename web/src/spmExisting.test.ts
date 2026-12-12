import { describe, expect, it } from 'vitest'
import type { UnitDesa } from './desaDetailApi'
import { badgeGapUnit, barPersen, cakupanRendah, existingKosong, srTerbesar, urutCapaian } from './spmExisting'

const unit = (patch: Partial<UnitDesa> = {}): UnitDesa => ({
  id: 1,
  nama: 'Unit A',
  sistem_layanan: null,
  sumber_dana: null,
  is_simspam: false,
  sr: 0,
  kk: 0,
  jiwa: 0,
  bjp_kk: 0,
  anggaran_total: null,
  status: null,
  tahun_dibangun: null,
  lokasi: null,
  lokasi_detail: null,
  capaian_per_tahun: [],
  jumlah_aset_terpetakan: 0,
  ...patch,
})

describe('indikator gap SPM existing', () => {
  it('cakupan di bawah 25% dianggap rendah, null tidak', () => {
    expect(cakupanRendah(13.61)).toBe(true)
    expect(cakupanRendah(25)).toBe(false)
    expect(cakupanRendah(null)).toBe(false)
  })

  it('unit tanpa aset dan tanpa data existing dapat dua badge', () => {
    expect(badgeGapUnit(unit())).toEqual(['Belum ada aset terpetakan', 'Data existing belum tersedia'])
    expect(existingKosong(unit())).toBe(true)
  })

  it('unit terpetakan dengan data existing tidak dapat badge', () => {
    const u = unit({ jumlah_aset_terpetakan: 12, anggaran_total: 500_000_000 })
    expect(badgeGapUnit(u)).toEqual([])
    expect(existingKosong(u)).toBe(false)
  })

  it('tren capaian urut tahun dan bar relatif terhadap SR terbesar', () => {
    const capaian = urutCapaian([
      { tahun: 2021, sr: 120, kk: 118, jiwa: 470, bjp_kk: 12, anggaran: null, sumber: null },
      { tahun: 2019, sr: 80, kk: 80, jiwa: 320, bjp_kk: 10, anggaran: 900_000_000, sumber: 'DAK' },
    ])
    expect(capaian.map((c) => c.tahun)).toEqual([2019, 2021])
    expect(srTerbesar(capaian)).toBe(120)
    expect(barPersen(60, 120)).toBe(50)
    expect(barPersen(0, 0)).toBe(0)
  })
})
