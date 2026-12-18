import { describe, expect, it } from 'vitest'
import { buatInpEditor, type LinkEditor, type ModelEditor, type NodeEditor } from './editorModel'
import { jalankanEpanet24Jam } from './epanetRun'
import {
  OPSI_24_JAM_DEFAULT,
  POLA_DESA_PAGI_SORE,
  barisKontrolPompa,
  buatInp24Jam,
  formatClocktime,
  formatDurasiInp,
  hasilPadaIndeks,
  labelJam,
  rataRataPola,
  ringkasan24Jam,
  validasiOpsi24Jam,
  type HasilDeretWaktu,
  type Opsi24Jam,
  type TitikLink,
  type TitikNode,
} from './simulasi24Jam'

function node(id: string, jenis: NodeEditor['jenis'], ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis,
    lat: -6.82,
    lng: 107.14,
    elevasiM: 0,
    demandLps: jenis === 'junction' ? 1 : 0,
    headM: jenis === 'reservoir' ? 20 : 0,
    tank: jenis === 'tank' ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 4, diameterM: 5 } : null,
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
    panjangManualM: 500,
    diameterMm: 150,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

/**
 * R1 --pompa PU1--> T1 (tangki) --P1--> J1. Pompa mengisi tangki,
 * tangki memasok junction; cocok untuk pola demand dan kontrol level.
 */
function modelTangki(): ModelEditor {
  return {
    nodes: [
      node('R1', 'reservoir', { headM: 20 }),
      node('T1', 'tank', { elevasiM: 25 }),
      node('J1', 'junction', { elevasiM: 10, demandLps: 1 }),
      node('J0', 'junction', { elevasiM: 11, demandLps: 0 }),
    ],
    links: [
      link('PU1', 'R1', 'T1', { jenis: 'pompa', pompa: { debitLps: 5, headM: 15 } }),
      link('P1', 'T1', 'J1'),
      link('P2', 'J1', 'J0', { diameterMm: 100 }),
    ],
  }
}

function opsi(ubah: Partial<Opsi24Jam> = {}): Opsi24Jam {
  return { ...OPSI_24_JAM_DEFAULT, pola: [...POLA_DESA_PAGI_SORE], ...ubah }
}

describe('pola desa pagi-sore', () => {
  it('berisi 24 pengali, puncak pagi dan sore, rata-rata mendekati 1', () => {
    expect(POLA_DESA_PAGI_SORE).toHaveLength(24)
    expect(POLA_DESA_PAGI_SORE[7]).toBeGreaterThan(POLA_DESA_PAGI_SORE[2])
    expect(POLA_DESA_PAGI_SORE[19]).toBeGreaterThan(POLA_DESA_PAGI_SORE[14])
    expect(rataRataPola([...POLA_DESA_PAGI_SORE])).toBeCloseTo(1, 1)
  })

  it('pola tidak sah ditolak validasi', () => {
    const model = modelTangki()
    expect(validasiOpsi24Jam(model, opsi({ pola: [1, 2] })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ pola: Array(24).fill(0) })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ pola: [...Array(23).fill(1), -1] })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi())).toEqual([])
  })
})

