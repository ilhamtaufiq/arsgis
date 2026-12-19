import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ambilElevasi,
  ambilElevasiSumber,
  bersihkanCacheElevasi,
  labelSumberElevasi,
  petakanElevasi,
  petakanElevasiDemnas,
  urlElevasi,
} from './elevasi'

function responsJson(isi: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => isi } as Response
}

/** Jumlah titik pada permintaan DEMNAS (body JSON) atau Open-Meteo (query). */
function jumlahTitik(url: string, init?: RequestInit): number {
  if (url.startsWith('/api/v1/elevasi')) {
    return (JSON.parse(String(init?.body)) as { titik: unknown[] }).titik.length
  }
  return new URL(url).searchParams.get('latitude')!.split(',').length
}

beforeEach(() => {
  bersihkanCacheElevasi()
})

describe('petakanElevasi', () => {
  it('memetakan elevasi per titik dan membulatkan satu desimal', () => {
    expect(petakanElevasi({ elevation: [612.34, 700] }, 2)).toEqual([612.3, 700])
  })

  it('jumlah tidak sama atau bentuk salah menjadi null semua', () => {
    expect(petakanElevasi({ elevation: [612] }, 2)).toEqual([null, null])
    expect(petakanElevasi({}, 1)).toEqual([null])
    expect(petakanElevasi(null, 1)).toEqual([null])
    expect(petakanElevasi({ elevation: '612' }, 1)).toEqual([null])
  })

  it('nilai tidak wajar menjadi null titik itu saja', () => {
    expect(petakanElevasi({ elevation: [612, 'x', Number.NaN, 99999, -600] }, 5)).toEqual([
      612,
      null,
      null,
      null,
      null,
    ])
  })
})

describe('petakanElevasiDemnas', () => {
  it('memetakan nilai dan sumber demnas, titik kosong menjadi null', () => {
    expect(
      petakanElevasiDemnas(
        {
          data: [
            { elevasi: 454.74, sumber: 'demnas' },
            { elevasi: null, sumber: null },
          ],
        },
        2,
      ),
    ).toEqual([
      { nilai: 454.7, sumber: 'demnas' },
      { nilai: null, sumber: null },
    ])
  })

  it('bentuk salah atau sumber tidak dikenal menjadi null', () => {
    expect(petakanElevasiDemnas({}, 1)).toEqual([{ nilai: null, sumber: null }])
    expect(petakanElevasiDemnas({ data: [{ elevasi: 10, sumber: 'lain' }] }, 1)).toEqual([
      { nilai: null, sumber: null },
    ])
    expect(petakanElevasiDemnas(null, 2)).toHaveLength(2)
  })

  it('label sumber jujur per sumber', () => {
    expect(labelSumberElevasi('demnas')).toContain('DEMNAS BIG')
    expect(labelSumberElevasi('copernicus')).toContain('Copernicus')
  })
})

