import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import { buatProfilJalur, daftarProfilUtama, MAKS_PROFIL_UTAMA, profilCsv } from './profilJalur'

function node(id: string, elevasiM: number, ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis: 'junction',
    lat: -6.82,
    lng: 107.14,
    elevasiM,
    demandLps: 1,
    headM: 0,
    tank: null,
    ...ubah,
  }
}

function pipa(
  id: string,
  dari: string,
  ke: string,
  panjangManualM: number,
  diameterMm = 100,
  ubah: Partial<LinkEditor> = {},
): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM,
    diameterMm,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

/**
 * Jaringan uji: R1 -100m- J1 -150m- J2 -200m- J3, dengan jalan pintas
 * langsung R1 -600m- J3 yang lebih panjang, dan cabang J1 -80m- J4.
 * Jalur terpendek R1 ke J3 adalah lewat J1 dan J2 (450 m), bukan pipa
 * langsung satu segmen (600 m).
 */
function modelUji(): ModelEditor {
  return {
    nodes: [
      node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
      node('J1', 700),
      node('J2', 715),
      node('J3', 705),
      node('J4', 690),
      node('J9', 680),
    ],
    links: [
      pipa('P1', 'R1', 'J1', 100, 150),
      pipa('P2', 'J1', 'J2', 150, 100),
      pipa('P3', 'J2', 'J3', 200, 75),
      pipa('P4', 'R1', 'J3', 600, 200),
      pipa('P5', 'J1', 'J4', 80, 50),
    ],
  }
}

const TEKANAN = new Map<string, number | null>([
  ['R1', 0],
  ['J1', 18.5],
  ['J2', 1.2],
  ['J3', 12.75],
])