describe('validasiOpsi24Jam', () => {
  it('menolak durasi dan langkah di luar batas', () => {
    const model = modelTangki()
    expect(validasiOpsi24Jam(model, opsi({ durasiJam: 0 })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ durasiJam: 100 })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ langkahJam: 3 })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ durasiJam: 1, langkahJam: 2 })).length).toBeGreaterThan(0)
    expect(validasiOpsi24Jam(model, opsi({ durasiJam: 48, langkahJam: 0.5 }))).toEqual([])
  })

  it('menolak model tanpa junction berdemand', () => {
    const model = modelTangki()
    model.nodes = model.nodes.map((n) => ({ ...n, demandLps: 0 }))
    expect(validasiOpsi24Jam(model, opsi()).join(' ')).toContain('berdemand')
  })

  it('menolak kontrol level yang terbalik atau di luar rentang tangki', () => {
    const model = modelTangki()
    const dasar = { mode: 'level' as const, pompaId: 'PU1', tangkiId: 'T1' }
    expect(
      validasiOpsi24Jam(model, opsi({ kontrol: { ...dasar, levelNyalaM: 2.8, levelMatiM: 1.2 } })).length,
    ).toBeGreaterThan(0)
    expect(
      validasiOpsi24Jam(model, opsi({ kontrol: { ...dasar, levelNyalaM: 0.2, levelMatiM: 3 } })).length,
    ).toBeGreaterThan(0)
    expect(
      validasiOpsi24Jam(model, opsi({ kontrol: { ...dasar, levelNyalaM: 1.2, levelMatiM: 2.8 } })),
    ).toEqual([])
    expect(
      validasiOpsi24Jam(
        model,
        opsi({ kontrol: { mode: 'level', pompaId: 'PU9', tangkiId: 'T1', levelNyalaM: 1, levelMatiM: 2 } }),
      ).length,
    ).toBeGreaterThan(0)
  })

  it('menolak pola status pompa yang seragam', () => {
    const model = modelTangki()
    expect(
      validasiOpsi24Jam(
        model,
        opsi({ kontrol: { mode: 'pola-jam', pompaId: 'PU1', statusPerJam: Array(24).fill(true) } }),
      ).length,
    ).toBeGreaterThan(0)
  })
})

describe('buatInp24Jam', () => {
  it('menempelkan pola hanya ke junction berdemand dan menyisipkan PATTERNS/TIMES', () => {
    const model = modelTangki()
    const sebelum = JSON.stringify(model)
    const inp = buatInp24Jam(model, 'Uji 24 jam', opsi())
    expect(inp).not.toBeNull()
    expect(inp).toContain('[PATTERNS]')
    expect(inp).toContain('DURATION 24:00')
    expect(inp).toContain('HYDRAULIC TIMESTEP 1:00')
    expect(inp).toContain('PATTERN TIMESTEP 1:00')
    expect(inp).toMatch(/^J1 10 1 POLA24$/m)
    expect(inp).toMatch(/^J0 11 0$/m)
    // Isi model dasar tetap sama dengan .inp steady-state.
    expect(inp).toContain('[TANKS]')
    expect(buatInpEditor(model, 'Uji 24 jam')).not.toContain('[PATTERNS]')
    expect(JSON.stringify(model)).toBe(sebelum)
  })

  it('menghindari tabrakan id pola dengan id elemen model', () => {
    const model = modelTangki()
    model.nodes.push(node('POLA24', 'junction', { elevasiM: 9, demandLps: 0.5 }))
    model.links.push(link('P3', 'J1', 'POLA24', { diameterMm: 100 }))
    const inp = buatInp24Jam(model, 'Tabrakan', opsi())
    expect(inp).toContain('_POLA24')
    expect(inp).toMatch(/^J1 10 1 _POLA24$/m)
  })

  it('menyisipkan CONTROLS level dan pola jam beserta STATUS awal', () => {
    const model = modelTangki()
    const level = buatInp24Jam(
      model,
      'Kontrol level',
      opsi({ kontrol: { mode: 'level', pompaId: 'PU1', tangkiId: 'T1', levelNyalaM: 1.2, levelMatiM: 2.8 } }),
    )
    expect(level).toContain('[CONTROLS]')
    expect(level).toContain('LINK PU1 OPEN IF NODE T1 BELOW 1.2')
    expect(level).toContain('LINK PU1 CLOSED IF NODE T1 ABOVE 2.8')

    const statusPerJam = [...Array(6).fill(false), ...Array(6).fill(true), ...Array(12).fill(false)]
    const polaJam = buatInp24Jam(
      model,
      'Pola jam',
      opsi({ kontrol: { mode: 'pola-jam', pompaId: 'PU1', statusPerJam } }),
    )
    expect(polaJam).toContain('[STATUS]')
    expect(polaJam).toContain('PU1 Closed')
    expect(polaJam).toContain('LINK PU1 OPEN AT CLOCKTIME 6:00 AM')
    expect(polaJam).toContain('LINK PU1 CLOSED AT CLOCKTIME 12:00 PM')
  })

  it('opsi tidak sah menghasilkan null', () => {
    expect(buatInp24Jam(modelTangki(), 'x', opsi({ durasiJam: 0 }))).toBeNull()
  })
})

