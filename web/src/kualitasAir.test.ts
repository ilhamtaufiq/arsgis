import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import { jalankanEpanetKualitas } from './epanetRun'
import { POLA_DESA_PAGI_SORE } from './simulasi24Jam'
import {
  buatInpKualitas,
  nilaiKualitasPadaIndeks,
  ringkasanKualitas,
  validasiOpsiKualitas,
  warnaKlorin,
  warnaUmur,
  type HasilKualitas,
  type OpsiKualitas,
} from './kualitasAir'

function node(id: string, jenis: NodeEditor['jenis'], ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis,
    lat: -6.82,
    lng: 107.14,
    elevasiM: 0,
    demandLps: jenis === 'junction' ? 1 : 0,
    headM: jenis === 'reservoir' ? 50 : 0,
    tank: jenis === 'tank' ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 4, diameterM: 10 } : null,
    ...ubah,
  }
}

function link(id: string, dari: string, ke: string, ubah: Partial<LinkEditor> = {}): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM: 1000,
    diameterMm: 150,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

/** R1 -> J1 -> J2 -> J3 memanjang; umur naik dan klorin turun menjauhi sumber. */
function modelGaris(): ModelEditor {
  return {
    nodes: [
      node('R1', 'reservoir'),
      node('J1', 'junction', { elevasiM: 10, demandLps: 1 }),
      node('J2', 'junction', { elevasiM: 10, demandLps: 1 }),
      node('J3', 'junction', { elevasiM: 10, demandLps: 0.5 }),
      node('J0', 'junction', { elevasiM: 10, demandLps: 0 }),
    ],
    links: [
      link('P1', 'R1', 'J1'),
      link('P2', 'J1', 'J2'),
      link('P3', 'J2', 'J3', { diameterMm: 100 }),
      link('P4', 'J3', 'J0', { diameterMm: 100, panjangManualM: 200 }),
    ],
  }
}

function opsi(ubah: Partial<OpsiKualitas> = {}): OpsiKualitas {
  return {
    mode: 'umur',
    durasiJam: 72,
    langkahJam: 1,
    pola: [...POLA_DESA_PAGI_SORE],
    konsentrasiSumberMgL: 1,
    bulkDecayPerHari: 0.5,
    ...ubah,
  }
}

describe('validasiOpsiKualitas', () => {
  it('menolak durasi, langkah, dan pola di luar batas', () => {
    const model = modelGaris()
    expect(validasiOpsiKualitas(model, opsi())).toEqual([])
    expect(validasiOpsiKualitas(model, opsi({ durasiJam: 200 })).join(' ')).toContain('Durasi')
    expect(validasiOpsiKualitas(model, opsi({ langkahJam: 0.25 })).join(' ')).toContain('Langkah')
    expect(validasiOpsiKualitas(model, opsi({ pola: [1, 1] })).join(' ')).toContain('Pola')
  })

  it('menolak model tanpa junction berdemand atau tanpa sumber', () => {
    const tanpaDemand = modelGaris()
    tanpaDemand.nodes = tanpaDemand.nodes.map((n) => ({ ...n, demandLps: 0 }))
    expect(validasiOpsiKualitas(tanpaDemand, opsi()).join(' ')).toContain('berdemand')
    const tanpaSumber = modelGaris()
    tanpaSumber.nodes = tanpaSumber.nodes.filter((n) => n.jenis !== 'reservoir')
    expect(validasiOpsiKualitas(tanpaSumber, opsi({ mode: 'klorin' })).join(' ')).toContain(
      'sumber klorin',
    )
  })

  it('menolak konsentrasi dan peluruhan klorin di luar batas, hanya pada mode klorin', () => {
    const model = modelGaris()
    expect(
      validasiOpsiKualitas(model, opsi({ mode: 'klorin', konsentrasiSumberMgL: 0 })).join(' '),
    ).toContain('Konsentrasi')
    expect(
      validasiOpsiKualitas(model, opsi({ mode: 'klorin', bulkDecayPerHari: -1 })).join(' '),
    ).toContain('peluruhan')
    // Nilai yang sama tidak menghalangi mode umur.
    expect(validasiOpsiKualitas(model, opsi({ konsentrasiSumberMgL: 0, bulkDecayPerHari: -1 }))).toEqual([])
  })
})

