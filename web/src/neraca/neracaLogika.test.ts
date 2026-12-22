import { describe, expect, it } from 'vitest'
import type { BarisRekonsiliasi } from './neracaApi'
import {
  bacaAngka,
  formatBilangan,
  judulRekonsiliasi,
  keteranganTarget,
  teksAngka,
  validasiAsumsi,
} from './neracaLogika'

describe('bacaAngka', () => {
  it('kosong berarti belum diisi, bukan nol', () => {
    expect(bacaAngka('')).toBeNull()
    expect(bacaAngka('  ')).toBeNull()
    expect(bacaAngka('0')).toBe(0)
  })

  it('membaca desimal koma dan ribuan titik', () => {
    expect(bacaAngka('60')).toBe(60)
    expect(bacaAngka('2,5')).toBe(2.5)
    expect(bacaAngka('1.500,5')).toBe(1500.5)
    expect(bacaAngka('1.5')).toBe(1.5)
    expect(Number.isNaN(bacaAngka('abc'))).toBe(true)
  })

  it('teksAngka menulis desimal koma tanpa ribuan', () => {
    expect(teksAngka(60)).toBe('60')
    expect(teksAngka(2.5)).toBe('2,5')
    expect(teksAngka(null)).toBe('')
  })
})

describe('validasiAsumsi', () => {
  it('bawaan 60/20/4 sah, di luar batas ditolak', () => {
    expect(
      validasiAsumsi({ standar_liter_per_orang_hari: 60, kehilangan_persen: 20, jiwa_per_sr: 4 }),
    ).toBeNull()
    expect(
      validasiAsumsi({ standar_liter_per_orang_hari: 0, kehilangan_persen: 20, jiwa_per_sr: 4 }),
    ).toContain('Standar')
    expect(
      validasiAsumsi({ standar_liter_per_orang_hari: 60, kehilangan_persen: 95, jiwa_per_sr: 4 }),
    ).toContain('Kehilangan')
    expect(
      validasiAsumsi({ standar_liter_per_orang_hari: 60, kehilangan_persen: 20, jiwa_per_sr: 0 }),
    ).toContain('jiwa per SR')
  })
})

const barisKosong: BarisRekonsiliasi = {
  target: null,
  sumber: 'jakstrada',
  tahun: null,
  cakupan_wilayah: 'sasaran',
  hasil: {
    target_belum_diatur: true,
    capaian_jiwa: 2000,
    capaian_sr_mengalir: 500,
    persen_terhadap_target_jiwa: null,
    persen_terhadap_target_sr: null,
    selisih_jiwa: null,
    selisih_sr: null,
  },
}

describe('rekonsiliasi', () => {
  it('target kosong ditampilkan belum diatur dengan sumber tertulis', () => {
    expect(judulRekonsiliasi(barisKosong)).toBe('Jakstrada SPAM — 179 desa sasaran')
    expect(keteranganTarget(barisKosong)).toBe('Target belum diatur')
  })

  it('target terisi menampilkan sumber, tahun, cakupan, dan angka target', () => {
    const baris: BarisRekonsiliasi = {
      ...barisKosong,
      tahun: 2027,
      target: {
        id: 1,
        sumber: 'jakstrada',
        tahun: 2027,
        cakupan_wilayah: 'sasaran',
        kecamatan: null,
        kode_kemendagri_desa: null,
        desa_sasaran: null,
        target_persen: null,
        target_jiwa: 2500,
        target_sr: 400,
        keterangan: null,
        diperbarui_oleh: 'admin',
        diperbarui_pada: '2026-12-22 10:00',
      },
      hasil: {
        ...barisKosong.hasil,
        target_belum_diatur: false,
        persen_terhadap_target_jiwa: 80,
        selisih_jiwa: -500,
      },
    }
    expect(judulRekonsiliasi(baris)).toBe('Jakstrada SPAM 2027 — 179 desa sasaran')
    expect(keteranganTarget(baris)).toContain('2.500 jiwa')
    expect(keteranganTarget(baris)).toContain('400 SR')
  })

  it('format bilangan locale Indonesia dan kosong sebagai strip', () => {
    expect(formatBilangan(46700)).toBe('46.700')
    expect(formatBilangan(null)).toBe('–')
  })
})
