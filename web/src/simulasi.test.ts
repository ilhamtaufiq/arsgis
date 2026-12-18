import { describe, expect, it } from 'vitest'
import {
  ASUMSI_DEFAULT,
  InpTidakValid,
  bangunModel,
  hasilCsv,
  kekasaranDariMaterial,
  parseInp,
  petakanKeAset,
  terapkanElevasiDem,
} from './simulasi'
import { jalankanEpanet } from './epanetRun'
import type { FeatureType, PipeFeature } from './types'

function fitur(
  id: number,
  jenis: FeatureType,
  geometry: PipeFeature['geometry'],
  props: Partial<PipeFeature['properties']> = {},
): PipeFeature {
  return {
    type: 'Feature',
    id,
    geometry,
    properties: {
      network_id: 7,
      feature_type: jenis,
      nama: null,
      diameter_mm: null,
      material: null,
      tahun_pasang: null,
      kondisi: null,
      status: 'aktif',
      fungsi: null,
      ...props,
    },
  }
}

// Jaringan contoh: reservoir di barat, dua ruas pipa ke timur, SR di ujung.
// Koordinat sekitar Cianjur; 0,001 derajat bujur kira-kira 110 m.
const A: [number, number] = [107.14, -6.82]
const B: [number, number] = [107.145, -6.82]
const C: [number, number] = [107.15, -6.82]

function jaringanContoh(): PipeFeature[] {
  return [
    fitur(1, 'reservoir', { type: 'Point', coordinates: A }, { nama: 'Reservoir contoh', elevasi_m: 30 }),
    fitur(2, 'pipa', { type: 'LineString', coordinates: [A, B] }, { diameter_mm: 100, material: 'PVC' }),
    fitur(3, 'pipa', { type: 'LineString', coordinates: [B, C] }, { diameter_mm: 50, material: 'GIP' }),
    fitur(4, 'sr', { type: 'Point', coordinates: [C[0] + 0.0002, C[1]] }),
    fitur(5, 'sr', { type: 'Point', coordinates: [C[0] + 0.0003, C[1]] }),
    fitur(6, 'valve', { type: 'Point', coordinates: B }),
  ]
}

describe('kekasaranDariMaterial', () => {
  it('memetakan material ke koefisien Hazen-Williams', () => {
    expect(kekasaranDariMaterial('PVC')).toBe(140)
    expect(kekasaranDariMaterial('HDPE')).toBe(140)
    expect(kekasaranDariMaterial('GIP')).toBe(120)
    expect(kekasaranDariMaterial('DCI')).toBe(130)
    expect(kekasaranDariMaterial(null)).toBe(130)
    expect(kekasaranDariMaterial('tidak dikenal')).toBe(130)
  })
})

