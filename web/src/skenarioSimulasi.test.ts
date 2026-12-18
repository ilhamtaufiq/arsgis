import { describe, expect, it } from 'vitest'
import { buatInpEditor, type LinkEditor, type ModelEditor, type NodeEditor } from './editorModel'
import { jalankanEpanet } from './epanetRun'
import { AMBANG_DEFAULT, type HasilUntukAnalisis } from './rekomendasi'
import {
  MASUKAN_PENGALI_DEFAULT,
  modelGangguanPipa,
  modelGangguanReservoir,
  modelSkenarioDemand,
  nodeTerdampak,
  pengaliPreset,
  perbandinganSkenario,
  ringkasSkenario,
} from './skenarioSimulasi'

function node(id: string, jenis: NodeEditor['jenis'], ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis,
    lat: -6.82,
    lng: 107.14,
    elevasiM: 0,
    demandLps: jenis === 'junction' ? 1 : 0,
    headM: jenis === 'reservoir' ? 30 : 0,
    tank: jenis === 'tank' ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 3, diameterM: 5 } : null,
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
    diameterMm: 50,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

/** R1 -> J1 -> J2, plus reservoir kedua R2 terhubung lewat pompa ke J2. */
function modelContoh(): ModelEditor {
  return {
    nodes: [
      node('R1', 'reservoir'),
      node('J1', 'junction', { demandLps: 2 }),
      node('J2', 'junction', { demandLps: 3 }),
      node('R2', 'reservoir', { headM: 25 }),
    ],
    links: [
      link('P1', 'R1', 'J1'),
      link('P2', 'J1', 'J2'),
      link('PU1', 'R2', 'J2', { jenis: 'pompa', pompa: { debitLps: 10, headM: 30 } }),
    ],
  }
}

function hasil(tekanan: Record<string, number | null>, kecepatan: Record<string, number | null> = {}): HasilUntukAnalisis {
  return {
    nodes: new Map(Object.entries(tekanan).map(([id, v]) => [id, { id, tekananM: v, demandLps: null }])),
    pipes: new Map(
      Object.entries(kecepatan).map(([id, v]) => [id, { id, debitLps: v === null ? null : 1, kecepatanMps: v }]),
    ),
  }
}

describe('pengaliPreset', () => {
  it('rata-rata selalu 1,0', () => {
    expect(pengaliPreset('rata-rata', MASUKAN_PENGALI_DEFAULT)).toBe(1)
  })

  it('jam puncak memakai pengali yang diatur, bawaan 1,8', () => {
    expect(pengaliPreset('jam-puncak', MASUKAN_PENGALI_DEFAULT)).toBe(1.8)
    expect(pengaliPreset('jam-puncak', { ...MASUKAN_PENGALI_DEFAULT, pengaliPuncak: 2.5 })).toBe(2.5)
  })

  it('pertumbuhan adalah (1 + p)^t', () => {
    const pengali = pengaliPreset('pertumbuhan', {
      pengaliPuncak: 1.8,
      persenPerTahun: 2,
      tahun: 5,
    })
    expect(pengali).toBeCloseTo(1.02 ** 5, 10)
    expect(pengaliPreset('pertumbuhan', { pengaliPuncak: 1.8, persenPerTahun: 3, tahun: 0 })).toBe(1)
  })

  it('masukan tidak sah menghasilkan null', () => {
    expect(pengaliPreset('jam-puncak', { ...MASUKAN_PENGALI_DEFAULT, pengaliPuncak: null })).toBeNull()
    expect(pengaliPreset('jam-puncak', { ...MASUKAN_PENGALI_DEFAULT, pengaliPuncak: 0 })).toBeNull()
    expect(pengaliPreset('jam-puncak', { ...MASUKAN_PENGALI_DEFAULT, pengaliPuncak: -1 })).toBeNull()
    expect(pengaliPreset('pertumbuhan', { pengaliPuncak: 1.8, persenPerTahun: null, tahun: 5 })).toBeNull()
    expect(pengaliPreset('pertumbuhan', { pengaliPuncak: 1.8, persenPerTahun: -100, tahun: 5 })).toBeNull()
    expect(pengaliPreset('pertumbuhan', { pengaliPuncak: 1.8, persenPerTahun: 2, tahun: -1 })).toBeNull()
    expect(pengaliPreset('pertumbuhan', { pengaliPuncak: 1.8, persenPerTahun: 2, tahun: 2.5 })).toBeNull()
  })
})