describe('ambilElevasiSumber', () => {
  it('DEMNAS sumber utama: backend diminta lebih dulu, tanpa Open-Meteo', async () => {
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe('/api/v1/elevasi')
      expect(init?.method).toBe('POST')
      const body = JSON.parse(String(init?.body)) as { titik: { lat: number; lng: number }[] }
      expect(body.titik).toEqual([
        { lat: -6.82, lng: 107.14 },
        { lat: -6.83, lng: 107.15 },
      ])
      return responsJson({
        data: [
          { elevasi: 454.7, sumber: 'demnas' },
          { elevasi: 460.1, sumber: 'demnas' },
        ],
      })
    })
    const hasil = await ambilElevasiSumber(
      [
        { lat: -6.82, lng: 107.14 },
        { lat: -6.83, lng: 107.15 },
      ],
      { fetchFn: fetchFn as typeof fetch },
    )
    expect(hasil).toEqual([
      { nilai: 454.7, sumber: 'demnas' },
      { nilai: 460.1, sumber: 'demnas' },
    ])
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('titik kosong dari DEMNAS diisi cadangan Copernicus', async () => {
    const urlDiminta: string[] = []
    const fetchFn = vi.fn(async (url: string) => {
      urlDiminta.push(url)
      if (url.startsWith('/api/')) {
        return responsJson({
          data: [
            { elevasi: 454.7, sumber: 'demnas' },
            { elevasi: null, sumber: null },
          ],
        })
      }
      expect(url).toContain('api.open-meteo.com/v1/elevation')
      expect(url).toContain('latitude=-6.830000')
      return responsJson({ elevation: [640.1] })
    })
    const hasil = await ambilElevasiSumber(
      [
        { lat: -6.82, lng: 107.14 },
        { lat: -6.83, lng: 107.15 },
      ],
      { fetchFn: fetchFn as typeof fetch },
    )
    expect(hasil).toEqual([
      { nilai: 454.7, sumber: 'demnas' },
      { nilai: 640.1, sumber: 'copernicus' },
    ])
    expect(urlDiminta).toHaveLength(2)
  })

  it('backend gagal: semua titik lanjut ke cadangan', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      if (url.startsWith('/api/')) throw new Error('backend tidak terjangkau')
      return responsJson({ elevation: [612.3] })
    })
    const hasil = await ambilElevasiSumber([{ lat: -6.82, lng: 107.14 }], {
      fetchFn: fetchFn as typeof fetch,
    })
    expect(hasil).toEqual([{ nilai: 612.3, sumber: 'copernicus' }])
  })

  it('cadangan dipecah per 100 koordinat', async () => {
    const titik = Array.from({ length: 250 }, (_, i) => ({ lat: -6.8 - i * 0.001, lng: 107.14 }))
    const ukuranCadangan: number[] = []
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      const jumlah = jumlahTitik(url, init)
      if (url.startsWith('/api/')) {
        return responsJson({
          data: Array.from({ length: jumlah }, () => ({ elevasi: null, sumber: null })),
        })
      }
      ukuranCadangan.push(jumlah)
      return responsJson({ elevation: Array.from({ length: jumlah }, () => 600) })
    })
    const hasil = await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })
    expect(ukuranCadangan).toEqual([100, 100, 50])
    expect(hasil).toHaveLength(250)
    expect(hasil.every((v) => v === 600)).toBe(true)
  })

  it('titik yang sama hanya diminta sekali dan hasil cache tidak diminta lagi', async () => {
    const fetchFn = vi.fn(async () =>
      responsJson({ data: [{ elevasi: 454.7, sumber: 'demnas' }] }),
    )
    const titik = [
      { lat: -6.82, lng: 107.14 },
      { lat: -6.82, lng: 107.14 },
    ]
    expect(await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })).toEqual([454.7, 454.7])
    expect(await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })).toEqual([454.7, 454.7])
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('kegagalan satu batch cadangan tidak menggagalkan batch lain', async () => {
    let panggilanCadangan = 0
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      const jumlah = jumlahTitik(url, init)
      if (url.startsWith('/api/')) {
        return responsJson({
          data: Array.from({ length: jumlah }, () => ({ elevasi: null, sumber: null })),
        })
      }
      panggilanCadangan++
      if (panggilanCadangan === 1) throw new Error('jaringan putus')
      return responsJson({ elevation: Array.from({ length: jumlah }, () => 700) })
    })
    const titik = Array.from({ length: 150 }, (_, i) => ({ lat: -6.8 - i * 0.001, lng: 107.14 }))
    const hasil = await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })
    expect(hasil.slice(0, 100).every((v) => v === null)).toBe(true)
    expect(hasil.slice(100).every((v) => v === 700)).toBe(true)
  })

  it('HTTP galat di kedua sumber dan koordinat tidak wajar menjadi null', async () => {
    const fetchFn = vi.fn(async () => responsJson({}, false, 429))
    const hasil = await ambilElevasi(
      [
        { lat: -6.82, lng: 107.14 },
        { lat: 999, lng: 107.14 },
      ],
      { fetchFn: fetchFn as typeof fetch },
    )
    expect(hasil).toEqual([null, null])
  })

  it('timeout menjadi null, bukan menggantung', async () => {
    const fetchFn = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    const hasil = await ambilElevasi([{ lat: -6.82, lng: 107.14 }], {
      fetchFn: fetchFn as typeof fetch,
      batasWaktuMs: 10,
    })
    expect(hasil).toEqual([null])
  })

  it('urlElevasi hanya memuat koordinat', () => {
    expect(urlElevasi([{ lat: -6.82, lng: 107.14 }])).toBe(
      'https://api.open-meteo.com/v1/elevation?latitude=-6.820000&longitude=107.140000',
    )
  })
})
