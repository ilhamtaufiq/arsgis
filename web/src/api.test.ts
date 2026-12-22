import { describe, expect, it } from 'vitest'
import { canManageKeuangan, canManageLapangan, canManageSimamad, canManageVerifikasi, canReadKeuangan, canReadPelanggan, canReadSimamad, canReadVerifikasi, canSeeCustomerData, kpspamTanpaUnit, type User } from './api'

const pengguna = (role: User['role'], network_ids?: number[]): User => ({
  username: `u-${role}`,
  role,
  network_ids,
})

describe('izin peran kpspam', () => {
  it('kpspam boleh membaca dan mengelola pelanggan seperti editor', () => {
    expect(canSeeCustomerData(pengguna('kpspam', [1]))).toBe(true)
    expect(canReadPelanggan(pengguna('kpspam', [1]))).toBe(true)
  })

  it('peran lain tidak berubah', () => {
    expect(canSeeCustomerData(pengguna('bendahara'))).toBe(false)
    expect(canReadPelanggan(pengguna('bendahara'))).toBe(true)
    expect(canReadPelanggan(pengguna('viewer'))).toBe(false)
    expect(canReadPelanggan(null)).toBe(false)
  })

  it('keuangan: editor dan bendahara baca-saja, kpspam dan admin mengelola', () => {
    expect(canReadKeuangan(pengguna('bendahara'))).toBe(true)
    expect(canManageKeuangan(pengguna('bendahara'))).toBe(false)
    expect(canReadKeuangan(pengguna('editor'))).toBe(true)
    expect(canManageKeuangan(pengguna('editor'))).toBe(false)
    expect(canManageKeuangan(pengguna('kpspam', [1]))).toBe(true)
    expect(canManageKeuangan(pengguna('admin'))).toBe(true)
    expect(canReadKeuangan(pengguna('viewer'))).toBe(false)
    expect(canReadKeuangan(pengguna('kepala_desa'))).toBe(false)
  })

  it('simamad: editor, kpspam, dan admin mengelola; bendahara baca-saja', () => {
    expect(canReadSimamad(pengguna('bendahara'))).toBe(true)
    expect(canManageSimamad(pengguna('bendahara'))).toBe(false)
    expect(canManageSimamad(pengguna('editor'))).toBe(true)
    expect(canManageSimamad(pengguna('kpspam', [1]))).toBe(true)
    expect(canManageSimamad(pengguna('admin'))).toBe(true)
    expect(canReadSimamad(pengguna('viewer'))).toBe(false)
    expect(canReadSimamad(pengguna('kepala_desa'))).toBe(false)
    expect(canReadSimamad(null)).toBe(false)
  })

  it('verifikasi: editor, kpspam, dan admin mengelola; bendahara baca-saja', () => {
    expect(canReadVerifikasi(pengguna('bendahara'))).toBe(true)
    expect(canManageVerifikasi(pengguna('bendahara'))).toBe(false)
    expect(canManageVerifikasi(pengguna('editor'))).toBe(true)
    expect(canManageVerifikasi(pengguna('kpspam', [1]))).toBe(true)
    expect(canManageVerifikasi(pengguna('admin'))).toBe(true)
    expect(canReadVerifikasi(pengguna('viewer'))).toBe(false)
    expect(canReadVerifikasi(pengguna('kepala_desa'))).toBe(false)
    expect(canReadVerifikasi(null)).toBe(false)
  })

  it('lapangan: hanya editor, kpspam, dan admin (paket berisi titik SR)', () => {
    expect(canManageLapangan(pengguna('editor'))).toBe(true)
    expect(canManageLapangan(pengguna('kpspam', [1]))).toBe(true)
    expect(canManageLapangan(pengguna('admin'))).toBe(true)
    expect(canManageLapangan(pengguna('bendahara'))).toBe(false)
    expect(canManageLapangan(pengguna('viewer'))).toBe(false)
    expect(canManageLapangan(pengguna('kepala_desa'))).toBe(false)
    expect(canManageLapangan(null)).toBe(false)
  })

  it('kpspamTanpaUnit hanya untuk kpspam tanpa penugasan', () => {
    expect(kpspamTanpaUnit(pengguna('kpspam', []))).toBe(true)
    expect(kpspamTanpaUnit(pengguna('kpspam'))).toBe(true)
    expect(kpspamTanpaUnit(pengguna('kpspam', [2]))).toBe(false)
    expect(kpspamTanpaUnit(pengguna('editor'))).toBe(false)
    expect(kpspamTanpaUnit(null)).toBe(false)
  })
})
