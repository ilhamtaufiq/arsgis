import { describe, expect, it } from 'vitest'
import {
  berkasLapanganDiterima,
  jumlahDilewati,
  jumlahDiterapkan,
  peringatanCommit,
} from './lapanganLogika'

describe('ringkasan impor lapangan', () => {
  const ringkasan = {
    total: 10,
    baru: 3,
    berubah: 2,
    duplikat: 1,
    konflik: 1,
    tidak_berubah: 3,
  }

  it('hanya baru dan berubah yang diterapkan', () => {
    expect(jumlahDiterapkan(ringkasan)).toBe(5)
    expect(jumlahDilewati(ringkasan)).toBe(5)
  })

  it('peringatan commit menyebut konflik, duplikat, dan verifikasi ulang', () => {
    const peringatan = peringatanCommit(ringkasan)
    expect(peringatan).toContain('konflik dilewati')
    expect(peringatan).toContain('duplikat dilewati')
    expect(peringatan).toContain('verifikasi ulang')
  })

  it('tanpa konflik/duplikat/perubahan tidak ada peringatan', () => {
    expect(peringatanCommit({ total: 2, tidak_berubah: 2 })).toBeNull()
  })
})

describe('berkas hasil lapangan', () => {
  it('menerima gpkg dan geojson, menolak format lain', () => {
    expect(berkasLapanganDiterima('hasil-desa.gpkg')).toBe(true)
    expect(berkasLapanganDiterima('hasil.geojson')).toBe(true)
    expect(berkasLapanganDiterima('hasil.JSON')).toBe(true)
    expect(berkasLapanganDiterima('hasil.kml')).toBe(false)
    expect(berkasLapanganDiterima('foto.jpg')).toBe(false)
  })
})
