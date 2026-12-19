import { describe, expect, it } from 'vitest'
import { keadaanSesi, menuLanding } from './landingMenu'

describe('menuLanding', () => {
  it('sesi masih diperiksa: tidak ada menu, supaya tidak berkedip', () => {
    expect(menuLanding('memeriksa')).toEqual({
      tampilDasborPeta: false,
      tampilMasuk: false,
      tampilAkun: false,
    })
  })

  it('belum masuk: hanya tombol Masuk, tanpa Dasbor dan Peta', () => {
    expect(menuLanding('belum-masuk')).toEqual({
      tampilDasborPeta: false,
      tampilMasuk: true,
      tampilAkun: false,
    })
  })

  it('sudah masuk: Dasbor, Peta, dan akun tampil', () => {
    expect(menuLanding('sudah-masuk')).toEqual({
      tampilDasborPeta: true,
      tampilMasuk: false,
      tampilAkun: true,
    })
  })
})

describe('keadaanSesi', () => {
  it('memetakan hasil query pengguna', () => {
    expect(keadaanSesi(true, false)).toBe('memeriksa')
    expect(keadaanSesi(true, true)).toBe('memeriksa')
    expect(keadaanSesi(false, false)).toBe('belum-masuk')
    expect(keadaanSesi(false, true)).toBe('sudah-masuk')
  })
})