describe('buatInpKualitas', () => {
  it('mode umur menyisipkan QUALITY AGE, pola hanya ke junction berdemand, dan TIMES', () => {
    const inp = buatInpKualitas(modelGaris(), 'Uji', opsi()) as string
    expect(inp).toContain('QUALITY AGE')
    expect(inp).not.toContain('[SOURCES]')
    expect(inp).not.toContain('[REACTIONS]')
    expect(inp).toContain('[PATTERNS]')
    expect(inp).toContain('DURATION 72:00')
    expect(inp).toContain('QUALITY TIMESTEP 0:05')
    const barisJunction = inp.split('\n').filter((b) => /^J\d /.test(b))
    expect(barisJunction.find((b) => b.startsWith('J1'))).toContain('POLA24')
    expect(barisJunction.find((b) => b.startsWith('J0'))).not.toContain('POLA24')
    expect(inp.trimEnd().endsWith('[END]')).toBe(true)
  })

  it('mode klorin menyisipkan CHEMICAL, SOURCES, QUALITY awal, dan REACTIONS bulk negatif', () => {
    const inp = buatInpKualitas(
      modelGaris(),
      'Uji',
      opsi({ mode: 'klorin', konsentrasiSumberMgL: 0.8, bulkDecayPerHari: 0.7 }),
    ) as string
    expect(inp).toContain('QUALITY CHEMICAL mg/L')
    expect(inp).toContain('[SOURCES]')
    expect(inp).toContain('R1 CONCEN 0.8')
    expect(inp).toContain('[QUALITY]')
    expect(inp).toContain('J1 0.8')
    expect(inp).not.toContain('\nR1 0.8\n')
    expect(inp).toContain('[REACTIONS]')
    expect(inp).toContain('GLOBAL BULK -0.7')
    expect(inp).toContain('ORDER BULK 1')
  })

  it('tangki bukan sumber bila ada reservoir, tetapi jadi sumber bila tidak ada; opsi tidak sah null', () => {
    const model = modelGaris()
    model.nodes.push(node('T1', 'tank', { elevasiM: 30 }))
    model.links.push(link('P5', 'R1', 'T1', { panjangManualM: 300 }))
    const inp = buatInpKualitas(model, 'Uji', opsi({ mode: 'klorin' })) as string
    expect(inp).toContain('R1 CONCEN 1')
    expect(inp).not.toContain('T1 CONCEN')
    expect(inp).toContain('T1 1')
    const hanyaTangki = modelGaris()
    hanyaTangki.nodes = hanyaTangki.nodes.filter((n) => n.jenis !== 'reservoir')
    hanyaTangki.nodes.push(node('T1', 'tank', { elevasiM: 30 }))
    const inpTangki = buatInpKualitas(hanyaTangki, 'Uji', opsi({ mode: 'klorin' })) as string
    expect(inpTangki).toContain('T1 CONCEN 1')
    expect(buatInpKualitas(modelGaris(), 'Uji', opsi({ durasiJam: 0 }))).toBeNull()
  })
})

describe('ringkasanKualitas dan warna', () => {
  const hasil: HasilKualitas = {
    jamList: [0, 72],
    nodes: new Map([
      ['R1', [0, 0]],
      ['J1', [0, 4]],
      ['J2', [0, 30]],
      ['J3', [0, 55]],
      ['J0', [0, null]],
    ]),
    laporan: '',
  }

  it('umur: junction tertua dan daftar di atas ambang, sumber tidak dinilai', () => {
    const r = ringkasanKualitas(modelGaris(), hasil, 'umur', 1, 24)
    expect(r.ekstrem).toEqual({ nodeId: 'J3', nilai: 55 })
    expect(r.daftarAmbang.map((d) => d.nodeId)).toEqual(['J3', 'J2'])
    expect(r.jumlahJunction).toBe(3)
    expect(nilaiKualitasPadaIndeks(hasil, 99).get('J1')).toBe(4)
  })

  it('klorin: junction terendah dan daftar di bawah ambang', () => {
    const hasilKlorin: HasilKualitas = {
      jamList: [72],
      nodes: new Map([
        ['R1', [1]],
        ['J1', [0.45]],
        ['J2', [0.18]],
        ['J3', [0.05]],
        ['J0', [0.4]],
      ]),
      laporan: '',
    }
    const r = ringkasanKualitas(modelGaris(), hasilKlorin, 'klorin', 0, 0.2)
    expect(r.ekstrem).toEqual({ nodeId: 'J3', nilai: 0.05 })
    expect(r.daftarAmbang.map((d) => d.nodeId)).toEqual(['J3', 'J2'])
  })

  it('warna mengikuti bin legenda dan null berwarna abu', () => {
    expect(warnaUmur(null)).toBe('#64748b')
    expect(warnaUmur(3)).not.toBe(warnaUmur(60))
    expect(warnaKlorin(null)).toBe('#64748b')
    expect(warnaKlorin(0.05)).not.toBe(warnaKlorin(0.4))
  })
})

