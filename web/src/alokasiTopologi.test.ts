import { describe, expect, it } from 'vitest'
import {
  alokasiMerata,
  alokasiSr,
  terapkanAlokasi,
  titikSrDariFitur,
  validasiTopologi,
} from './alokasiTopologi'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import type { PipeFeature } from './types'

function junction(id: string, lat: number, lng: number, demandLps = 0): NodeEditor {
  return { id, jenis: 'junction', lat, lng, elevasiM: 500, demandLps, headM: 0, tank: null }
}

function reservoir(id: string, lat: number, lng: number): NodeEditor {
  return { id, jenis: 'reservoir', lat, lng, elevasiM: 0, demandLps: 0, headM: 520, tank: null }
}

function pipa(
  id: string,
  dari: string,
  ke: string,
  ubah: Partial<LinkEditor> = {},
): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM: null,
    diameterMm: 100,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

describe('alokasiSr', () => {
  const model: ModelEditor = {
    nodes: [
      reservoir('R1', -6.82, 107.14),
      junction('J1', -6.82, 107.141),
      junction('J2', -6.82, 107.143, 0.2),
    ],
    links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2')],
  }

  it('menetapkan tiap SR ke junction terdekat saja, tanpa dobel', () => {
    // Dua SR dekat J1, satu SR di antara J1 dan J2 tetapi lebih dekat J2,
    // satu SR jauh di luar radius.
    const hasil = alokasiSr(
      model,
      [
        { lat: -6.82, lng: 107.1411 },
        { lat: -6.8201, lng: 107.141 },
        { lat: -6.82, lng: 107.1424 },
        { lat: -6.9, lng: 107.2 },
      ],
      100,
      0.005,
      'timpa',
    )
    expect(hasil.srTeralokasi).toBe(3)
    expect(hasil.srDiLuarRadius).toBe(1)
    const j1 = hasil.baris.find((b) => b.junctionId === 'J1')
    const j2 = hasil.baris.find((b) => b.junctionId === 'J2')
    expect(j1?.srTerhitung).toBe(2)
    expect(j1?.demandBaruLps).toBeCloseTo(0.01)
    expect(j2?.srTerhitung).toBe(1)
    expect(j2?.demandLamaLps).toBe(0.2)
    expect(j2?.demandBaruLps).toBeCloseTo(0.005)
    expect(hasil.totalBaruLps).toBeCloseTo(0.015)
  })

  it('mode hanya-nol tidak menimpa demand manual existing', () => {
    const hasil = alokasiSr(model, [{ lat: -6.82, lng: 107.1429 }], 100, 0.005, 'hanya-nol')
    const j2 = hasil.baris.find((b) => b.junctionId === 'J2')
    expect(j2?.srTerhitung).toBe(1)
    expect(j2?.demandBaruLps).toBe(0.2)
    expect(j2?.berubah).toBe(false)
  })

  it('radius membatasi SR yang ikut terhitung', () => {
    const hasil = alokasiSr(model, [{ lat: -6.82, lng: 107.1415 }], 10, 0.005, 'timpa')
    expect(hasil.srTeralokasi).toBe(0)
    expect(hasil.srDiLuarRadius).toBe(1)
  })
})

describe('alokasiMerata', () => {
  const model: ModelEditor = {
    nodes: [
      reservoir('R1', -6.82, 107.14),
      junction('J1', -6.82, 107.141),
      junction('J2', -6.82, 107.142, 0.3),
      junction('J3', -6.82, 107.143),
    ],
    links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2'), pipa('P3', 'J2', 'J3')],
  }

  it('mode timpa membagi total rata ke semua junction', () => {
    const hasil = alokasiMerata(model, 0.9, 'timpa')
    expect(hasil.baris.map((b) => b.demandBaruLps)).toEqual([0.3, 0.3, 0.3])
    expect(hasil.totalBaruLps).toBeCloseTo(0.9)
    expect(hasil.baris[0].srTerhitung).toBeNull()
  })

  it('mode hanya-nol membagi total hanya ke junction demand nol', () => {
    const hasil = alokasiMerata(model, 0.8, 'hanya-nol')
    expect(hasil.baris.map((b) => b.demandBaruLps)).toEqual([0.4, 0.3, 0.4])
    expect(hasil.totalBaruLps).toBeCloseTo(1.1)
  })

  it('terapkanAlokasi hanya mengubah demand junction pada baris', () => {
    const hasil = alokasiMerata(model, 0.9, 'timpa')
    const baru = terapkanAlokasi(model, hasil)
    expect(baru.nodes.find((n) => n.id === 'J2')?.demandLps).toBeCloseTo(0.3)
    expect(baru.nodes.find((n) => n.id === 'R1')?.headM).toBe(520)
    expect(baru.links).toBe(model.links)
    // Model lama tidak berubah.
    expect(model.nodes.find((n) => n.id === 'J1')?.demandLps).toBe(0)
  })
})

describe('titikSrDariFitur', () => {
  it('hanya mengambil fitur sr berbentuk titik', () => {
    const fitur = [
      {
        id: 1,
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [107.14, -6.82] },
        properties: { feature_type: 'sr' },
      },
      {
        id: 2,
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [107.15, -6.83] },
        properties: { feature_type: 'reservoir' },
      },
      {
        id: 3,
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[107.14, -6.82], [107.15, -6.83]] },
        properties: { feature_type: 'sr' },
      },
    ] as unknown as PipeFeature[]
    expect(titikSrDariFitur(fitur)).toEqual([{ lat: -6.82, lng: 107.14 }])
  })
})

