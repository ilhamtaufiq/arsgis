import { describe, expect, it } from 'vitest'
import type { Network } from '../types'
import type { AsetUnit } from './kpspamApi'
import { atributUtamaAset, bacaTautanPeta, bacaUnitParam, labelDiameter, labelKondisi, pilihUnitAwal, tautanPeta } from './kpspamLogika'

const unit = (id: number): Network => ({ id, nama: `Unit ${id}`, unit_spam_id: id, desa_id: id, deskripsi: null })

const aset = (sebagian: Partial<AsetUnit>): AsetUnit => ({
  id: 1,
  kode_aset: '0001-pipa-000001',
  nama: null,
  feature_type: 'pipa',
  kondisi: null,
  status: 'aktif',
  diameter_mm: null,
  material: null,
  tahun_pasang: null,
  tahun_bangun: null,
  kapasitas_m3: null,
  debit_lps: null,
  head_m: null,
  daya_kw: null,
  kedalaman_m: null,
  jenis_pompa: null,
  elevasi_m: null,
  sumber_dana: null,
  lon: null,
  lat: null,
  ...sebagian,
})

describe('pilihUnitAwal', () => {
  it('memakai unit dari parameter bila ada di daftar yang boleh dilihat', () => {
    expect(pilihUnitAwal([unit(3), unit(5)], 5)).toBe(5)
  })

  it('parameter unit di luar daftar diabaikan, memakai unit pertama', () => {
    // Untuk akun kpspam daftar hanya berisi unit tugas, jadi unit lain tidak pernah terpilih.
    expect(pilihUnitAwal([unit(3)], 99)).toBe(3)
    expect(pilihUnitAwal([unit(3), unit(5)], null)).toBe(3)
  })

  it('tanpa unit berarti tidak ada yang dibuka', () => {
    expect(pilihUnitAwal([], null)).toBeNull()
    expect(pilihUnitAwal([], 3)).toBeNull()
  })
})

describe('tautan peta', () => {
  it('membaca unit dan aset dari query string', () => {
    expect(bacaTautanPeta('?unit=3&aset=42&pelanggan=7')).toEqual({ unit: 3, aset: 42, pelanggan: 7 })
    expect(bacaTautanPeta('?unit=abc')).toEqual({ unit: null, aset: null, pelanggan: null })
    expect(bacaTautanPeta('')).toEqual({ unit: null, aset: null, pelanggan: null })
    expect(bacaUnitParam('?unit=7')).toBe(7)
    expect(bacaUnitParam('?unit=-1')).toBeNull()
  })

  it('menyusun tautan peta dengan unit terkunci dan aset tersorot', () => {
    expect(tautanPeta(3)).toBe('/peta?unit=3')
    expect(tautanPeta(3, 42)).toBe('/peta?unit=3&aset=42')
    expect(tautanPeta(3, 42, 7)).toBe('/peta?unit=3&aset=42&pelanggan=7')
  })
})

describe('label', () => {
  it('diameter null berarti belum tercatat', () => {
    expect(labelDiameter(110)).toBe('Ø 110 mm')
    expect(labelDiameter(null)).toBe('Diameter belum tercatat')
  })

  it('kondisi kosong berarti belum tercatat, nilai lama tampil apa adanya', () => {
    expect(labelKondisi('rusak_berat')).toBe('Rusak berat')
    expect(labelKondisi(null)).toBe('Belum tercatat')
    expect(labelKondisi('perlu cek')).toBe('perlu cek')
  })
})

describe('atributUtamaAset', () => {
  it('pipa menampilkan diameter dan material', () => {
    expect(atributUtamaAset(aset({ diameter_mm: 110, material: 'HDPE' }))).toBe('Ø 110 mm · HDPE')
  })

  it('BPT menampilkan kapasitas', () => {
    expect(atributUtamaAset(aset({ feature_type: 'bak_penahan_tekanan', kapasitas_m3: 25 }))).toBe('Kapasitas 25 m³')
  })

  it('pompa menampilkan debit, head, dan daya', () => {
    expect(atributUtamaAset(aset({ feature_type: 'pompa', debit_lps: 5, head_m: 60, daya_kw: 7.5 }))).toBe(
      'Debit 5 L/detik · Head 60 m · Daya 7,5 kW',
    )
  })

  it('sumur bor menampilkan debit, kedalaman, dan jenis pompa', () => {
    expect(
      atributUtamaAset(aset({ feature_type: 'sumur_bor', debit_lps: 3.5, kedalaman_m: 80, jenis_pompa: 'submersible' })),
    ).toBe('Debit 3,5 L/detik · Kedalaman 80 m · submersible')
  })

  it('atribut kosong menghasilkan teks kosong', () => {
    expect(atributUtamaAset(aset({ feature_type: 'sumur_bor' }))).toBe('')
  })
})