describe('bangunModel', () => {
  it('menurunkan junction dari ujung pipa dan menyambungkan sumber', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: 11,
      namaUnit: 'Unit contoh',
    })
    expect(model.kesalahan).toEqual([])
    expect(model.statistik.jumlahJunction).toBe(3)
    expect(model.statistik.jumlahSumber).toBe(1)
    // 2 pipa aset + 1 pipa penghubung sumber.
    expect(model.pipes).toHaveLength(3)
    expect(model.pipes.filter((p) => p.penghubungSumber)).toHaveLength(1)
    expect(model.networkId).toBe(7)
    expect(model.unitSpamId).toBe(11)
  })

  it('mengalokasikan demand SR ke junction terdekat', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    expect(model.statistik.srTeralokasi).toBe(2)
    expect(model.statistik.demandTotalLps).toBeCloseTo(2 * ASUMSI_DEFAULT.demandPerSrLps)
    const ujung = model.nodes.find((n) => Math.abs(n.lng - C[0]) < 1e-9)
    expect(ujung?.demandLps).toBeCloseTo(2 * ASUMSI_DEFAULT.demandPerSrLps)
  })

  it('mencatat valve sebagai belum dimodelkan', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    expect(model.belumDimodelkan).toEqual([{ jenis: 'valve', label: 'Katup (valve)', jumlah: 1 }])
  })

  it('memakai diameter asumsi dengan peringatan bila diameter kosong', () => {
    const fiturTanpaDiameter = jaringanContoh().map((f) =>
      f.id === 3 ? { ...f, properties: { ...f.properties, diameter_mm: null } } : f,
    )
    const model = bangunModel(fiturTanpaDiameter, ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    expect(model.statistik.pipaDiameterAsumsi).toBe(1)
    expect(model.pipes.find((p) => p.id === 'P3')?.diameterMm).toBe(ASUMSI_DEFAULT.diameterAsumsiMm)
    expect(model.peringatan.some((p) => p.includes('diameter asumsi'))).toBe(true)
  })

  it('mengeluarkan komponen terputus dari sumber dan melaporkannya', () => {
    const jauh: [number, number] = [107.2, -6.85]
    const jauh2: [number, number] = [107.205, -6.85]
    const model = bangunModel(
      [
        ...jaringanContoh(),
        fitur(9, 'pipa', { type: 'LineString', coordinates: [jauh, jauh2] }, { diameter_mm: 50, material: 'PVC' }),
      ],
      ASUMSI_DEFAULT,
      'Uji',
      { networkId: 7, unitSpamId: null, namaUnit: null },
    )
    expect(model.statistik.pipaTerputusDariSumber).toBe(1)
    expect(model.pipes.some((p) => p.id === 'P9')).toBe(false)
    expect(model.peringatan.some((p) => p.includes('tidak terhubung ke sumber'))).toBe(true)
  })

  it('menolak jaringan tanpa sumber tersambung', () => {
    const tanpaSumber = jaringanContoh().filter((f) => f.properties.feature_type !== 'reservoir')
    const model = bangunModel(tanpaSumber, ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    expect(model.kesalahan.some((k) => k.includes('sumber'))).toBe(true)
  })

  it('menghasilkan .inp dengan section kunci', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    for (const section of ['[JUNCTIONS]', '[RESERVOIRS]', '[PIPES]', '[OPTIONS]', '[COORDINATES]', '[END]']) {
      expect(model.inp).toContain(section)
    }
    expect(model.inp).toContain('UNITS LPS')
    expect(model.inp).toContain('S1 30')
  })
})

const INP_CONTOH = `[TITLE]
Contoh impor
[JUNCTIONS]
J1 10 0.5
J2 12 0
[RESERVOIRS]
R1 40
[TANKS]
T1 20 2 0.5 3 4 0
[PIPES]
P1 R1 J1 500 100 140 0 Open
P2 J1 J2 300 50 130 0 Open
[PUMPS]
PU1 J2 T1 HEAD C1
[VALVES]
V1 J1 J2 50 PRV 20 0
[COORDINATES]
R1 107.140 -6.820
J1 107.145 -6.820
J2 107.150 -6.820
T1 107.155 -6.820
[END]
`