describe('validasiTopologi', () => {
  it('model sehat tidak menghasilkan temuan parah atau peringatan', () => {
    const model: ModelEditor = {
      nodes: [reservoir('R1', -6.82, 107.14), junction('J1', -6.82, 107.141, 0.1)],
      links: [pipa('P1', 'R1', 'J1')],
    }
    const temuan = validasiTopologi(model)
    expect(temuan.filter((t) => t.tingkat !== 'info')).toEqual([])
  })

  it('melaporkan komponen tanpa sumber dan junction terisolasi', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.141, 0.1),
        junction('J2', -6.83, 107.15, 0.1),
        junction('J3', -6.83, 107.151, 0.1),
        junction('J4', -6.84, 107.16, 0.1),
      ],
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J2', 'J3')],
    }
    const temuan = validasiTopologi(model)
    const komponen = temuan.find((t) => t.jenis === 'komponen-tanpa-sumber')
    expect(komponen?.tingkat).toBe('parah')
    expect(komponen?.keterangan).toContain('J2')
    expect(komponen?.keterangan).toContain('J3')
    const terisolasi = temuan.find((t) => t.jenis === 'junction-terisolasi')
    expect(terisolasi?.judul).toContain('J4')
    // Urutan kelompok: parah sebelum peringatan sebelum info.
    const tingkat = temuan.map((t) => t.tingkat)
    expect(tingkat.indexOf('parah')).toBeLessThan(tingkat.indexOf('peringatan'))
  })

  it('melaporkan persilangan X dua pipa tanpa junction', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.142, 0.1),
        junction('J2', -6.819, 107.141, 0.1),
        junction('J3', -6.821, 107.141, 0.1),
      ],
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J2', 'J3')],
    }
    const temuan = validasiTopologi(model)
    const x = temuan.find((t) => t.jenis === 'persilangan-x')
    expect(x).toBeDefined()
    expect(x?.judul).toContain('P1')
    expect(x?.judul).toContain('P2')
    expect(x?.titik?.lat).toBeCloseTo(-6.82, 3)
    expect(x?.titik?.lng).toBeCloseTo(107.141, 3)
  })

  it('persilangan dengan junction di titik silang bukan temuan X', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.142, 0.1),
        junction('J2', -6.819, 107.141, 0.1),
        junction('J3', -6.821, 107.141, 0.1),
        junction('JX', -6.82, 107.141, 0.1),
      ],
      links: [
        pipa('P1', 'R1', 'JX'),
        pipa('P2', 'JX', 'J1'),
        pipa('P3', 'J2', 'JX'),
        pipa('P4', 'JX', 'J3'),
      ],
    }
    expect(validasiTopologi(model).some((t) => t.jenis === 'persilangan-x')).toBe(false)
  })

  it('melaporkan sambungan T ujung pipa menyentuh tengah pipa lain', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.142, 0.1),
        junction('J2', -6.82, 107.141, 0.1),
        junction('J3', -6.821, 107.141, 0.1),
      ],
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J2', 'J3')],
    }
    const temuan = validasiTopologi(model)
    const t = temuan.find((x) => x.jenis === 'sambungan-t')
    expect(t).toBeDefined()
    expect(t?.judul).toContain('J2')
    expect(t?.judul).toContain('P1')
    expect(temuan.some((x) => x.jenis === 'persilangan-x')).toBe(false)
  })

  it('melaporkan node bertumpuk, link yatim, dan diameter nol', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.141, 0.1),
        junction('J2', -6.82, 107.141, 0.1),
      ],
      links: [
        pipa('P1', 'R1', 'J1', { diameterMm: 0 }),
        pipa('P2', 'J1', 'J2'),
        pipa('P3', 'J1', 'HILANG'),
      ],
    }
    const temuan = validasiTopologi(model)
    expect(temuan.some((t) => t.jenis === 'node-bertumpuk')).toBe(true)
    const yatim = temuan.find((t) => t.jenis === 'link-yatim')
    expect(yatim?.tingkat).toBe('parah')
    expect(yatim?.keterangan).toContain('HILANG')
    expect(temuan.some((t) => t.jenis === 'diameter-kosong' && t.judul.includes('P1'))).toBe(true)
    // P2 menghubungkan node bertumpuk: panjang geometri nol.
    expect(temuan.some((t) => t.jenis === 'panjang-kosong' && t.judul.includes('P2'))).toBe(true)
  })

  it('ujung menggantung demand nol adalah info, bukan peringatan', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        junction('J1', -6.82, 107.141, 0.1),
        junction('J2', -6.82, 107.142, 0),
      ],
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2')],
    }
    const temuan = validasiTopologi(model)
    const ujung = temuan.find((t) => t.jenis === 'ujung-menggantung')
    expect(ujung?.tingkat).toBe('info')
    expect(ujung?.keterangan).toContain('ujung jaringan')
  })

  it('elevasi junction nol dilaporkan sebagai info', () => {
    const model: ModelEditor = {
      nodes: [
        reservoir('R1', -6.82, 107.14),
        { ...junction('J1', -6.82, 107.141, 0.1), elevasiM: 0 },
      ],
      links: [pipa('P1', 'R1', 'J1')],
    }
    const temuan = validasiTopologi(model)
    expect(temuan.some((t) => t.jenis === 'elevasi-kosong' && t.tingkat === 'info')).toBe(true)
  })
})
