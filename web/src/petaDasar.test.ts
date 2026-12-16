import { describe, expect, it } from 'vitest'
import {
  ATRIBUSI_ESRI,
  ATRIBUSI_PMTILES,
  ATRIBUSI_SENTINEL,
  BASEMAP_PMTILES_URL,
  KUNCI_LAPISAN_REFERENSI,
  KUNCI_PETA_DASAR,
  LABEL_ESRI_URL,
  SATELIT_ESRI_URL,
  SATELIT_SENTINEL_URL,
  bacaLapisanReferensi,
  bacaPilihanPetaDasar,
  bboxTerlaluLebar,
  jenisFiturReferensi,
  lapisanPetaDasar,
  simpanLapisanReferensi,
  simpanPilihanPetaDasar,
} from './petaDasar'

function penyimpananPalsu(awal: Record<string, string> = {}) {
  const isi = new Map(Object.entries(awal))
  return {
    getItem: (k: string) => isi.get(k) ?? null,
    setItem: (k: string, v: string) => void isi.set(k, v),
    isi,
  }
}

describe('pilihan peta dasar tersimpan', () => {
  it('default peta bila belum ada pilihan', () => {
    expect(bacaPilihanPetaDasar(penyimpananPalsu())).toBe('peta')
    expect(bacaPilihanPetaDasar(null)).toBe('peta')
  })

  it('membaca ketiga nilai yang valid', () => {
    for (const nilai of ['peta', 'satelit-esri', 'satelit-sentinel']) {
      expect(bacaPilihanPetaDasar(penyimpananPalsu({ [KUNCI_PETA_DASAR]: nilai }))).toBe(nilai)
    }
  })

  it('nilai tidak valid jatuh ke peta', () => {
    expect(bacaPilihanPetaDasar(penyimpananPalsu({ [KUNCI_PETA_DASAR]: 'satelit-google' }))).toBe('peta')
    expect(bacaPilihanPetaDasar(penyimpananPalsu({ [KUNCI_PETA_DASAR]: '' }))).toBe('peta')
  })

  it('menyimpan lalu membaca kembali', () => {
    const s = penyimpananPalsu()
    simpanPilihanPetaDasar('satelit-sentinel', s)
    expect(s.isi.get(KUNCI_PETA_DASAR)).toBe('satelit-sentinel')
    expect(bacaPilihanPetaDasar(s)).toBe('satelit-sentinel')
  })

  it('penyimpanan yang melempar galat tidak menghalangi', () => {
    const rusak = {
      getItem: () => {
        throw new Error('diblokir')
      },
      setItem: () => {
        throw new Error('penuh')
      },
    }
    expect(bacaPilihanPetaDasar(rusak)).toBe('peta')
    expect(() => simpanPilihanPetaDasar('satelit-esri', rusak)).not.toThrow()
  })
})

describe('konfigurasi lapisan peta dasar', () => {
  it('peta memakai PMTiles server sendiri dengan atribusi OSM/Protomaps', () => {
    expect(lapisanPetaDasar('peta')).toEqual([
      { jenis: 'pmtiles', url: BASEMAP_PMTILES_URL, atribusi: ATRIBUSI_PMTILES, zoomAsliMaks: 15 },
    ])
    expect(BASEMAP_PMTILES_URL).toBe('/basemap/basemap-cianjur.pmtiles')
  })

  it('satelit Esri: World Imagery + label referensi, atribusi Esri, zoom asli 19', () => {
    const lapisan = lapisanPetaDasar('satelit-esri')
    expect(lapisan).toHaveLength(2)
    expect(lapisan[0]).toEqual({ jenis: 'xyz', url: SATELIT_ESRI_URL, atribusi: ATRIBUSI_ESRI, zoomAsliMaks: 19 })
    expect(lapisan[1]).toEqual({
      jenis: 'xyz',
      url: LABEL_ESRI_URL,
      atribusi: ATRIBUSI_ESRI,
      zoomAsliMaks: 19,
      label: true,
    })
    expect(SATELIT_ESRI_URL).toContain('World_Imagery/MapServer/tile/{z}/{y}/{x}')
    expect(ATRIBUSI_ESRI).toContain('Esri, Maxar, Earthstar Geographics')
  })

  it('satelit Sentinel-2: EOX cloudless 2024, atribusi EOX, zoom asli 14, label Esri di atasnya', () => {
    const lapisan = lapisanPetaDasar('satelit-sentinel')
    expect(lapisan[0]).toEqual({
      jenis: 'xyz',
      url: SATELIT_SENTINEL_URL,
      atribusi: ATRIBUSI_SENTINEL,
      zoomAsliMaks: 14,
    })
    expect(SATELIT_SENTINEL_URL).toContain('s2cloudless-2024_3857')
    expect(ATRIBUSI_SENTINEL).toContain('EOX IT Services GmbH')
    expect(ATRIBUSI_SENTINEL).toContain('Copernicus Sentinel data 2024')
    expect(lapisan[1].url).toBe(LABEL_ESRI_URL)
    expect(lapisan[1].label).toBe(true)
  })
})

describe('lapisan referensi simulasi', () => {
  it('default keduanya tampil', () => {
    expect(bacaLapisanReferensi(penyimpananPalsu())).toEqual({ batasDesa: true, asetExisting: true })
    expect(bacaLapisanReferensi(null)).toEqual({ batasDesa: true, asetExisting: true })
  })

  it('membaca toggle tersimpan dan mengabaikan nilai rusak', () => {
    const s = penyimpananPalsu()
    simpanLapisanReferensi({ batasDesa: false, asetExisting: true }, s)
    expect(bacaLapisanReferensi(s)).toEqual({ batasDesa: false, asetExisting: true })
    expect(bacaLapisanReferensi(penyimpananPalsu({ [KUNCI_LAPISAN_REFERENSI]: 'bukan json' }))).toEqual({
      batasDesa: true,
      asetExisting: true,
    })
    expect(
      bacaLapisanReferensi(penyimpananPalsu({ [KUNCI_LAPISAN_REFERENSI]: '{"batasDesa":"ya"}' })),
    ).toEqual({ batasDesa: true, asetExisting: true })
  })

  it('sr hanya diminta untuk peran pembaca data pelanggan', () => {
    expect(jenisFiturReferensi(true)).toContain('sr')
    expect(jenisFiturReferensi(false)).not.toContain('sr')
    expect(jenisFiturReferensi(false)).toContain('pipa')
    expect(jenisFiturReferensi(true)).toHaveLength(jenisFiturReferensi(false).length + 1)
  })

  it('bbox lebih lebar dari batas backend terdeteksi', () => {
    expect(bboxTerlaluLebar(null)).toBe(false)
    expect(bboxTerlaluLebar({ west: 107, south: -7, east: 107.5, north: -6.5 })).toBe(false)
    expect(bboxTerlaluLebar({ west: 106, south: -7, east: 108.5, north: -6.5 })).toBe(true)
    expect(bboxTerlaluLebar({ west: 107, south: -8, east: 107.5, north: -5.5 })).toBe(true)
  })
})
