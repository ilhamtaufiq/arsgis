import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import {
  HARGA_SATUAN_ASUMSI,
  biayaPerKenaikanTekanan,
  estimasiBiayaVarian,
  formatRupiah,
  formatRupiahRingkas,
  kenaikanTekananTerendahM,
  parseHargaSatuan,
  urutkanRekomendasi,
  type EstimasiBiaya,
  type HargaSatuan,
} from './estimasiBiaya'
import { sisipPrv } from './rekomendasi'

function node(id: string, jenis: NodeEditor['jenis'], ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis,
    lat: -6.82,
    lng: 107.14,
    elevasiM: 0,
    demandLps: jenis === 'junction' ? 1 : 0,
    headM: jenis === 'reservoir' ? 30 : 0,
    tank: null,
    ...ubah,
  }
}

function pipa(id: string, dari: string, ke: string, ubah: Partial<LinkEditor> = {}): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM: 1000,
    diameterMm: 50,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

const modelAwal: ModelEditor = {
  nodes: [node('R1', 'reservoir'), node('J1', 'junction', { lng: 107.15 }), node('J2', 'junction', { lng: 107.16 })],
  links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2', { panjangManualM: 500, diameterMm: 90 })],
}

function ubahLink(model: ModelEditor, id: string, ubah: Partial<LinkEditor>): ModelEditor {
  return { nodes: model.nodes, links: model.links.map((l) => (l.id === id ? { ...l, ...ubah } : l)) }
}

describe('formatRupiah', () => {
  it('memakai pemisah ribuan titik dan membulatkan', () => {
    expect(formatRupiah(1_234_567)).toBe('Rp1.234.567')
    expect(formatRupiah(85_000)).toBe('Rp85.000')
    expect(formatRupiah(999.6)).toBe('Rp1.000')
    expect(formatRupiah(0)).toBe('Rp0')
  })

  it('meringkas juta/miliar hanya untuk angka besar', () => {
    expect(formatRupiahRingkas(9_999_999)).toBe('Rp9.999.999')
    expect(formatRupiahRingkas(125_400_000)).toBe('Rp125,4 juta')
    expect(formatRupiahRingkas(15_000_000)).toBe('Rp15 juta')
    expect(formatRupiahRingkas(1_250_000_000)).toBe('Rp1,3 miliar')
  })
})

describe('parseHargaSatuan', () => {
  it('kosong atau rusak kembali ke asumsi contoh', () => {
    expect(parseHargaSatuan(null)).toEqual(HARGA_SATUAN_ASUMSI)
    expect(parseHargaSatuan('{rusak')).toEqual(HARGA_SATUAN_ASUMSI)
    expect(parseHargaSatuan('"teks"')).toEqual(HARGA_SATUAN_ASUMSI)
  })

  it('mempertahankan nilai pengguna dan null belum diisi, menolak nilai buruk per komponen', () => {
    const harga = parseHargaSatuan(
      JSON.stringify({
        pipaPerMeter: { '63': 200_000, '90': null, '110': -5, '999': 1 },
        prvPerUnit: 20_000_000,
        headReservoirPerMeter: 'mahal',
        pompaPerUnit: null,
      }),
    )
    expect(harga.pipaPerMeter[63]).toBe(200_000)
    expect(harga.pipaPerMeter[90]).toBeNull()
    expect(harga.pipaPerMeter[110]).toBe(HARGA_SATUAN_ASUMSI.pipaPerMeter[110])
    expect(harga.pipaPerMeter[50]).toBe(HARGA_SATUAN_ASUMSI.pipaPerMeter[50])
    expect(harga.prvPerUnit).toBe(20_000_000)
    expect(harga.headReservoirPerMeter).toBe(HARGA_SATUAN_ASUMSI.headReservoirPerMeter)
    expect(harga.pompaPerUnit).toBeNull()
  })
})