describe('EPANET nyata kualitas air', () => {
  it('umur air naik menjauhi sumber dan mendekati stabil pada 72 jam', async () => {
    const model = modelGaris()
    const inp = buatInpKualitas(model, 'Uji umur', opsi()) as string
    const hasil = await jalankanEpanetKualitas(inp, model.nodes.map((n) => n.id))
    expect(hasil.jamList[0]).toBe(0)
    expect(hasil.jamList[hasil.jamList.length - 1]).toBeCloseTo(72, 5)
    const akhir = nilaiKualitasPadaIndeks(hasil, hasil.jamList.length - 1)
    expect(akhir.get('R1')).toBeCloseTo(0, 5)
    const j1 = akhir.get('J1') as number
    const j2 = akhir.get('J2') as number
    const j3 = akhir.get('J3') as number
    expect(j1).toBeGreaterThan(0)
    expect(j2).toBeGreaterThan(j1)
    expect(j3).toBeGreaterThan(j2)
    // Deret terbaca per langkah waktu, bukan hanya hasil akhir.
    expect(hasil.jamList.length).toBeGreaterThan(24)
    expect((hasil.nodes.get('J3') ?? []).length).toBe(hasil.jamList.length)
  })

  it('sisa klorin turun menjauhi sumber karena peluruhan bulk; tanpa peluruhan tetap', async () => {
    const model = modelGaris()
    const idNode = model.nodes.map((n) => n.id)
    const denganDecay = await jalankanEpanetKualitas(
      buatInpKualitas(model, 'Uji klorin', opsi({ mode: 'klorin', bulkDecayPerHari: 0.5 })) as string,
      idNode,
    )
    const akhir = nilaiKualitasPadaIndeks(denganDecay, denganDecay.jamList.length - 1)
    const j1 = akhir.get('J1') as number
    const j2 = akhir.get('J2') as number
    const j3 = akhir.get('J3') as number
    expect(j1).toBeLessThan(1)
    expect(j2).toBeLessThan(j1)
    expect(j3).toBeLessThan(j2)
    expect(j3).toBeGreaterThan(0)

    const tanpaDecay = await jalankanEpanetKualitas(
      buatInpKualitas(model, 'Uji klorin nol', opsi({ mode: 'klorin', bulkDecayPerHari: 0 })) as string,
      idNode,
    )
    const akhirNol = nilaiKualitasPadaIndeks(tanpaDecay, tanpaDecay.jamList.length - 1)
    expect(akhirNol.get('J3')).toBeCloseTo(1, 3)
  })

  it('tangki mencampur dan meluruhkan klorin; pola demand terbaca pada deret', async () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 'reservoir'),
        node('T1', 'tank', { elevasiM: 30 }),
        node('J1', 'junction', { elevasiM: 10, demandLps: 1 }),
      ],
      links: [
        link('P1', 'R1', 'T1', { panjangManualM: 500, diameterMm: 200 }),
        link('P2', 'T1', 'J1'),
      ],
    }
    const hasil = await jalankanEpanetKualitas(
      buatInpKualitas(
        model,
        'Uji tangki',
        opsi({ mode: 'klorin', konsentrasiSumberMgL: 1, bulkDecayPerHari: 1 }),
      ) as string,
      ['R1', 'T1', 'J1'],
    )
    const akhir = nilaiKualitasPadaIndeks(hasil, hasil.jamList.length - 1)
    // Reservoir sumber 1 mg/L; tangki bukan sumber, jadi pencampuran
    // dan peluruhan di tangki menurunkan konsentrasi tangki dan
    // junction di hilirnya jauh di bawah konsentrasi sumber.
    expect(akhir.get('T1') as number).toBeLessThan(0.6)
    expect(akhir.get('J1') as number).toBeLessThan(akhir.get('T1') as number)
    expect(akhir.get('J1') as number).toBeGreaterThan(0)
    expect(hasil.jamList.length).toBeGreaterThan(72)
  })
})
