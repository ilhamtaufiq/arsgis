import { describe, expect, it } from 'vitest'
import type { KinerjaTriwulan, TurunanKeuangan } from './simamadApi'
import {
  desimalAtauNull,
  formatPersenSatuDesimal,
  gabungKinerjaTurunan,
  galatKinerja,
  kodeKemendagriValid,
  ringkasRiwayat,
  statusKeberfungsian,
  type IsianKinerjaFormulir,
} from './simamadLogika'

describe('statusKeberfungsian ambang KAK', () => {
  it('di bawah 40% tidak berfungsi, batas 40 dan 80 sebagian, di atas 80 baik', () => {
    expect(statusKeberfungsian(39, 100)).toBe('tidak_berfungsi')
    expect(statusKeberfungsian(0, 100)).toBe('tidak_berfungsi')
    expect(statusKeberfungsian(40, 100)).toBe('berfungsi_sebagian')
    expect(statusKeberfungsian(80, 100)).toBe('berfungsi_sebagian')
    expect(statusKeberfungsian(81, 100)).toBe('berfungsi_baik')
    expect(statusKeberfungsian(100, 100)).toBe('berfungsi_baik')
  })

  it('tanpa dasar hitung belum dinilai', () => {
    expect(statusKeberfungsian(null, 100)).toBe('belum_dinilai')
    expect(statusKeberfungsian(10, null)).toBe('belum_dinilai')
    expect(statusKeberfungsian(0, 0)).toBe('belum_dinilai')
  })
})

const formulirDasar: IsianKinerjaFormulir = {
  tahun: '2026',
  triwulan: '3',
  srTerpasang: '100',
  srMengalir: '40',
  huTerpasang: '',
  huMengalir: '',
  kuTerpasang: '',
  kuMengalir: '',
  kontinuitas: '12,5',
  jumlahPembayar: '35',
}

describe('galatKinerja', () => {
  it('isian wajar lolos', () => {
    expect(galatKinerja(formulirDasar)).toBeNull()
  })

  it('menolak mengalir melebihi terpasang dan angka negatif', () => {
    expect(galatKinerja({ ...formulirDasar, srMengalir: '101' })).toContain('tidak boleh melebihi')
    expect(galatKinerja({ ...formulirDasar, srTerpasang: '-1' })).toContain('negatif')
    expect(galatKinerja({ ...formulirDasar, huMengalir: '1' })).toContain('sebelum HU terpasang')
  })

  it('menolak kontinuitas di atas 24 jam dan pembayar melebihi SR', () => {
    expect(galatKinerja({ ...formulirDasar, kontinuitas: '24,5' })).toContain('24 jam')
    expect(galatKinerja({ ...formulirDasar, jumlahPembayar: '101' })).toContain('pembayar')
  })

  it('menolak tahun dan triwulan di luar rentang', () => {
    expect(galatKinerja({ ...formulirDasar, tahun: '1999' })).toContain('Tahun')
    expect(galatKinerja({ ...formulirDasar, triwulan: '5' })).toContain('Triwulan')
  })
})

describe('kode dan desimal', () => {
  it('kode Kemendagri berformat provinsi.kabupaten.kecamatan.desa', () => {
    expect(kodeKemendagriValid('32.03.01.2001')).toBe(true)
    expect(kodeKemendagriValid('3203012001')).toBe(false)
    expect(kodeKemendagriValid('32.03.01.201')).toBe(false)
  })

  it('desimal menerima koma Indonesia', () => {
    expect(desimalAtauNull('2,5')).toBe(2.5)
    expect(desimalAtauNull('2.5')).toBe(2.5)
    expect(desimalAtauNull('')).toBeNull()
    expect(desimalAtauNull('abc')).toBeNull()
  })

  it('persen satu desimal locale Indonesia', () => {
    expect(formatPersenSatuDesimal(40)).toBe('40,0%')
    expect(formatPersenSatuDesimal(null)).toBe('–')
  })
})

function kinerja(tahun: number, triwulan: number): KinerjaTriwulan {
  return {
    id: tahun * 10 + triwulan,
    network_id: 1,
    tahun,
    triwulan,
    sr_terpasang: 100,
    sr_mengalir: 40,
    hu_terpasang: null,
    hu_mengalir: null,
    ku_terpasang: null,
    ku_mengalir: null,
    kk_sr: null,
    jiwa_sr: null,
    kk_non_sr: null,
    jiwa_non_sr: null,
    kontinuitas_jam_per_hari: null,
    iuran_terkumpul_rp: null,
    biaya_om_rp: null,
    jumlah_pembayar: null,
    catatan: null,
    status_keberfungsian: 'berfungsi_sebagian',
    persen_keberfungsian: 40,
    dasar_keberfungsian: 'sr',
    diperbarui_oleh: 'uji',
    diperbarui_pada: '2026-12-22 10:00',
  }
}

function turunan(tahun: number, triwulan: number): TurunanKeuangan {
  return {
    tahun,
    triwulan,
    iuran_rp: 50000,
    biaya_om_rp: 30000,
    jumlah_pembayaran: 1,
    jumlah_pembayar: 1,
    jumlah_transaksi_kas: 2,
  }
}

describe('gabungKinerjaTurunan', () => {
  it('menggabungkan per periode, terbaru dulu, sisi kosong tetap tampil', () => {
    const gabungan = gabungKinerjaTurunan(
      [kinerja(2026, 2), kinerja(2026, 3)],
      [turunan(2026, 3), turunan(2026, 4)],
    )
    expect(gabungan.map((b) => `${b.tahun}-${b.triwulan}`)).toEqual(['2026-4', '2026-3', '2026-2'])
    expect(gabungan[0].kinerja).toBeNull()
    expect(gabungan[0].turunan?.iuran_rp).toBe(50000)
    expect(gabungan[1].kinerja?.sr_mengalir).toBe(40)
    expect(gabungan[1].turunan?.biaya_om_rp).toBe(30000)
    expect(gabungan[2].turunan).toBeNull()
  })
})

describe('ringkasRiwayat', () => {
  it('membedakan tambah dan ubah', () => {
    expect(ringkasRiwayat('sistem', null)).toBe('Identitas sistem ditambah')
    expect(ringkasRiwayat('kinerja', { sr_mengalir: 1 })).toBe('Kinerja triwulan diubah')
  })
})