describe('estimasiBiayaVarian', () => {
  it('pipa naik diameter: panjang kali harga diameter baru terpasang', () => {
    const varian = ubahLink(modelAwal, 'P1', { diameterMm: 63 })
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.lengkap).toBe(true)
    expect(e.belumTermasuk).toEqual([])
    expect(e.total).toBe(1000 * 175_000)
    expect(e.baris[0].rincian).toContain('1000 m × Rp175.000/m terpasang')
  })

  it('pipa turun diameter memakai harga diameter barunya yang lebih kecil', () => {
    const varian = ubahLink(modelAwal, 'P2', { diameterMm: 75 })
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.total).toBe(500 * 220_000)
    expect(e.lengkap).toBe(true)
  })

  it('kombinasi beberapa pipa dijumlahkan', () => {
    const varian = ubahLink(ubahLink(modelAwal, 'P1', { diameterMm: 63 }), 'P2', { diameterMm: 110 })
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.baris).toHaveLength(2)
    expect(e.total).toBe(1000 * 175_000 + 500 * 380_000)
  })

  it('sisip PRV per unit dan pipa belahannya tidak dihitung dobel', () => {
    const varian = sisipPrv(modelAwal, 'P1', 60)
    expect(varian).not.toBeNull()
    const e = estimasiBiayaVarian(modelAwal, varian!, HARGA_SATUAN_ASUMSI)
    expect(e.baris).toHaveLength(1)
    expect(e.total).toBe(HARGA_SATUAN_ASUMSI.prvPerUnit)
    expect(e.lengkap).toBe(true)
    expect(e.catatan.join(' ')).toContain('tidak dihitung terpisah')
  })

  it('naik head reservoir per meter kenaikan per reservoir', () => {
    const varian: ModelEditor = {
      nodes: modelAwal.nodes.map((n) => (n.id === 'R1' ? { ...n, headM: 40 } : n)),
      links: modelAwal.links,
    }
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.total).toBe(10 * 20_000_000)
    expect(e.baris[0].rincian).toContain('10 m kenaikan')
  })

  it('pompa baru per unit', () => {
    const varian: ModelEditor = {
      nodes: modelAwal.nodes,
      links: [
        ...modelAwal.links,
        pipa('PU1', 'R1', 'J1', { jenis: 'pompa', pompa: { debitLps: 5, headM: 20 } }),
      ],
    }
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.total).toBe(HARGA_SATUAN_ASUMSI.pompaPerUnit)
    expect(e.lengkap).toBe(true)
  })

  it('harga belum diisi ditandai belum termasuk, bukan nol diam-diam', () => {
    const harga: HargaSatuan = {
      ...HARGA_SATUAN_ASUMSI,
      pipaPerMeter: { ...HARGA_SATUAN_ASUMSI.pipaPerMeter, 63: null },
    }
    const varian = ubahLink(modelAwal, 'P1', { diameterMm: 63 })
    const e = estimasiBiayaVarian(modelAwal, varian, harga)
    expect(e.lengkap).toBe(false)
    expect(e.total).toBe(0)
    expect(e.baris[0].subtotal).toBeNull()
    expect(e.belumTermasuk.join(' ')).toContain('belum diisi')
  })

  it('diameter di luar daftar pasaran dan tindakan tak dikenal dinyatakan belum termasuk', () => {
    const varian = ubahLink(modelAwal, 'P1', { diameterMm: 100 })
    const e = estimasiBiayaVarian(modelAwal, varian, HARGA_SATUAN_ASUMSI)
    expect(e.lengkap).toBe(false)
    expect(e.belumTermasuk.join(' ')).toContain('100 mm')

    const tanpaPipa: ModelEditor = { nodes: modelAwal.nodes, links: [modelAwal.links[0]] }
    const e2 = estimasiBiayaVarian(modelAwal, tanpaPipa, HARGA_SATUAN_ASUMSI)
    expect(e2.lengkap).toBe(false)
    expect(e2.belumTermasuk.join(' ')).toContain('Pembongkaran pipa P2')
  })

  it('model sama: tidak ada baris dan tidak diklaim lengkap', () => {
    const e = estimasiBiayaVarian(modelAwal, modelAwal, HARGA_SATUAN_ASUMSI)
    expect(e.baris).toEqual([])
    expect(e.total).toBe(0)
    expect(e.lengkap).toBe(false)
  })
})

describe('kenaikan tekanan dan biaya per kenaikan', () => {
  it('menghitung selisih dan menolak kenaikan nol/negatif', () => {
    expect(kenaikanTekananTerendahM(1.2, 6)).toBeCloseTo(4.8)
    expect(kenaikanTekananTerendahM(null, 6)).toBeNull()
    const e: EstimasiBiaya = { baris: [{ label: 'x', rincian: '', subtotal: 48_000_000 }], total: 48_000_000, lengkap: true, belumTermasuk: [], catatan: [] }
    expect(biayaPerKenaikanTekanan(e, 4.8)).toBeCloseTo(10_000_000)
    expect(biayaPerKenaikanTekanan(e, 0)).toBeNull()
    expect(biayaPerKenaikanTekanan(e, -2)).toBeNull()
    expect(biayaPerKenaikanTekanan(e, null)).toBeNull()
  })
})

describe('urutkanRekomendasi', () => {
  const buat = (nama: string, skor: number, total: number, kenaikan: number | null, lengkap = true) => ({
    nama,
    perbaikanSkor: skor,
    kenaikanTekananM: kenaikan,
    estimasi: {
      baris: [{ label: nama, rincian: '', subtotal: total }],
      total,
      lengkap,
      belumTermasuk: lengkap ? [] : ['belum'],
      catatan: [],
    } satisfies EstimasiBiaya,
  })
  const daftar = [
    buat('skor-terbesar-mahal', 100, 300_000_000, 3),
    buat('murah', 40, 50_000_000, 1),
    buat('efisien', 60, 60_000_000, 4),
    buat('tanpa-kenaikan', 80, 10_000_000, null),
    buat('belum-lengkap', 90, 5_000_000, 5, false),
  ]

  it('bawaan perbaikan skor, tanpa mengubah daftar asal', () => {
    expect(urutkanRekomendasi(daftar, 'skor').map((d) => d.nama)).toEqual([
      'skor-terbesar-mahal',
      'belum-lengkap',
      'tanpa-kenaikan',
      'efisien',
      'murah',
    ])
    expect(daftar[0].nama).toBe('skor-terbesar-mahal')
  })

  it('biaya termurah menaruh estimasi belum lengkap paling akhir', () => {
    expect(urutkanRekomendasi(daftar, 'biaya').map((d) => d.nama)).toEqual([
      'tanpa-kenaikan',
      'murah',
      'efisien',
      'skor-terbesar-mahal',
      'belum-lengkap',
    ])
  })

  it('biaya per kenaikan menaruh yang tanpa kenaikan paling akhir', () => {
    const urut = urutkanRekomendasi(daftar, 'biayaPerKenaikan').map((d) => d.nama)
    expect(urut[0]).toBe('efisien') // 15 juta per m
    expect(urut[urut.length - 2]).toBe('tanpa-kenaikan')
    expect(urut[urut.length - 1]).toBe('belum-lengkap') // total sebagian tidak menang diam-diam
  })
})