describe('format waktu', () => {
  it('clocktime, durasi, dan label jam', () => {
    expect(formatClocktime(0)).toBe('12:00 AM')
    expect(formatClocktime(6)).toBe('6:00 AM')
    expect(formatClocktime(12)).toBe('12:00 PM')
    expect(formatClocktime(19)).toBe('7:00 PM')
    expect(formatDurasiInp(24)).toBe('24:00')
    expect(formatDurasiInp(0.25)).toBe('0:15')
    expect(labelJam(0)).toBe('00:00')
    expect(labelJam(6.5)).toBe('06:30')
    expect(labelJam(30)).toBe('Hari 2 06:00')
  })

  it('baris kontrol pola jam menangani peralihan tengah malam', () => {
    const statusPerJam = [true, ...Array(23).fill(false)]
    const { controls, status } = barisKontrolPompa({ mode: 'pola-jam', pompaId: 'PU1', statusPerJam })
    expect(status).toEqual([])
    expect(controls).toContain('LINK PU1 CLOSED AT CLOCKTIME 1:00 AM')
    expect(controls).toContain('LINK PU1 OPEN AT CLOCKTIME 12:00 AM')
  })
})

describe('ringkasan24Jam dan hasilPadaIndeks', () => {
  const hasil: HasilDeretWaktu = {
    jamList: [0, 1, 2, 3],
    nodes: new Map<string, TitikNode[]>([
      [
        'J1',
        [10, 8, 12, 9].map((tekananM) => ({ tekananM, demandLps: 1, levelTangkiM: null })),
      ],
      [
        'T1',
        [2, 0.5, 3, 4].map((levelTangkiM) => ({
          tekananM: levelTangkiM,
          demandLps: 0,
          levelTangkiM,
        })),
      ],
    ]),
    links: new Map<string, TitikLink[]>([
      [
        'PU1',
        [1, 1, 0, 0].map((status) => ({ debitLps: status ? 5 : 0, kecepatanMps: 1, status })),
      ],
    ]),
    laporan: '',
  }

  it('menemukan tekanan terendah, tangki kosong/meluber, dan jam operasi pompa', () => {
    const r = ringkasan24Jam(modelTangki(), hasil)
    expect(r.tekananTerendah).toEqual({ nodeId: 'J1', jam: 1, nilaiM: 8 })
    expect(r.tangkiKosong).toEqual([{ tangkiId: 'T1', jam: 1 }])
    expect(r.tangkiMeluber).toEqual([{ tangkiId: 'T1', jam: 3 }])
    expect(r.levelTangki).toEqual([{ tangkiId: 'T1', awalM: 2, akhirM: 4 }])
    // Status nyala pada titik jam 0 dan 1, masing-masing berlaku 1 jam.
    expect(r.jamOperasiPompa).toEqual([{ pompaId: 'PU1', jamOperasi: 2 }])
  })

  it('hasilPadaIndeks mengambil titik waktu untuk pewarnaan peta', () => {
    const titik = hasilPadaIndeks(hasil, 1)
    expect(titik.nodes.get('J1')?.tekananM).toBe(8)
    expect(titik.pipes.get('PU1')?.debitLps).toBe(5)
    expect(hasilPadaIndeks(hasil, 99).nodes.get('J1')?.tekananM).toBe(9)
  })
})

