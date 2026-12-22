import { describe, expect, it } from 'vitest'
import {
  aksiTersedia,
  akurasiMelebihiBatas,
  batasAkurasiM,
  catatanWajib,
  desimalAtauNull,
  masukAgregatResmi,
  penandaBelumTerverifikasi,
} from './verifikasiLogika'

describe('penanda agregat resmi', () => {
  it('hanya terverifikasi yang masuk agregat resmi', () => {
    expect(masukAgregatResmi('terverifikasi')).toBe(true)
    for (const status of ['draf', 'diajukan', 'perlu_perbaikan']) {
      expect(masukAgregatResmi(status)).toBe(false)
      expect(penandaBelumTerverifikasi(status)).toContain('Belum terverifikasi')
    }
    expect(penandaBelumTerverifikasi('terverifikasi')).toBeNull()
  })
})

describe('batas akurasi KAK', () => {
  it('persis 5 m aset utama dan 10 m SR/HU masih memenuhi', () => {
    expect(batasAkurasiM('reservoir')).toBe(5)
    expect(batasAkurasiM('sr')).toBe(10)
    expect(batasAkurasiM('hidran_umum')).toBe(10)
    expect(batasAkurasiM('pipa')).toBeNull()
    expect(akurasiMelebihiBatas('reservoir', 5)).toBe(false)
    expect(akurasiMelebihiBatas('reservoir', 5.01)).toBe(true)
    expect(akurasiMelebihiBatas('sr', 10)).toBe(false)
    expect(akurasiMelebihiBatas('sr', 10.01)).toBe(true)
    expect(akurasiMelebihiBatas('sr', 7)).toBe(false)
    expect(akurasiMelebihiBatas('pompa', 7)).toBe(true)
    expect(akurasiMelebihiBatas('sr', null)).toBe(false)
    expect(akurasiMelebihiBatas('pipa', 50)).toBe(false)
  })
})

describe('aksi tersedia per peran dan status', () => {
  it('desa/KPSPAM mengajukan, editor memeriksa, admin menetapkan', () => {
    expect(aksiTersedia('draf', 'pengaju', 'kpspam')).toEqual(['ajukan'])
    expect(aksiTersedia('perlu_perbaikan', 'pengaju', 'kpspam')).toEqual(['ajukan'])
    expect(aksiTersedia('draf', 'pengaju', 'editor')).toEqual(['ajukan'])
    expect(aksiTersedia('diajukan', 'fasilitator', 'editor')).toEqual([
      'kembalikan',
      'teruskan',
    ])
    expect(aksiTersedia('diajukan', 'fasilitator', 'kpspam')).toEqual([])
    expect(aksiTersedia('diajukan', 'dinas', 'admin')).toEqual([
      'kembalikan',
      'tetapkan_terverifikasi',
    ])
    expect(aksiTersedia('diajukan', 'dinas', 'editor')).toEqual([])
    expect(aksiTersedia('terverifikasi', 'selesai', 'admin')).toEqual(['buka_kembali'])
    expect(aksiTersedia('terverifikasi', 'selesai', 'kpspam')).toEqual([])
    for (const role of ['bendahara', 'viewer', 'kepala_desa'] as const) {
      expect(aksiTersedia('draf', 'pengaju', role)).toEqual([])
      expect(aksiTersedia('diajukan', 'dinas', role)).toEqual([])
    }
    expect(aksiTersedia('draf', 'pengaju', null)).toEqual([])
  })

  it('catatan wajib untuk pengembalian dan pembukaan kembali', () => {
    expect(catatanWajib('kembalikan')).toBe(true)
    expect(catatanWajib('buka_kembali')).toBe(true)
    expect(catatanWajib('ajukan')).toBe(false)
    expect(catatanWajib('tetapkan_terverifikasi')).toBe(false)
  })
})

describe('desimalAtauNull', () => {
  it('menerima koma dan titik, kosong menjadi null', () => {
    expect(desimalAtauNull('3,5')).toBe(3.5)
    expect(desimalAtauNull('3.5')).toBe(3.5)
    expect(desimalAtauNull('')).toBeNull()
    expect(desimalAtauNull('bukan angka')).toBeNull()
  })
})
