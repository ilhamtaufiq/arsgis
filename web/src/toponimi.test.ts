import { describe, expect, it } from 'vitest'
import {
  ATRIBUSI_TOPONIMI,
  adaKampungPersis,
  batasLabelKampung,
  cariKampung,
  kampungDiBbox,
  kampungDiDesa,
  keteranganKampung,
  parseToponimi,
  ZOOM_LABEL_KAMPUNG,
  ZOOM_LABEL_KAMPUNG_SATELIT,
  type DesaToponimi,
} from './toponimi'

const dataset = parseToponimi({
  sumber: 'uji',
  edisiData: '2022-12-31',
  desa: [
    {
      kodeBPS: '3203010001',
      nama: 'Pamoyanan',
      kecamatan: 'Cibinong',
      kampung: [
        ['Babakan', 107.178, -7.309],
        ['Ciayunan', 107.173, -7.294],
      ],
    },
    {
      kodeBPS: '3203020001',
      nama: 'Sukamaju',
      kecamatan: 'Cidaun',
      kampung: [['Babakan', 107.4, -7.4]],
    },
    {
      kodeBPS: '3203030001',
      nama: 'Sukamaju',
      kecamatan: 'Cibinong',
      kampung: [],
    },
  ],
})

describe('toponimi kampung RBI', () => {
  it('mengurai dataset dan membawa desa/kecamatan ke tiap kampung', () => {
    expect(dataset).toHaveLength(3)
    expect(dataset[0].kampung[0]).toEqual({
      nama: 'Babakan',
      lon: 107.178,
      lat: -7.309,
      desa: 'Pamoyanan',
      kecamatan: 'Cibinong',
    })
    expect(ATRIBUSI_TOPONIMI).toContain('Badan Informasi Geospasial (BIG)')
    expect(ATRIBUSI_TOPONIMI).toContain('Lapak GIS')
    expect(ATRIBUSI_TOPONIMI).toContain('2022')
  })

  it('pilihan dusun mengikuti desa dan kecamatan, desa kosong jujur kosong', () => {
    expect(kampungDiDesa(dataset, 'Pamoyanan', 'Cibinong').map((k) => k.nama)).toEqual([
      'Babakan',
      'Ciayunan',
    ])
    // Nama desa sama di kecamatan berbeda tidak tertukar.
    expect(kampungDiDesa(dataset, 'Sukamaju', 'Cibinong')).toEqual([])
    expect(kampungDiDesa(dataset, 'Sukamaju', 'Cidaun')).toHaveLength(1)
    expect(kampungDiDesa(dataset, 'Tidak Ada', 'Cibinong')).toEqual([])
  })

  it('pencarian kampung menemukan titiknya, persis didahulukan', () => {
    const hasil = cariKampung(dataset, 'babakan')
    expect(hasil.map((k) => `${k.nama}/${k.desa}`)).toEqual([
      'Babakan/Pamoyanan',
      'Babakan/Sukamaju',
    ])
    expect(cariKampung(dataset, 'ciay')).toHaveLength(1)
    expect(cariKampung(dataset, 'x')).toEqual([])
    expect(cariKampung(dataset, 'tidakada')).toEqual([])
  })

  it('label kampung hanya pada zoom dekat dan di dalam bbox', () => {
    const bbox = { west: 107.1, south: -7.35, east: 107.25, north: -7.25 }
    expect(kampungDiBbox(dataset, bbox, ZOOM_LABEL_KAMPUNG - 1)).toEqual([])
    expect(kampungDiBbox(dataset, bbox, ZOOM_LABEL_KAMPUNG).map((k) => k.nama).sort()).toEqual([
      'Babakan',
      'Ciayunan',
    ])
  })

  it('batas label naik menurut zoom dan separuh di satelit', () => {
    expect(batasLabelKampung(13, 'peta')).toBe(0)
    expect(batasLabelKampung(14, 'peta')).toBe(36)
    expect(batasLabelKampung(15, 'peta')).toBe(56)
    expect(batasLabelKampung(16, 'peta')).toBe(80)
    expect(batasLabelKampung(17, 'peta')).toBe(110)
    // Satelit: label Esri sudah ada, mulai lebih dekat dan lebih sedikit.
    expect(batasLabelKampung(ZOOM_LABEL_KAMPUNG, 'satelit-esri')).toBe(0)
    expect(batasLabelKampung(ZOOM_LABEL_KAMPUNG_SATELIT, 'satelit-esri')).toBe(28)
    expect(batasLabelKampung(17, 'satelit-esri')).toBe(55)
  })

  it('declutter: label rapat tidak bertumpuk dan tersebar, bukan 120 pertama', () => {
    // 200 kampung rapat di kotak kecil sekitar Kota Cianjur, zoom 15.
    const rapat: DesaToponimi[] = [
      {
        kodeBPS: null,
        nama: 'Bojongherang',
        kecamatan: 'Cianjur',
        kampung: Array.from({ length: 200 }, (_, i) => ({
          nama: `Kampung ${i}`,
          lon: 107.13 + (i % 20) * 0.0006,
          lat: -6.83 + Math.floor(i / 20) * 0.0006,
          desa: 'Bojongherang',
          kecamatan: 'Cianjur',
        })),
      },
    ]
    const bbox = { west: 107.12, south: -6.84, east: 107.15, north: -6.82 }
    const label = kampungDiBbox(rapat, bbox, 15, { lebarPx: 1280, tinggiPx: 800 })
    expect(label.length).toBeLessThanOrEqual(batasLabelKampung(15, 'peta'))
    expect(label.length).toBeGreaterThan(5)
    // Tidak ada dua label yang kotaknya bertumpuk (taksiran sama seperti kode).
    const kotak = label.map((k) => {
      const x = ((k.lon - bbox.west) / (bbox.east - bbox.west)) * 1280
      const y = ((bbox.north - k.lat) / (bbox.north - bbox.south)) * 800
      const lebar = Math.min(170, 14 + k.nama.length * 5.6)
      return { kiri: x - lebar / 2 - 3, kanan: x + lebar / 2 + 3, atas: y - 9.5, bawah: y + 9.5 }
    })
    for (let i = 0; i < kotak.length; i++) {
      for (let j = i + 1; j < kotak.length; j++) {
        const a = kotak[i]
        const b = kotak[j]
        expect(a.kiri < b.kanan && a.kanan > b.kiri && a.atas < b.bawah && a.bawah > b.atas).toBe(false)
      }
    }
    // Tersebar: label tidak menumpuk di satu sudut saja.
    const lons = label.map((k) => k.lon)
    expect(Math.max(...lons) - Math.min(...lons)).toBeGreaterThan(0.006)
    // Satelit lebih sedikit dari peta jalan pada area yang sama.
    const satelit = kampungDiBbox(rapat, bbox, 15, { petaDasar: 'satelit-esri', lebarPx: 1280, tinggiPx: 800 })
    expect(satelit.length).toBeLessThanOrEqual(batasLabelKampung(15, 'satelit-esri'))
    expect(satelit.length).toBeLessThan(label.length)
  })

  it('label nama tempat kegiatan kalah prioritas dari nama permukiman', () => {
    const campuran: DesaToponimi[] = [
      {
        kodeBPS: null,
        nama: 'Bojongherang',
        kecamatan: 'Cianjur',
        kampung: [
          { nama: 'Dealer Honda', lon: 107.14, lat: -6.82, desa: 'Bojongherang', kecamatan: 'Cianjur' },
          { nama: 'Panembong', lon: 107.1402, lat: -6.8202, desa: 'Bojongherang', kecamatan: 'Cianjur' },
        ],
      },
    ]
    const bbox = { west: 107.13, south: -6.83, east: 107.15, north: -6.81 }
    const label = kampungDiBbox(campuran, bbox, 15, { lebarPx: 800, tinggiPx: 600 })
    expect(label.map((k) => k.nama)).toEqual(['Panembong'])
  })

  it('keterangan pencarian kampung membedakan nama yang sama', () => {
    const kandang = cariKampung(
      parseToponimi({
        sumber: 'uji',
        edisiData: '2022-12-31',
        desa: [
          { kodeBPS: null, nama: 'Sindangasih', kecamatan: 'Karangtengah', kampung: [['Kandang Sapi', 107.2, -6.85]] },
          { kodeBPS: null, nama: 'Cisarandi', kecamatan: 'Warungkondang', kampung: [['Kandang Sapi', 107.05, -6.9]] },
        ],
      }),
      'kandang sapi',
    )
    expect(kandang.map(keteranganKampung)).toEqual([
      'Desa Cisarandi · Kec. Warungkondang',
      'Desa Sindangasih · Kec. Karangtengah',
    ])
    expect(adaKampungPersis(kandang, 'kandang sapi')).toBe(true)
    expect(adaKampungPersis(kandang, 'kandang')).toBe(true)
    expect(adaKampungPersis(kandang, 'sapi')).toBe(false)
  })
})