describe('buatProfilJalur', () => {
  it('memilih jalur terpendek menurut total panjang, bukan jumlah segmen', () => {
    const profil = buatProfilJalur(modelUji(), 'R1', 'J3', TEKANAN)
    expect(profil.keadaan).toBe('ok')
    if (profil.keadaan !== 'ok') return
    expect(profil.titik.map((t) => t.nodeId)).toEqual(['R1', 'J1', 'J2', 'J3'])
    expect(profil.segmen.map((s) => s.linkId)).toEqual(['P1', 'P2', 'P3'])
    expect(profil.panjangTotalM).toBe(450)
  })

  it('menghitung jarak kumulatif dan rentang segmen', () => {
    const profil = buatProfilJalur(modelUji(), 'R1', 'J3', TEKANAN)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    expect(profil.titik.map((t) => t.jarakKumulatifM)).toEqual([0, 100, 250, 450])
    expect(profil.segmen.map((s) => [s.jarakAwalM, s.jarakAkhirM])).toEqual([
      [0, 100],
      [100, 250],
      [250, 450],
    ])
    expect(profil.segmen.map((s) => s.diameterMm)).toEqual([150, 100, 75])
    expect(profil.segmen.map((s) => [s.dari, s.ke])).toEqual([
      ['R1', 'J1'],
      ['J1', 'J2'],
      ['J2', 'J3'],
    ])
  })

  it('head hidrolik adalah elevasi ditambah tekanan sisa', () => {
    const profil = buatProfilJalur(modelUji(), 'R1', 'J3', TEKANAN)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    // Reservoir memakai head-nya sebagai elevasi profil.
    expect(profil.titik[0].elevasiM).toBe(720)
    expect(profil.titik.map((t) => t.headM)).toEqual([720, 718.5, 716.2, 717.75])
    expect(profil.titikTertinggi.nodeId).toBe('R1')
    expect(profil.tekananTerendah?.nodeId).toBe('J2')
    expect(profil.tekananTerendah?.tekananM).toBe(1.2)
  })

  it('tanpa hasil simulasi hanya elevasi, tekanan dan head null', () => {
    const profil = buatProfilJalur(modelUji(), 'J1', 'J3', null)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    expect(profil.titik.map((t) => t.elevasiM)).toEqual([700, 715, 705])
    expect(profil.titik.every((t) => t.tekananM === null && t.headM === null)).toBe(true)
    expect(profil.tekananTerendah).toBeNull()
    expect(profil.titikTertinggi.nodeId).toBe('J2')
  })

  it('node tanpa tekanan pada hasil simulasi mendapat null, bukan nol', () => {
    const sebagian = new Map<string, number | null>([
      ['J1', 10],
      ['J3', null],
    ])
    const profil = buatProfilJalur(modelUji(), 'J1', 'J3', sebagian)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    expect(profil.titik.map((t) => t.tekananM)).toEqual([10, null, null])
    expect(profil.tekananTerendah?.nodeId).toBe('J1')
  })

  it('jalur bisa ditempuh berbalik arah dari akhir ke awal', () => {
    const profil = buatProfilJalur(modelUji(), 'J3', 'R1', TEKANAN)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    expect(profil.titik.map((t) => t.nodeId)).toEqual(['J3', 'J2', 'J1', 'R1'])
    expect(profil.segmen.map((s) => [s.dari, s.ke])).toEqual([
      ['J3', 'J2'],
      ['J2', 'J1'],
      ['J1', 'R1'],
    ])
    expect(profil.panjangTotalM).toBe(450)
  })

  it('pompa menjadi segmen tanpa diameter', () => {
    const model = modelUji()
    model.links.push(
      pipa('PU1', 'J4', 'J9', 60, 100, {
        jenis: 'pompa',
        pompa: { debitLps: 10, headM: 30 },
      }),
    )
    const profil = buatProfilJalur(model, 'J1', 'J9', null)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    expect(profil.segmen.map((s) => s.linkId)).toEqual(['P5', 'PU1'])
    expect(profil.segmen[1].diameterMm).toBeNull()
  })

  it('node awal dan akhir sama dilaporkan apa adanya', () => {
    expect(buatProfilJalur(modelUji(), 'J1', 'J1', TEKANAN)).toEqual({ keadaan: 'nodeSama' })
  })

  it('node yang tidak ada dilaporkan dengan id-nya', () => {
    expect(buatProfilJalur(modelUji(), 'J1', 'XX', TEKANAN)).toEqual({
      keadaan: 'nodeTidakAda',
      id: 'XX',
    })
    expect(buatProfilJalur(modelUji(), 'YY', 'J1', TEKANAN)).toEqual({
      keadaan: 'nodeTidakAda',
      id: 'YY',
    })
  })

  it('tidak ada jalur bila node terputus dari jaringan', () => {
    expect(buatProfilJalur(modelUji(), 'R1', 'J9', TEKANAN)).toEqual({ keadaan: 'tidakAdaJalur' })
  })

  it('link menunjuk node yang tidak ada diabaikan, bukan mengarang jalur', () => {
    const model = modelUji()
    model.links.push(pipa('PX', 'J9', 'ZZ', 10))
    expect(buatProfilJalur(model, 'R1', 'J9', null)).toEqual({ keadaan: 'tidakAdaJalur' })
  })
})

describe('profilCsv', () => {
  it('satu baris per node dengan desimal koma dan segmen berikutnya', () => {
    const profil = buatProfilJalur(modelUji(), 'R1', 'J3', TEKANAN)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    const baris = profilCsv(profil).trimEnd().split('\n')
    expect(baris[0]).toBe(
      'Node;Jenis;Jarak kumulatif (m);Elevasi (m);Tekanan sisa (m);Head hidrolik (m);Segmen berikutnya;Jenis segmen;Diameter segmen (mm);Panjang segmen (m)',
    )
    expect(baris[1]).toBe('R1;reservoir;0,000;720,000;0,000;720,000;P1;pipa;150,000;100,000')
    expect(baris[3]).toBe('J2;junction;250,000;715,000;1,200;716,200;P3;pipa;75,000;200,000')
    // Node akhir tidak punya segmen berikutnya.
    expect(baris[4]).toBe('J3;junction;450,000;705,000;12,750;717,750;;;;')
  })

  it('tekanan dan head kosong bila belum ada hasil simulasi', () => {
    const profil = buatProfilJalur(modelUji(), 'J1', 'J2', null)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    const baris = profilCsv(profil).trimEnd().split('\n')
    expect(baris[1]).toBe('J1;junction;0,000;700,000;;;P2;pipa;100,000;150,000')
  })
})


