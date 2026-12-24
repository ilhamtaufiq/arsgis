import { describe, expect, it } from 'vitest'
import type { Feature } from 'geojson'
import {
  agregatPublikKosong,
  batangSkalaKm,
  bolehSertakanSr,
  bolehUnduhPeta,
  buatProyeksi,
  saringFiturKeluaran,
  teksKosongProfil,
} from './keluaranLogika'
import { buatPdfAlbum, buatPdfPeta, buatPdfProfil } from './pdfKeluaran'
import type { AlbumPeta, ProfilWilayah } from './keluaranApi'

const fiturSr: Feature = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [107.14, -6.82] },
  properties: { feature_type: 'sr', nama_pelanggan: 'Seseorang', nomor_hp: '0800' },
}
const fiturHu: Feature = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [107.15, -6.82] },
  properties: { feature_type: 'hidran_umum', nama: 'HU 1', nama_pengurus: 'Ketua' },
}
const fiturPipa: Feature = {
  type: 'Feature',
  geometry: {
    type: 'LineString',
    coordinates: [
      [107.14, -6.82],
      [107.16, -6.81],
    ],
  },
  properties: { feature_type: 'pipa', diameter_mm: 75 },
}
const batasDesa: Feature = {
  type: 'Feature',
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [107.1, -6.85],
        [107.2, -6.85],
        [107.2, -6.75],
        [107.1, -6.75],
        [107.1, -6.85],
      ],
    ],
  },
  properties: { feature_type: 'batas_desa', desa: 'Contoh', kecamatan: 'Contoh' },
}

describe('saringFiturKeluaran', () => {
  it('membuang titik SR dan properti pribadi untuk album', () => {
    const { fitur, srDibuang } = saringFiturKeluaran([fiturSr, fiturHu, fiturPipa])
    expect(srDibuang).toBe(1)
    expect(fitur).toHaveLength(2)
    const teks = JSON.stringify(fitur)
    expect(teks).not.toContain('Seseorang')
    expect(teks).not.toContain('Ketua')
  })

  it('titik SR hanya ikut bila dipilih eksplisit, properti pribadi tetap dibuang', () => {
    const { fitur, srDibuang } = saringFiturKeluaran([fiturSr], true)
    expect(srDibuang).toBe(0)
    expect(fitur).toHaveLength(1)
    expect(JSON.stringify(fitur)).not.toContain('Seseorang')
  })
})

describe('izin unduh peta', () => {
  it('menolak peran tanpa izin dan tanpa login', () => {
    for (const role of [null, undefined, 'viewer', 'kepala_desa', 'bendahara'] as const) {
      expect(bolehUnduhPeta(role)).toBe(false)
      expect(bolehSertakanSr(role)).toBe(false)
    }
    for (const role of ['editor', 'admin', 'kpspam'] as const) {
      expect(bolehUnduhPeta(role)).toBe(true)
    }
  })
})

describe('proyeksi peta skematik', () => {
  it('memetakan geometri ke dalam kotak dan menghitung lebar km', () => {
    const proyeksi = buatProyeksi([batasDesa, fiturPipa], {
      x: 0,
      y: 0,
      lebar: 300,
      tinggi: 200,
    })
    expect(proyeksi.kosong).toBe(false)
    expect(proyeksi.lebarKm).toBeGreaterThan(10)
    expect(proyeksi.lebarKm).toBeLessThan(12)
    const [x, y] = proyeksi.petakan([107.15, -6.8])
    expect(x).toBeGreaterThan(0)
    expect(x).toBeLessThan(300)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(200)
    expect(batangSkalaKm(proyeksi.lebarKm)).toBe(2)
  })

  it('wilayah kosong ditandai jujur', () => {
    expect(buatProyeksi([], { x: 0, y: 0, lebar: 100, tinggi: 100 }).kosong).toBe(true)
  })
})

