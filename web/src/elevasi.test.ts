import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ambilElevasi, bersihkanCacheElevasi, petakanElevasi, urlElevasi } from './elevasi'

function responsJson(isi: unknown, ok = true, status = 200): Response {
  return { ok, status, json: async () => isi } as Response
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

describe('ambilElevasi', () => {
  it('meminta banyak titik sekaligus dan memetakan urutannya', async () => {
    const fetchFn = vi.fn(async (url: string) => {
      expect(url).toContain('api.open-meteo.com/v1/elevation')
      expect(url).toContain('latitude=-6.820000,-6.830000')
      return responsJson({ elevation: [612.3, 640.1] })
    })
    const hasil = await ambilElevasi(
      [
        { lat: -6.82, lng: 107.14 },
        { lat: -6.83, lng: 107.15 },
      ],
      { fetchFn: fetchFn as typeof fetch },
    )
    expect(hasil).toEqual([612.3, 640.1])
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('memecah permintaan per 100 koordinat', async () => {
    const titik = Array.from({ length: 250 }, (_, i) => ({ lat: -6.8 - i * 0.001, lng: 107.14 }))
    const ukuranBatch: number[] = []
    const fetchFn = vi.fn(async (url: string) => {
      const jumlah = new URL(url).searchParams.get('latitude')!.split(',').length
      ukuranBatch.push(jumlah)
      return responsJson({ elevation: Array.from({ length: jumlah }, () => 600) })
    })
    const hasil = await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })
    expect(ukuranBatch).toEqual([100, 100, 50])
    expect(hasil).toHaveLength(250)
    expect(hasil.every((v) => v === 600)).toBe(true)
  })

  it('titik yang sama hanya diminta sekali dan hasil cache tidak diminta lagi', async () => {
    const fetchFn = vi.fn(async () => responsJson({ elevation: [612.3] }))
    const titik = [
      { lat: -6.82, lng: 107.14 },
      { lat: -6.82, lng: 107.14 },
    ]
    expect(await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })).toEqual([612.3, 612.3])
    expect(await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })).toEqual([612.3, 612.3])
    expect(fetchFn).toHaveBeenCalledTimes(1)
  })

  it('kegagalan satu batch tidak menggagalkan batch lain', async () => {
    let panggilan = 0
    const fetchFn = vi.fn(async (url: string) => {
      panggilan++
      if (panggilan === 1) throw new Error('jaringan putus')
      const jumlah = new URL(url).searchParams.get('latitude')!.split(',').length
      return responsJson({ elevation: Array.from({ length: jumlah }, () => 700) })
    })
    const titik = Array.from({ length: 150 }, (_, i) => ({ lat: -6.8 - i * 0.001, lng: 107.14 }))
    const hasil = await ambilElevasi(titik, { fetchFn: fetchFn as typeof fetch })
    expect(hasil.slice(0, 100).every((v) => v === null)).toBe(true)
    expect(hasil.slice(100).every((v) => v === 700)).toBe(true)
  })

  it('HTTP galat dan koordinat tidak wajar menjadi null', async () => {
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

  it('timeout batch menjadi null, bukan menggantung', async () => {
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