describe('modelSkenarioDemand', () => {
  it('mengalikan demand junction pada salinan, model asli tidak berubah', () => {
    const model = modelContoh()
    const salinan = modelSkenarioDemand(model, 1.8)
    expect(salinan).not.toBeNull()
    expect(salinan!.nodes.find((n) => n.id === 'J1')!.demandLps).toBeCloseTo(3.6)
    expect(salinan!.nodes.find((n) => n.id === 'J2')!.demandLps).toBeCloseTo(5.4)
    expect(salinan!.nodes.find((n) => n.id === 'R1')!.demandLps).toBe(0)
    expect(model.nodes.find((n) => n.id === 'J1')!.demandLps).toBe(2)
    // Salinan dalam: mengubah salinan tidak menyentuh model asli.
    salinan!.links[0].vertices.push([107.2, -6.9])
    salinan!.links[2].pompa!.headM = 99
    expect(model.links[0].vertices).toHaveLength(0)
    expect(model.links[2].pompa!.headM).toBe(30)
  })

  it('pengali tidak sah menghasilkan null', () => {
    expect(modelSkenarioDemand(modelContoh(), 0)).toBeNull()
    expect(modelSkenarioDemand(modelContoh(), Number.NaN)).toBeNull()
  })
})

describe('modelGangguanPipa', () => {
  it('menutup pipa terpilih pada salinan saja', () => {
    const model = modelContoh()
    const gangguan = modelGangguanPipa(model, 'P2')
    expect(gangguan!.linkDitutup).toEqual(['P2'])
    expect(gangguan!.linkDikeluarkan).toEqual([])
    expect(gangguan!.model.links.find((l) => l.id === 'P2')!.status).toBe('tutup')
    expect(model.links.find((l) => l.id === 'P2')!.status).toBe('buka')
    expect(buatInpEditor(gangguan!.model, 'uji')).toContain('P2 J1 J2')
    expect(buatInpEditor(gangguan!.model, 'uji')).toMatch(/P2 .* Closed/)
  })

  it('menolak link yang bukan pipa, sudah tutup, atau tidak ada', () => {
    const model = modelContoh()
    expect(modelGangguanPipa(model, 'PU1')).toBeNull()
    expect(modelGangguanPipa(model, 'TIDAK-ADA')).toBeNull()
    const sudahTutup = modelContoh()
    sudahTutup.links[0].status = 'tutup'
    expect(modelGangguanPipa(sudahTutup, 'P1')).toBeNull()
  })
})

describe('modelGangguanReservoir', () => {
  it('menutup pipa yang terhubung ke reservoir pada salinan saja', () => {
    const model = modelContoh()
    const gangguan = modelGangguanReservoir(model, 'R1')
    expect(gangguan!.linkDitutup).toEqual(['P1'])
    expect(gangguan!.linkDikeluarkan).toEqual([])
    expect(gangguan!.model.links.find((l) => l.id === 'P1')!.status).toBe('tutup')
    expect(gangguan!.model.links.find((l) => l.id === 'P2')!.status).toBe('buka')
    expect(model.links.find((l) => l.id === 'P1')!.status).toBe('buka')
  })

  it('pompa yang terhubung dikeluarkan dari salinan karena .inp pompa tanpa status tutup', () => {
    const model = modelContoh()
    const gangguan = modelGangguanReservoir(model, 'R2')
    expect(gangguan!.linkDitutup).toEqual([])
    expect(gangguan!.linkDikeluarkan).toEqual(['PU1'])
    expect(gangguan!.model.links.some((l) => l.id === 'PU1')).toBe(false)
    expect(model.links.some((l) => l.id === 'PU1')).toBe(true)
  })

  it('menolak node bukan reservoir dan reservoir tanpa link terbuka', () => {
    const model = modelContoh()
    expect(modelGangguanReservoir(model, 'J1')).toBeNull()
    expect(modelGangguanReservoir(model, 'TIDAK-ADA')).toBeNull()
    const terputus = modelContoh()
    terputus.links[0].status = 'tutup'
    expect(modelGangguanReservoir(terputus, 'R1')).toBeNull()
  })
})

describe('ringkasSkenario dan perbandinganSkenario', () => {
  it('ringkasan memakai ambang rekomendasi untuk jumlah temuan', () => {
    const model = modelContoh()
    const ringkasan = ringkasSkenario(model, hasil({ J1: 25, J2: -2 }, { P1: 0.8, P2: 2 }))
    expect(ringkasan.tekananMinM).toBe(-2)
    expect(ringkasan.tekananMaksM).toBe(25)
    expect(ringkasan.kecepatanMaksMps).toBe(2)
    expect(ringkasan.kritis).toBeGreaterThanOrEqual(1)
  })

  it('perbandingan menghitung selisih skenario dikurangi dasar', () => {
    const dasar = { tekananMinM: 15, tekananMaksM: 28, kecepatanMaksMps: 0.9, kritis: 0, peringatan: 1, info: 0 }
    const skenario = { tekananMinM: 6, tekananMaksM: 27, kecepatanMaksMps: 1.7, kritis: 2, peringatan: 3, info: 0 }
    const baris = perbandinganSkenario(dasar, skenario)
    expect(baris.map((b) => b.label)).toEqual([
      'Tekanan terendah',
      'Tekanan tertinggi',
      'Kecepatan tertinggi',
      'Temuan kritis',
      'Temuan peringatan',
    ])
    expect(baris[0].selisih).toBe(-9)
    expect(baris[2].selisih).toBeCloseTo(0.8)
    expect(baris[3].selisih).toBe(2)
  })

  it('tanpa hasil dasar kolom dasar dan selisih kosong, bukan karangan', () => {
    const skenario = { tekananMinM: 6, tekananMaksM: 27, kecepatanMaksMps: 1.7, kritis: 2, peringatan: 3, info: 0 }
    const baris = perbandinganSkenario(null, skenario)
    expect(baris.every((b) => b.dasar === null && b.selisih === null)).toBe(true)
    expect(baris[0].skenario).toBe(6)
  })
})

