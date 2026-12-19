import { describe, expect, it, vi } from 'vitest'
import { fetchMetadataCitra, labelInfoCitra, petakanMetadataCitra, urlMetadataCitra } from './citraEsri'

const BBOX = { west: 107.0, south: -6.9, east: 107.28, north: -6.74 }

/** Fixture bentuk respons identify World Imagery (lapisan sitasi). */
const FIXTURE = {
  results: [
    {
      layerId: 1,
      layerName: 'Low Resolution 15m Imagery',
      attributes: {
        NICE_NAME: 'TerraColor NextGen',
        NICE_DESC: 'Earthstar Geographics',
        SRC_DATE: 20230615,
        SRC_DATE2: Date.UTC(2023, 5, 15),
        SRC_RES: 15,
      },
    },
    {
      layerId: 2,
      layerName: 'High Resolution 60cm Imagery',
      attributes: {
        NICE_NAME: 'WorldView-3',
        NICE_DESC: 'Maxar',
        SRC_DATE: 20240312,
        SRC_DATE2: Date.UTC(2024, 2, 12),
        SRC_RES: 0.5,
      },
    },
  ],
}

describe('metadata citra Esri', () => {
  it('memilih hasil paling rinci dan memetakan tanggal, sumber, resolusi', () => {
    const info = petakanMetadataCitra(FIXTURE)
    expect(info?.sumber).toBe('Maxar')
    expect(info?.resolusiM).toBe(0.5)
    expect(info?.tanggal?.toISOString()).toBe('2024-03-12T00:00:00.000Z')
    expect(labelInfoCitra(info)).toBe(
      'Citra Esri di titik tengah: diambil 12 Maret 2024 · Maxar · resolusi 0,5 m',
    )
  })

  it('tanggal dari SRC_DATE YYYYMMDD bila SRC_DATE2 tidak ada', () => {
    const info = petakanMetadataCitra({
      results: [{ attributes: { NICE_DESC: 'Airbus', SRC_DATE: 20221103, SRC_RES: 1 } }],
    })
    expect(info?.tanggal?.toISOString()).toBe('2022-11-03T00:00:00.000Z')
  })

  it('nilai 99999 berarti metadata tidak tersedia, bukan tanggal karangan', () => {
    const info = petakanMetadataCitra({
      results: [{ attributes: { NICE_DESC: '99999', SRC_DATE: 99999, SRC_DATE2: 99999, SRC_RES: 99999 } }],
    })
    expect(info).toBeNull()
    expect(labelInfoCitra(info)).toContain('tidak tersedia')
  })

  it('respons kosong atau bentuk salah menjadi null', () => {
    expect(petakanMetadataCitra({ results: [] })).toBeNull()
    expect(petakanMetadataCitra({})).toBeNull()
    expect(petakanMetadataCitra(null)).toBeNull()
    expect(petakanMetadataCitra({ error: { code: 400 } })).toBeNull()
  })

  it('sumber tanpa tanggal tetap jujur', () => {
    const info = petakanMetadataCitra({
      results: [{ attributes: { NICE_NAME: 'Vivid Advanced', SRC_RES: 0.5 } }],
    })
    expect(labelInfoCitra(info)).toBe(
      'Citra Esri di titik tengah: tanggal tidak tersedia · Vivid Advanced · resolusi 0,5 m',
    )
  })

  it('url identify memuat titik tengah dan extent tampilan', () => {
    const url = urlMetadataCitra(-6.82, 107.14, BBOX)
    expect(url).toContain('World_Imagery/MapServer/identify')
    expect(url).toContain('geometry=107.14%2C-6.82')
    expect(url).toContain('mapExtent=107%2C-6.9%2C107.28%2C-6.74')
    expect(url).toContain('f=json')
  })

  it('fetch gagal menjadi null, bukan melempar', async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error('CORS/jaringan')
    })
    expect(await fetchMetadataCitra(BBOX, { fetchFn: fetchFn as typeof fetch })).toBeNull()
    const httpGalat = vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }) as Response)
    expect(await fetchMetadataCitra(BBOX, { fetchFn: httpGalat as typeof fetch })).toBeNull()
  })
})
