import { describe, expect, it } from 'vitest'
import { alihTemuanTerbuka, perluUjiOtomatis, temuanTerbukaValid } from './temuanOpsi'

describe('alihTemuanTerbuka', () => {
  it('klik card saat belum ada yang mengembang membuka card itu', () => {
    expect(alihTemuanTerbuka(null, 'tekananRendah:J1')).toBe('tekananRendah:J1')
  })

  it('klik card yang sama lagi menutup pengembangannya', () => {
    expect(alihTemuanTerbuka('tekananRendah:J1', 'tekananRendah:J1')).toBeNull()
  })

  it('klik card lain memindahkan pengembangan ke card itu', () => {
    expect(alihTemuanTerbuka('tekananRendah:J1', 'headlossTinggi:P2')).toBe('headlossTinggi:P2')
  })
})

describe('perluUjiOtomatis', () => {
  it('membuka card sebelum uji pernah jalan memulai uji otomatis', () => {
    expect(perluUjiOtomatis('tekananRendah:J1', false, false)).toBe(true)
  })

  it('menutup card tidak memulai uji', () => {
    expect(perluUjiOtomatis(null, false, false)).toBe(false)
  })

  it('uji yang sudah ada hasilnya tidak diuji ulang', () => {
    expect(perluUjiOtomatis('tekananRendah:J1', true, false)).toBe(false)
  })

  it('klik card lain saat uji berjalan tidak memulai uji kedua', () => {
    expect(perluUjiOtomatis('headlossTinggi:P2', false, true)).toBe(false)
  })
})

describe('temuanTerbukaValid', () => {
  const daftar = ['tekananRendah:J1', 'headlossTinggi:P2']

  it('temuan yang masih ada di daftar tetap mengembang', () => {
    expect(temuanTerbukaValid('headlossTinggi:P2', daftar)).toBe('headlossTinggi:P2')
  })

  it('temuan yang hilang dari daftar menutup pengembangan', () => {
    expect(temuanTerbukaValid('tekananRendah:J1', ['headlossTinggi:P2'])).toBeNull()
    expect(temuanTerbukaValid('tekananRendah:J1', [])).toBeNull()
  })

  it('belum ada yang mengembang tetap tertutup', () => {
    expect(temuanTerbukaValid(null, daftar)).toBeNull()
  })
})
