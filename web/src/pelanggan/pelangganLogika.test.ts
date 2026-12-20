import { describe, expect, it } from 'vitest'
import { daftarKecamatan, desaDiKecamatan, fieldBerubah, kePayload, kePayloadBaru, ringkasanPratinjau, validasiFormPelanggan, validNoHp, type FormPelanggan } from './pelangganLogika'

const dasar: FormPelanggan = {
  nama: 'Siti Aminah',
  alamat: '',
  nomorMeter: 'MTR-0042/A',
  golongan: 'rumah_tangga',
  status: 'aktif',
  srId: 17,
  kecamatan: 'Cianjur',
  desaId: 12,
  dusun: 'Krajan',
  noHp: '081234567890',
  rt: '001',
  rw: '002',
}

describe('validasiFormPelanggan', () => {
  it('menerima isian normal', () => {
    expect(validasiFormPelanggan(dasar)).toBeNull()
  })

  it('menolak nama terlalu pendek dan SR kosong', () => {
    expect(validasiFormPelanggan({ ...dasar, nama: ' A ' })).not.toBeNull()
    expect(validasiFormPelanggan({ ...dasar, srId: null })).toMatch(/titik SR/)
  })

  it('menolak golongan di luar daftar dan nomor meter dengan spasi', () => {
    expect(validasiFormPelanggan({ ...dasar, golongan: 'Rumah Tangga' })).toMatch(/golongan/)
    expect(validasiFormPelanggan({ ...dasar, nomorMeter: '12 34' })).toMatch(/Nomor meter/)
  })

  it('nomor meter kosong diperbolehkan', () => {
    expect(validasiFormPelanggan({ ...dasar, nomorMeter: '   ' })).toBeNull()
  })
})

describe('kePayload', () => {
  it('merapikan teks kosong menjadi null', () => {
    const p = kePayload({ ...dasar, nama: '  Budi  ', alamat: '  ', nomorMeter: '' })
    expect(p).toEqual({
      nama: 'Budi',
      alamat: null,
      nomor_meter: null,
      golongan_tarif: 'rumah_tangga',
      status: 'aktif',
      sr_feature_id: 17,
      desa_id: 12,
      dusun: 'Krajan',
      no_hp: '081234567890',
      rt: '001',
      rw: '002',
    })
  })
})

describe('fieldBerubah', () => {
  it('hanya menyebut field yang benar-benar berubah', () => {
    const item = {
      aksi: 'ubah' as const,
      diubah_oleh: 'op1',
      diubah_pada: '2026-11-09T10:00:00+07:00',
      sebelum: { nama: 'Siti', status: 'aktif', alamat: null },
      sesudah: { nama: 'Siti', status: 'putus', alamat: null },
    }
    expect(fieldBerubah(item)).toEqual(['status'])
  })

  it('riwayat tambah tidak punya selisih', () => {
    expect(
      fieldBerubah({ aksi: 'tambah', diubah_oleh: 'op1', diubah_pada: 'x', sebelum: null, sesudah: { nama: 'A' } }),
    ).toEqual([])
  })
})

describe('pilihan kecamatan dan desa berjenjang', () => {
  const desa = [
    { id: 1, nama: 'Pamoyanan', kecamatan: 'Cianjur' },
    { id: 2, nama: 'Sukamaju', kecamatan: 'Cianjur' },
    { id: 3, nama: 'Cipanas', kecamatan: 'Cipanas' },
  ]
  it('kecamatan unik terurut dan desa tersaring per kecamatan', () => {
    expect(daftarKecamatan(desa)).toEqual(['Cianjur', 'Cipanas'])
    expect(desaDiKecamatan(desa, 'Cianjur').map((d) => d.id)).toEqual([1, 2])
    expect(desaDiKecamatan(desa, '')).toEqual([])
  })
  it('payload membawa desa dan dusun; dusun kosong menjadi null', () => {
    expect(kePayload(dasar)).toMatchObject({ desa_id: 12, dusun: 'Krajan' })
    expect(kePayload({ ...dasar, desaId: null, dusun: '  ' })).toMatchObject({ desa_id: null, dusun: null })
  })
})

describe('nomor HP dan RT/RW', () => {
  it('menerima pola nomor Indonesia dan menolak bentuk lain', () => {
    for (const ok of ['081234567890', '+6281234567890', '0812-3456-7890', '0263 123456']) {
      expect(validNoHp(ok), ok).toBe(true)
    }
    for (const salah of ['81234567890', '+1 415 555 0132', '0812', '08abc4567890', '0812--34567890']) {
      expect(validNoHp(salah), salah).toBe(false)
    }
    expect(validasiFormPelanggan({ ...dasar, noHp: '12345' })).toMatch(/Nomor HP/)
    expect(validasiFormPelanggan({ ...dasar, noHp: '' })).toBeNull()
  })

  it('RT/RW teks pendek alfanumerik', () => {
    expect(validasiFormPelanggan({ ...dasar, rt: '02A', rw: '' })).toBeNull()
    expect(validasiFormPelanggan({ ...dasar, rt: 'RT 001' })).toMatch(/RT/)
    expect(validasiFormPelanggan({ ...dasar, rw: '1234567' })).toMatch(/RW/)
  })

  it('payload pelanggan baru membawa unit dan koordinat tanpa sr_feature_id', () => {
    const p = kePayloadBaru({ ...dasar, srId: null }, 3, -6.81, 107.12)
    expect(p).toMatchObject({ network_id: 3, lat: -6.81, lng: 107.12, no_hp: '081234567890' })
    expect(p).not.toHaveProperty('sr_feature_id')
    expect(validasiFormPelanggan({ ...dasar, srId: null }, false)).toBeNull()
  })
})

describe('ringkasanPratinjau', () => {
  it('menghitung valid, invalid, dan duplikat meter', () => {
    const baris = [
      { nomor_baris: 2, nama: 'A', nomor_meter: 'M-1', valid: true, alasan: [], catatan: [] },
      { nomor_baris: 3, nama: 'B', nomor_meter: 'M-1', valid: false, alasan: ['nomor meter M-1 duplikat di dalam berkas (baris 2, 3)'], catatan: [] },
      { nomor_baris: 4, nama: 'C', nomor_meter: 'M-2', valid: false, alasan: ['nomor meter M-2 sudah dipakai pelanggan existing'], catatan: [] },
      { nomor_baris: 5, nama: 'D', nomor_meter: null, valid: false, alasan: ['titik SR wajib ditunjuk'], catatan: [] },
    ]
    expect(ringkasanPratinjau(baris)).toEqual({ total: 4, valid: 1, invalid: 3, duplikatMeter: 2 })
  })
})
