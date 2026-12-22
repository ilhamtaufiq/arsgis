import { describe, expect, it } from 'vitest'
import type { Role, User } from '../api'
import { itemAktif, menuUntukUser, normalisasiPath } from './menu'

const pengguna = (role: Role): User => ({ username: `u-${role}`, role })
const idMenu = (role: Role | null) => menuUntukUser(role === null ? null : pengguna(role)).map((i) => i.id)

describe('menuUntukUser', () => {
  it('tanpa login tidak menampilkan item', () => {
    expect(menuUntukUser(null)).toEqual([])
  })

  it('viewer dan kepala desa hanya melihat Dasbor, Peta, Simulasi, dan O&M', () => {
    expect(idMenu('viewer')).toEqual(['dashboard', 'peta', 'simulasi', 'om'])
    expect(idMenu('kepala_desa')).toEqual(['dashboard', 'peta', 'simulasi', 'om'])
  })

  it('bendahara melihat KPSPAM (tab Keuangan baca-saja) dan Pelanggan tanpa Impor', () => {
    expect(idMenu('bendahara')).toEqual(['dashboard', 'kpspam', 'neraca', 'interop', 'keluaran', 'peta', 'simulasi', 'pelanggan', 'om'])
  })

  it('editor melihat KPSPAM, Pelanggan, dan Impor, tanpa Admin', () => {
    expect(idMenu('editor')).toEqual(['dashboard', 'kpspam', 'neraca', 'interop', 'keluaran', 'peta', 'simulasi', 'pelanggan', 'om', 'impor'])
  })

  it('kpspam melihat Dasbor, KPSPAM, Peta, Pelanggan, O&M, dan Impor tanpa Simulasi dan Admin', () => {
    expect(idMenu('kpspam')).toEqual(['dashboard', 'kpspam', 'neraca', 'interop', 'keluaran', 'peta', 'pelanggan', 'om', 'impor'])
  })

  it('admin melihat semua item', () => {
    expect(idMenu('admin')).toEqual(['dashboard', 'kpspam', 'neraca', 'interop', 'keluaran', 'peta', 'simulasi', 'pelanggan', 'om', 'impor', 'admin'])
  })

  it('menu KPSPAM tidak tampil untuk viewer dan kepala desa', () => {
    for (const role of ['viewer', 'kepala_desa'] as const) {
      expect(idMenu(role)).not.toContain('kpspam')
    }
    const item = menuUntukUser(pengguna('kpspam')).find((i) => i.id === 'kpspam')
    expect(item?.judul).toBe('KPSPAM')
    expect(item?.href).toBe('/kpspam')
  })

  it('menu Neraca & Target tidak tampil untuk viewer dan kepala desa', () => {
    for (const role of ['viewer', 'kepala_desa'] as const) {
      expect(idMenu(role)).not.toContain('neraca')
    }
    const item = menuUntukUser(pengguna('bendahara')).find((i) => i.id === 'neraca')
    expect(item?.judul).toBe('Neraca & Target')
    expect(item?.href).toBe('/dasbor-target')
  })

  it('menu Interoperabilitas tidak tampil untuk viewer dan kepala desa', () => {
    for (const role of ['viewer', 'kepala_desa'] as const) {
      expect(idMenu(role)).not.toContain('interop')
    }
    const item = menuUntukUser(pengguna('bendahara')).find((i) => i.id === 'interop')
    expect(item?.judul).toBe('Interoperabilitas')
    expect(item?.href).toBe('/interoperabilitas')
  })

  it('label Impor memakai "Impor data"', () => {
    const impor = menuUntukUser(pengguna('admin')).find((i) => i.id === 'impor')
    expect(impor?.judul).toBe('Impor data')
    expect(impor?.href).toBe('/impor')
  })
})

describe('itemAktif', () => {
  it('menandai item sesuai path', () => {
    expect(itemAktif('/peta')).toBe('peta')
    expect(itemAktif('/dashboard')).toBe('dashboard')
    expect(itemAktif('/kpspam')).toBe('kpspam')
    expect(itemAktif('/dasbor-target')).toBe('neraca')
    expect(itemAktif('/interoperabilitas')).toBe('interop')
    expect(itemAktif('/keluaran')).toBe('keluaran')
    expect(itemAktif('/simulasi')).toBe('simulasi')
    expect(itemAktif('/pelanggan')).toBe('pelanggan')
    expect(itemAktif('/om')).toBe('om')
    expect(itemAktif('/impor')).toBe('impor')
    expect(itemAktif('/admin')).toBe('admin')
  })

  it('mengabaikan garis miring di akhir', () => {
    expect(itemAktif('/om/')).toBe('om')
  })

  it('detail desa dianggap bagian dari peta', () => {
    expect(itemAktif('/desa/42')).toBe('peta')
  })

  it('path lain tidak menandai item apa pun', () => {
    expect(itemAktif('/')).toBeNull()
    expect(itemAktif('/masuk')).toBeNull()
    expect(itemAktif('/tidak-ada')).toBeNull()
    expect(itemAktif('/omah')).toBeNull()
  })
})

describe('normalisasiPath', () => {
  it('path root tetap "/"', () => {
    expect(normalisasiPath('/')).toBe('/')
    expect(normalisasiPath('')).toBe('/')
    expect(normalisasiPath('///')).toBe('/')
  })
})