describe('nodeTerdampak', () => {
  it('mendaftar junction di bawah ambang dan negatif, terurut terendah, dengan penanda baru', () => {
    const model = modelContoh()
    const dasar = hasil({ R1: 0, J1: 18, J2: 12 })
    const skenario = hasil({ R1: 0, J1: 8, J2: -3 })
    const daftar = nodeTerdampak(model, dasar, skenario, AMBANG_DEFAULT)
    expect(daftar.map((n) => n.id)).toEqual(['J2', 'J1'])
    expect(daftar[0].keadaan).toBe('negatif')
    expect(daftar[0].baruTerdampak).toBe(true)
    expect(daftar[0].selisihM).toBe(-15)
    expect(daftar[1].keadaan).toBe('diBawahAmbang')
    expect(daftar[1].baruTerdampak).toBe(true)
  })

  it('node yang sudah di bawah ambang pada dasar bukan baru terdampak', () => {
    const model = modelContoh()
    const daftar = nodeTerdampak(model, hasil({ J1: 5, J2: 20 }), hasil({ J1: 4, J2: 20 }))
    expect(daftar).toHaveLength(1)
    expect(daftar[0].id).toBe('J1')
    expect(daftar[0].baruTerdampak).toBe(false)
  })

  it('tanpa hasil dasar tetap mendaftar, penanda baru tidak diketahui', () => {
    const model = modelContoh()
    const daftar = nodeTerdampak(model, null, hasil({ J1: 20, J2: 2 }))
    expect(daftar).toHaveLength(1)
    expect(daftar[0].tekananDasarM).toBeNull()
    expect(daftar[0].selisihM).toBeNull()
    expect(daftar[0].baruTerdampak).toBeNull()
  })

  it('node sehat, reservoir, dan nilai kosong tidak masuk daftar', () => {
    const model = modelContoh()
    const daftar = nodeTerdampak(model, null, hasil({ R1: -5, J1: 15, J2: null }))
    expect(daftar).toEqual([])
  })
})

describe('skenario di EPANET', () => {
  it('jam puncak menurunkan tekanan ujung dibanding dasar, model asli utuh', async () => {
    const model: ModelEditor = {
      nodes: [node('R1', 'reservoir'), node('J1', 'junction', { demandLps: 2 })],
      links: [link('P1', 'R1', 'J1')],
    }
    const dasar = await jalankanEpanet(buatInpEditor(model, 'dasar'), ['R1', 'J1'], ['P1'])
    const salinan = modelSkenarioDemand(model, pengaliPreset('jam-puncak', MASUKAN_PENGALI_DEFAULT)!)!
    const puncak = await jalankanEpanet(buatInpEditor(salinan, 'puncak'), ['R1', 'J1'], ['P1'])
    expect(dasar.nodes.get('J1')!.tekananM).not.toBeNull()
    expect(puncak.nodes.get('J1')!.tekananM!).toBeLessThan(dasar.nodes.get('J1')!.tekananM!)
    expect(model.nodes.find((n) => n.id === 'J1')!.demandLps).toBe(2)
  })

  it('menutup satu-satunya pipa pengumpan membuat junction terdampak atau simulasi menolak jaringannya', async () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 'reservoir'),
        node('J1', 'junction', { demandLps: 1 }),
        node('J2', 'junction', { demandLps: 1 }),
      ],
      links: [link('P1', 'R1', 'J1'), link('P2', 'J1', 'J2')],
    }
    const gangguan = modelGangguanPipa(model, 'P2')!
    // J2 terputus dari sumber: EPANET boleh menolak (jaringan terputus)
    // atau memberi tekanan sangat rendah; keduanya bukan hasil sehat.
    let tekananJ2: number | null = null
    let ditolak = false
    try {
      const h = await jalankanEpanet(
        buatInpEditor(gangguan.model, 'gangguan'),
        ['R1', 'J1', 'J2'],
        ['P1', 'P2'],
      )
      tekananJ2 = h.nodes.get('J2')!.tekananM
    } catch {
      ditolak = true
    }
    expect(ditolak || tekananJ2 === null || tekananJ2 < AMBANG_DEFAULT.tekananMinM).toBe(true)
    expect(model.links.find((l) => l.id === 'P2')!.status).toBe('buka')
  })
})