const profilContoh: ProfilWilayah = {
  jenis: 'desa',
  judul: 'Profil Desa Contoh, Kecamatan Contoh',
  kecamatan: 'Contoh',
  desa: 'Contoh',
  publik: true,
  sistem: [
    {
      network_id: 1,
      nama_sistem: 'SPAM Contoh',
      kode_simspam: null,
      desa: 'Contoh',
      kecamatan: 'Contoh',
      bentuk_pengelola: 'kpspam',
      status_keaktifan: 'aktif',
      status_verifikasi: 'terverifikasi',
      kinerja_tahun: 2026,
      kinerja_triwulan: 4,
      sr_terpasang: 120,
      sr_mengalir: 100,
      hu_terpasang: 2,
      hu_mengalir: 2,
      jiwa_terlayani: 480,
      kontinuitas_jam_per_hari: 18,
      status_keberfungsian: 'berfungsi_baik',
      persen_keberfungsian: 83.3,
      kualitas_hasil: 'memenuhi',
      debit_kemarau_total_lps: 2.5,
      neraca_status: null,
      neraca_sisa_lps: null,
      neraca_potensi_tambah_sr: null,
      neraca_alasan: [],
    },
  ],
  jumlah_sistem: 1,
  sr_terpasang: 120,
  sr_mengalir: 100,
  jiwa_terlayani: 480,
  sistem_tanpa_data_sr: 0,
  sistem_tanpa_data_jiwa: 0,
  tanggal_data: '2026-12-22',
  atribusi: 'arumanis - arsgis',
}

describe('PDF keluaran', () => {
  it('profil A4 memuat judul dan agregat tanpa data pribadi', () => {
    const doc = buatPdfProfil(profilContoh)
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(1)
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(210)
    expect(Math.round(doc.internal.pageSize.getHeight())).toBe(297)
    const teks = doc.output()
    expect(teks).toContain('Profil Desa Contoh')
    expect(teks).toContain('Dokumen ini dihasilkan oleh arumanis hanya untuk kepentingan')
    expect(teks).toContain('SPAM Contoh')
    expect(teks.toLowerCase()).not.toContain('nama_pelanggan')
  })

  it('profil publik kosong menyatakan belum ada data terverifikasi', () => {
    const kosong = { ...profilContoh, sistem: [], jumlah_sistem: 0 }
    expect(teksKosongProfil(kosong)).toContain('Belum ada data terverifikasi')
    const doc = buatPdfProfil(kosong)
    expect(doc.output()).toContain('Belum ada data terverifikasi')
  })

  it('album A3 lanskap tanpa titik SR', () => {
    const album: AlbumPeta = {
      cakupan: 'desa',
      judul: 'Album Peta Desa Contoh, Kecamatan Contoh',
      kecamatan: 'Contoh',
      desa: 'Contoh',
      fitur: { type: 'FeatureCollection', features: [batasDesa, fiturPipa, fiturHu, fiturSr] },
      perumdam: { type: 'FeatureCollection', features: [] },
      jumlah_fitur: 3,
      jumlah_pipa: 1,
      jumlah_hidran_umum: 1,
      jumlah_aset_lain: 0,
      panjang_pipa_m: 2500,
      sr_terpasang: 120,
      sr_mengalir: 100,
      jumlah_sistem_terverifikasi: 1,
      terpotong: false,
      tanggal_data: '2026-12-22',
      atribusi: 'arumanis - arsgis',
      keterbatasan: 'Peta vektor skematik tanpa basemap raster.',
    }
    const doc = buatPdfAlbum(album)
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(420)
    expect(Math.round(doc.internal.pageSize.getHeight())).toBe(297)
    const teks = doc.output()
    expect(teks).toContain('Album Peta Desa Contoh')
    expect(teks).toContain('Keterbatasan')
    expect(teks).not.toContain('Seseorang')
  })

  it('unduhan peta tanpa SR menyatakan titik dibuang', () => {
    const doc = buatPdfPeta({
      judul: 'Peta tampilan saat ini',
      fitur: [batasDesa, fiturPipa, fiturSr],
      sertakanSr: false,
      keterangan: 'Peta vektor skematik',
    })
    expect(Math.round(doc.internal.pageSize.getWidth())).toBe(297)
    expect(doc.output()).toContain('Titik SR tidak digambar')
  })
})

describe('dasbor publik kosong', () => {
  it('mengenali agregat tanpa sistem terverifikasi', () => {
    const rekap = {
      jumlah_sistem: 0,
      sr_terpasang: 0,
      sr_mengalir: 0,
      sistem_tanpa_data_sr: 0,
      jiwa_terlayani: 0,
      sistem_tanpa_data_jiwa: 0,
      berfungsi_baik: 0,
      berfungsi_sebagian: 0,
      tidak_berfungsi: 0,
      keberfungsian_belum_dinilai: 0,
    }
    expect(
      agregatPublikKosong({
        kabupaten: rekap,
        per_kecamatan: [],
        per_desa: [],
        per_sistem: [],
        jumlah_sistem_belum_terverifikasi: 3,
      }),
    ).toBe(true)
  })
})