describe('parseInp', () => {
  it('mem-parse node, link, dan koordinat', () => {
    const model = parseInp(INP_CONTOH)
    expect(model.judul).toBe('Contoh impor')
    expect(model.nodes).toHaveLength(4)
    expect(model.links).toHaveLength(4)
    expect(model.koordinatGeografis).toBe(true)
    expect(model.nodes.find((n) => n.id === 'J1')?.demandLps).toBe(0.5)
  })

  it('menolak berkas tanpa section kunci', () => {
    expect(() => parseInp('ini bukan inp')).toThrow(InpTidakValid)
    expect(() => parseInp('[JUNCTIONS]\nJ1 0 0\n')).toThrow(InpTidakValid)
  })

  it('memperingatkan koordinat kasar 3 desimal termasuk trailing zero, node bertumpuk, dan membersihkan titik belok ganda', () => {
    // Pola sintetis meniru berkas Pamoyanan: bujur/lintang benar tetapi
    // hanya 3 desimal, node bertumpuk, vertices duplikat dan sama ujung.
    const kasar = `[JUNCTIONS]
2 324 0
5 278 0
8 277 0.5
[RESERVOIRS]
R1 335
4 305
[PIPES]
1 R1 2 100 90 140 0 Open
5 5 8 500 50 140 0 Open
14 2 4 600 63 140 0 Open
[COORDINATES]
2 107.185 -7.313
5 107.186 -7.315
8 107.190 -7.318
R1 107.185 -7.313
4 107.186 -7.314
[VERTICES]
5 107.187 -7.316
5 107.187 -7.316
5 107.190 -7.318
14 107.185 -7.313
14 107.185 -7.313
14 107.186 -7.314
[END]
`
    const model = parseInp(kasar)
    expect(model.koordinatGeografis).toBe(true)
    const gabung = model.peringatan.join(' ')
    expect(gabung).toMatch(/hanya 3 angka desimal/)
    expect(gabung).toMatch(/sekitar 100 m/)
    expect(gabung).toMatch(/6-7 angka desimal/)
    expect(gabung).toMatch(/bertumpuk/)
    expect(gabung).toContain('2 dan R1')
    expect(gabung).toMatch(/titik belok ganda/)
    // Duplikat berurutan dan titik sama ujung dibuang dari geometri.
    expect(model.links.find((l) => l.id === '5')?.vertices).toEqual([[107.187, -7.316]])
    expect(model.links.find((l) => l.id === '14')?.vertices).toEqual([])
    // Teks .inp asli tidak diubah.
    expect(model.inp).toBe(kasar)
    // Pemetaan aset konsisten tanpa titik ganda.
    const { aset } = petakanKeAset(model)
    const pipa5 = aset.find((a) => a.nama === '5')
    expect(pipa5?.geometry.coordinates).toEqual([
      [107.186, -7.315],
      [107.187, -7.316],
      [107.19, -7.318],
    ])
  })

  it('koordinat 6 desimal tidak memicu peringatan presisi', () => {
    const presisi = INP_CONTOH.replace(/(107\.\d{3}) (-6\.\d{3})/g, '$1000 $2000')
    const model = parseInp(presisi)
    expect(model.peringatan.some((p) => p.includes('angka desimal'))).toBe(false)
  })

  it('koordinat bukan geografis tidak ditambah peringatan presisi', () => {
    const lokal = INP_CONTOH.replace('107.140 -6.820', '500000 9245000')
    const model = parseInp(lokal)
    expect(model.peringatan.some((p) => p.includes('angka desimal'))).toBe(false)
  })

  it('menandai koordinat bukan lat/lng', () => {
    const lokal = INP_CONTOH.replace('107.140 -6.820', '500000 9245000')
    const model = parseInp(lokal)
    expect(model.koordinatGeografis).toBe(false)
    expect(model.peringatan.some((p) => p.includes('bukan bujur/lintang'))).toBe(true)
  })
})

describe('petakanKeAset', () => {
  it('memetakan pipe/reservoir/tank/pump/valve/junction ber-demand', () => {
    const { aset, perJenis } = petakanKeAset(parseInp(INP_CONTOH))
    expect(perJenis).toEqual({ sr: 1, reservoir: 1, menara_air: 1, pipa: 2, pompa: 1, valve: 1 })
    // Junction demand 0 (J2) tidak menjadi aset titik.
    expect(aset.some((a) => a.nama === 'J2' && a.feature_type === 'sr')).toBe(false)
    const pipa = aset.find((a) => a.feature_type === 'pipa' && a.nama === 'P1')
    expect(pipa?.diameter_mm).toBe(100)
    expect(pipa?.extra.sumber).toBe('impor_epanet')
    const tank = aset.find((a) => a.feature_type === 'menara_air')
    expect(tank?.kapasitas_m3).toBeCloseTo(Math.PI * 4 * 2.5, 1)
  })
})

describe('hasilCsv', () => {
  it('menulis ringkasan node dan pipa', () => {
    const csv = hasilCsv(
      [{ id: 'J1', jenis: 'junction', elevasiM: 10, demandLps: 0.5, tekananM: 25.5 }],
      [{ id: 'P1', dari: 'R1', ke: 'J1', panjangM: 500, diameterMm: 100, debitLps: 0.5, kecepatanMps: 0.064 }],
    )
    expect(csv).toContain('J1;junction;10,000;0,500;25,500')
    expect(csv).toContain('P1;R1;J1;500,000;100,000;0,500;0,064')
  })
})