describe('daftarProfilUtama', () => {
  it('pohon bercabang menghasilkan profil per daun, terpanjang dulu', () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
        node('J1', 700),
        node('J2', 705),
        node('J3', 710),
        node('J4', 695),
      ],
      links: [
        pipa('P1', 'R1', 'J1', 100),
        pipa('P2', 'J1', 'J2', 300),
        pipa('P3', 'J1', 'J3', 150),
        pipa('P4', 'J2', 'J4', 100),
      ],
    }
    // Daun: J3 (250 m) dan J4 (500 m); J2 berderajat 2 bukan ujung.
    const daftar = daftarProfilUtama(model, TEKANAN)
    expect(daftar.sumberJenis).toBe('reservoir')
    expect(daftar.tanpaDaun).toBe(false)
    expect(daftar.total).toBe(2)
    expect(daftar.profil.map((p) => [p.sumberId, p.ujungId, p.profil.panjangTotalM])).toEqual([
      ['R1', 'J4', 500],
      ['R1', 'J3', 250],
    ])
    expect(daftar.terpotong).toEqual([])
  })

  it('banyak sumber memilih sumber terdekat menurut panjang jalur', () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
        node('R2', 0, { jenis: 'reservoir', demandLps: 0, headM: 730 }),
        node('J1', 700),
        node('J2', 705),
      ],
      links: [pipa('P1', 'R1', 'J1', 100), pipa('P2', 'J1', 'J2', 100), pipa('P3', 'R2', 'J1', 1000)],
    }
    const daftar = daftarProfilUtama(model, null)
    expect(daftar.profil).toHaveLength(1)
    expect(daftar.profil[0].sumberId).toBe('R1')
    expect(daftar.profil[0].profil.panjangTotalM).toBe(200)
  })

  it('tangki menjadi sumber hanya bila tidak ada reservoir', () => {
    const tangkiSaja: ModelEditor = {
      nodes: [
        node('T1', 710, { jenis: 'tank', demandLps: 0, tank: { levelAwalM: 2, levelMinM: 0, levelMaksM: 3, diameterM: 5 } }),
        node('J1', 700),
      ],
      links: [pipa('P1', 'T1', 'J1', 120)],
    }
    const daftarTangki = daftarProfilUtama(tangkiSaja, null)
    expect(daftarTangki.sumberJenis).toBe('tank')
    expect(daftarTangki.profil.map((p) => [p.sumberId, p.ujungId])).toEqual([['T1', 'J1']])

    const denganReservoir: ModelEditor = {
      nodes: [
        ...tangkiSaja.nodes,
        node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
      ],
      links: [...tangkiSaja.links, pipa('P2', 'R1', 'J1', 900)],
    }
    const daftarReservoir = daftarProfilUtama(denganReservoir, null)
    expect(daftarReservoir.sumberJenis).toBe('reservoir')
    expect(daftarReservoir.sumberIds).toEqual(['R1'])
    expect(daftarReservoir.profil[0].sumberId).toBe('R1')
  })

  it('tanpa reservoir dan tangki menghasilkan daftar kosong beralasan', () => {
    const model: ModelEditor = {
      nodes: [node('J1', 700), node('J2', 705)],
      links: [pipa('P1', 'J1', 'J2', 100)],
    }
    const daftar = daftarProfilUtama(model, null)
    expect(daftar.sumberJenis).toBeNull()
    expect(daftar.profil).toEqual([])
    expect(daftar.total).toBe(0)
  })

  it('jaringan melingkar tanpa daun memakai terjauh dan tekanan terendah', () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
        node('J1', 700),
        node('J2', 705),
        node('J3', 710),
      ],
      links: [
        pipa('P1', 'R1', 'J1', 100),
        pipa('P2', 'J1', 'J2', 100),
        pipa('P3', 'J2', 'J3', 100),
        pipa('P4', 'J3', 'R1', 100),
      ],
    }
    const tekanan = new Map<string, number | null>([
      ['J1', 1],
      ['J2', 20],
      ['J3', 15],
    ])
    const daftar = daftarProfilUtama(model, tekanan)
    expect(daftar.tanpaDaun).toBe(true)
    expect(daftar.profil.map((p) => [p.ujungId, p.alasan])).toEqual([
      ['J2', 'terjauh'],
      ['J1', 'tekananTerendah'],
    ])
    // Tanpa tekanan segar hanya profil terjauh, tekanan lama tidak dipakai.
    const tanpaTekanan = daftarProfilUtama(model, null)
    expect(tanpaTekanan.profil.map((p) => [p.ujungId, p.alasan])).toEqual([['J2', 'terjauh']])
    expect(tanpaTekanan.profil[0].profil.titik.every((t) => t.headM === null)).toBe(true)
  })

  it('fallback melingkar yang sama didedupe menjadi satu profil', () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
        node('J1', 700),
        node('J2', 705),
        node('J3', 710),
      ],
      links: [
        pipa('P1', 'R1', 'J1', 100),
        pipa('P2', 'J1', 'J2', 100),
        pipa('P3', 'J2', 'J3', 100),
        pipa('P4', 'J3', 'R1', 100),
      ],
    }
    // Terjauh J2 sekaligus tekanan terendah J2: satu profil saja.
    const tekanan = new Map<string, number | null>([
      ['J1', 20],
      ['J2', 1],
      ['J3', 15],
    ])
    const daftar = daftarProfilUtama(model, tekanan)
    expect(daftar.total).toBe(1)
    expect(daftar.profil[0].ujungId).toBe('J2')
  })

  it('batas 20 profil terpanjang dan sisanya dilaporkan terpotong', () => {
    const nodes: NodeEditor[] = [
      node('R1', 0, { jenis: 'reservoir', demandLps: 0, headM: 720 }),
      node('J0', 700),
    ]
    const links: LinkEditor[] = [pipa('P0', 'R1', 'J0', 10)]
    for (let i = 1; i <= 25; i++) {
      nodes.push(node(`L${i}`, 690))
      links.push(pipa(`PL${i}`, 'J0', `L${i}`, i * 10))
    }
    const daftar = daftarProfilUtama({ nodes, links }, null)
    expect(MAKS_PROFIL_UTAMA).toBe(20)
    expect(daftar.total).toBe(25)
    expect(daftar.profil).toHaveLength(20)
    expect(daftar.profil[0].ujungId).toBe('L25')
    expect(daftar.terpotong.map((t) => t.ujungId)).toEqual(['L5', 'L4', 'L3', 'L2', 'L1'])
    // Batas khusus juga dihormati.
    const daftarTiga = daftarProfilUtama({ nodes, links }, null, 3)
    expect(daftarTiga.profil.map((p) => p.ujungId)).toEqual(['L25', 'L24', 'L23'])
    expect(daftarTiga.terpotong).toHaveLength(22)
  })

  it('daun yang tidak terhubung ke sumber dilaporkan, bukan dikarang', () => {
    const model = modelUji()
    model.nodes.push(node('J8', 680))
    model.links.push(pipa('P9', 'J8', 'J9', 50))
    const daftar = daftarProfilUtama(model, null)
    expect(daftar.ujungTidakTerhubung.sort()).toEqual(['J8', 'J9'])
    expect(daftar.profil.map((p) => p.ujungId)).toEqual(['J4'])
  })
})