describe('EPANET nyata 24 jam', () => {
  it('level tangki berubah antar jam, tekanan deret terbaca, kontrol level mematikan dan menyalakan pompa', async () => {
    const model = modelTangki()
    const inp = buatInp24Jam(
      model,
      'Uji EPANET 24 jam',
      opsi({ kontrol: { mode: 'level', pompaId: 'PU1', tangkiId: 'T1', levelNyalaM: 1.2, levelMatiM: 2.8 } }),
    )
    expect(inp).not.toBeNull()
    const hasil = await jalankanEpanet24Jam(
      inp as string,
      model.nodes.map((n) => n.id),
      model.links.map((l) => l.id),
      ['T1'],
    )
    // Deret mencakup awal sampai akhir durasi.
    expect(hasil.jamList[0]).toBe(0)
    expect(hasil.jamList[hasil.jamList.length - 1]).toBeCloseTo(24, 6)
    expect(hasil.jamList.length).toBeGreaterThanOrEqual(25)

    const level = (hasil.nodes.get('T1') ?? []).map((t) => t.levelTangkiM)
    expect(level[0]).toBeCloseTo(2, 6)
    // Level benar-benar bergerak (bukan level awal yang konstan).
    const levelSah = level.filter((v): v is number => v !== null)
    expect(Math.max(...levelSah) - Math.min(...levelSah)).toBeGreaterThan(0.5)
    expect(levelSah.some((v) => Math.abs(v - 2.8) < 0.01)).toBe(true)

    const tekananJ1 = (hasil.nodes.get('J1') ?? []).map((t) => t.tekananM)
    expect(tekananJ1.every((v) => v !== null && Number.isFinite(v))).toBe(true)
    expect(Math.max(...(tekananJ1 as number[])) - Math.min(...(tekananJ1 as number[]))).toBeGreaterThan(0.1)

    // Demand J1 mengikuti pola: malam lebih kecil dari puncak pagi.
    const demandJ1 = hasil.nodes.get('J1') ?? []
    const padaJam = (jam: number) => demandJ1[hasil.jamList.findIndex((j) => Math.abs(j - jam) < 1e-9)]
    expect(padaJam(2)?.demandLps).toBeCloseTo(0.25, 6)
    expect(padaJam(7)?.demandLps).toBeCloseTo(1.8, 6)

    // Kontrol level: pompa pernah mati dan pernah nyala lagi.
    const statusPompa = (hasil.links.get('PU1') ?? []).map((t) => t.status)
    expect(statusPompa).toContain(0)
    expect(statusPompa).toContain(1)
    const ringkasan = ringkasan24Jam(model, hasil)
    expect(ringkasan.jamOperasiPompa[0].jamOperasi).toBeGreaterThan(0)
    expect(ringkasan.jamOperasiPompa[0].jamOperasi).toBeLessThan(24)
    // J0 elevasinya paling tinggi, jadi tekanannya yang terendah.
    expect(ringkasan.tekananTerendah?.nodeId).toBe('J0')
  })

  it('pola status pompa per jam mematikan pompa pada jam yang ditentukan', async () => {
    const model = modelTangki()
    // Tangki besar supaya tidak penuh selama pompa nyala terus di luar jam mati.
    model.nodes = model.nodes.map((n) =>
      n.id === 'T1' && n.tank ? { ...n, tank: { ...n.tank, diameterM: 20, levelMaksM: 6 } } : n,
    )
    const statusPerJam = [...Array(6).fill(true), ...Array(6).fill(false), ...Array(12).fill(true)]
    const inp = buatInp24Jam(
      model,
      'Uji pola jam pompa',
      opsi({ kontrol: { mode: 'pola-jam', pompaId: 'PU1', statusPerJam } }),
    )
    expect(inp).not.toBeNull()
    const hasil = await jalankanEpanet24Jam(inp as string, ['J1', 'T1'], ['PU1'], ['T1'])
    const statusPadaJam = (jam: number) =>
      hasil.links.get('PU1')?.[hasil.jamList.findIndex((j) => Math.abs(j - jam) < 1e-9)]?.status
    expect(statusPadaJam(0)).toBe(1)
    expect(statusPadaJam(8)).toBe(0)
    expect(statusPadaJam(13)).toBe(1)
  })
})