describe('jalankanEpanet', () => {
  it('menjalankan mesin EPANET dan menghasilkan tekanan masuk akal', async () => {
    const model = bangunModel(jaringanContoh(), { ...ASUMSI_DEFAULT, demandPerSrLps: 0.5 }, 'Uji', {
      networkId: 7,
      unitSpamId: null,
      namaUnit: null,
    })
    const hasil = await jalankanEpanet(
      model.inp,
      model.nodes.map((n) => n.id),
      model.pipes.map((p) => p.id),
    )
    const junctionIds = new Set(model.nodes.filter((n) => n.jenis === 'junction').map((n) => n.id))
    const tekanan = [...hasil.nodes.values()].filter((n) => junctionIds.has(n.id)).map((n) => n.tekananM ?? NaN)
    // Head sumber 30 m. Junction di titik reservoir berelevasi 30 m (tekanan
    // mendekati nol), junction lain di bawahnya bertekanan positif < 30 m.
    expect(Math.max(...tekanan)).toBeLessThanOrEqual(30)
    expect(Math.max(...tekanan)).toBeGreaterThan(20)
    expect(Math.min(...tekanan)).toBeGreaterThan(-0.01)
    expect(hasil.pipes.get('P2')?.debitLps).toBeCloseTo(1, 1)
    expect(hasil.laporan).toContain('E P A N E T')
  })
})


describe('terapkanElevasiDem (panel simulasi)', () => {
  it('junction tanpa elevasi aset diisi DEM, yang gagal tetap 0 dan dilaporkan', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: 11,
      namaUnit: 'Unit contoh',
    })
    const kosong = model.nodes.filter((n) => n.jenis === 'junction' && n.elevasiM === null)
    expect(kosong.length).toBeGreaterThan(0)
    // Satu junction berhasil terdeteksi, sisanya gagal (null).
    const hasil = new Map<string, number | null>(
      kosong.map((n, i) => [n.id, i === 0 ? 612.3 : null]),
    )
    const berikut = terapkanElevasiDem(model, hasil, ASUMSI_DEFAULT)
    const terisi = berikut.nodes.find((n) => n.id === kosong[0].id)
    expect(terisi?.elevasiM).toBe(612.3)
    expect(terisi?.elevasiDariDem).toBe(true)
    expect(berikut.statistik.elevasiDariDem).toBe(1)
    expect(berikut.statistik.nodeTanpaElevasi).toBe(kosong.length - 1)
    expect(berikut.inp).toContain(`${kosong[0].id} 612.3`)
    // Peringatan lama diganti ringkasan asal elevasi.
    expect(berikut.peringatan.some((p) => p.includes('tidak punya elevasi (dianggap 0 m)'))).toBe(false)
    expect(berikut.peringatan.some((p) => p.includes('dari DEM Copernicus 90 m'))).toBe(true)
    expect(berikut.peringatan.some((p) => p.includes('tetap dianggap 0 m'))).toBe(true)
  })

  it('elevasi dari aset tidak ditimpa hasil DEM', () => {
    const model = bangunModel(jaringanContoh(), ASUMSI_DEFAULT, 'Uji', {
      networkId: 7,
      unitSpamId: 11,
      namaUnit: 'Unit contoh',
    })
    const berelevasi = model.nodes.find((n) => n.jenis === 'junction' && n.elevasiM !== null)
    expect(berelevasi).toBeDefined()
    const berikut = terapkanElevasiDem(
      model,
      new Map([[berelevasi!.id, 999]]),
      ASUMSI_DEFAULT,
    )
    expect(berikut.nodes.find((n) => n.id === berelevasi!.id)?.elevasiM).toBe(berelevasi!.elevasiM)
    expect(berikut.statistik.elevasiDariAset).toBeGreaterThan(0)
  })
})
