import { describe, expect, it } from 'vitest'
import {
  ATRIBUSI_TOPONIMI,
  cariKampung,
  kampungDiBbox,
  kampungDiDesa,
  parseToponimi,
  ZOOM_LABEL_KAMPUNG,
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
    expect(kampungDiBbox(dataset, bbox, ZOOM_LABEL_KAMPUNG).map((k) => k.nama)).toEqual([
      'Babakan',
      'Ciayunan',
    ])
  })
})
