import { describe, expect, it } from 'vitest'
import {
  KEADAAN_AWAL,
  buatInpEditor,
  reducerEditor,
  type LinkEditor,
  type ModelEditor,
  type NodeEditor,
} from './editorModel'
import { jalankanEpanet } from './epanetRun'
import {
  AMBANG_DEFAULT,
  analisisRekomendasi,
  buatVarian,
  diameterNaikMm,
  elemenBerubahRekomendasi,
  keadaanUmpanBalik,
  perbandinganTerapkan,
  diameterTurunMm,
  gradienHeadlossMPerKm,
  hampirBerhasil,
  langkahManual,
  nilaiVarian,
  rekomendasiUntukTemuan,
  ringkasHasilUji,
  sisipPrv,
  type HasilUntukAnalisis,
  type RekomendasiTeruji,
  type Temuan,
} from './rekomendasi'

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

function hasil(
  tekanan: Record<string, number>,
  link: Record<string, { debitLps: number; kecepatanMps: number }>,
): HasilUntukAnalisis {
  return {
    nodes: new Map(Object.entries(tekanan).map(([id, tekananM]) => [id, { id, tekananM, demandLps: 1 }])),
    pipes: new Map(Object.entries(link).map(([id, h]) => [id, { id, ...h }])),
  }
}

const modelDasar: ModelEditor = {
  nodes: [node('R1', 'reservoir'), node('J1', 'junction', { lng: 107.15 }), node('J2', 'junction', { lng: 107.16 })],
  links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2')],
}

describe('analisisRekomendasi', () => {
  it('menandai tekanan negatif kritis, rendah dan tinggi peringatan, reservoir bukan temuan', () => {
    const a = analisisRekomendasi(
      modelDasar,
      hasil({ R1: 200, J1: -2, J2: 5 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(a.temuan.map((t) => [t.elemenId, t.jenis, t.keparahan])).toEqual([
      ['J1', 'tekananNegatif', 'kritis'],
      ['J2', 'tekananRendah', 'peringatan'],
    ])
    expect(a.ringkasan).toMatchObject({ kritis: 1, peringatan: 1, tekananMinM: -2, tekananMaksM: 5 })

    const tinggi = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 75, J2: 120 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(tinggi.temuan.map((t) => [t.elemenId, t.keparahan])).toEqual([
      ['J2', 'kritis'],
      ['J1', 'peringatan'],
    ])
  })

  it('kecepatan dan headloss: pipa tertutup serta debit nol tidak berisik', () => {
    const model: ModelEditor = {
      nodes: modelDasar.nodes,
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2', { status: 'tutup' })],
    }
    const a = analisisRekomendasi(
      model,
      hasil(
        { J1: 20, J2: 20 },
        {
          P1: { debitLps: 0, kecepatanMps: 0 },
          P2: { debitLps: 5, kecepatanMps: 4 },
        },
      ),
    )
    expect(a.temuan).toEqual([])

    const cepat = analisisRekomendasi(
      modelDasar,
      hasil(
        { J1: 20, J2: 20 },
        {
          P1: { debitLps: 3, kecepatanMps: 1.6 },
          P2: { debitLps: 0.2, kecepatanMps: 0.1 },
        },
      ),
    )
    expect(cepat.temuan.some((t) => t.jenis === 'kecepatanTinggi' && t.elemenId === 'P1')).toBe(true)
    expect(cepat.temuan.some((t) => t.jenis === 'headlossTinggi' && t.elemenId === 'P1')).toBe(true)
    expect(cepat.temuan.some((t) => t.jenis === 'kecepatanRendah' && t.keparahan === 'info')).toBe(true)
  })

  it('ambang kustom mengubah temuan dan gradien headloss masuk akal', () => {
    const h = hasil(
      { J1: 12, J2: 20 },
      { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } },
    )
    expect(analisisRekomendasi(modelDasar, h).temuan.filter((t) => t.jenis === 'tekananRendah')).toEqual([])
    const ketat = analisisRekomendasi(modelDasar, h, { ...AMBANG_DEFAULT, tekananMinM: 15 })
    expect(ketat.temuan.some((t) => t.jenis === 'tekananRendah' && t.elemenId === 'J1')).toBe(true)
    // Q 2 L/detik, d 50 mm, C 130: sekitar 28 m/km.
    expect(gradienHeadlossMPerKm(pipa('PX', 'R1', 'J1'), 2)).toBeGreaterThan(25)
    expect(gradienHeadlossMPerKm(pipa('PX', 'R1', 'J1'), 2)).toBeLessThan(32)
    expect(gradienHeadlossMPerKm(pipa('PX', 'R1', 'J1'), 0)).toBe(0)
  })
})

describe('buatVarian', () => {
  it('ukuran pasaran naik dan turun satu tingkat', () => {
    expect(diameterNaikMm(50)).toBe(63)
    expect(diameterNaikMm(55)).toBe(63)
    expect(diameterNaikMm(315)).toBeNull()
    expect(diameterTurunMm(50)).toBe(40)
    expect(diameterTurunMm(20)).toBeNull()
  })

  it('membangkitkan naik diameter, kombinasi, dan head reservoir dari tekanan rendah', () => {
    const h = hasil(
      { J1: 5, J2: -1 },
      { P1: { debitLps: 3, kecepatanMps: 1.6 }, P2: { debitLps: 2.5, kecepatanMps: 1.3 } },
    )
    const analisis = analisisRekomendasi(modelDasar, h)
    const varian = buatVarian(modelDasar, h, analisis)
    const id = varian.map((v) => v.id)
    expect(id).toContain('naik-P1')
    expect(id).toContain('naik-kombinasi')
    expect(id).toContain('head-plus-5')
    expect(id).toContain('head-plus-10')
    const kombinasi = varian.find((v) => v.id === 'naik-kombinasi')
    expect(kombinasi?.model.links.every((l) => l.diameterMm === 63)).toBe(true)
    // Model pengguna tidak berubah selama pembangkitan varian.
    expect(modelDasar.links.every((l) => l.diameterMm === 50)).toBe(true)
    expect(modelDasar.nodes.find((n) => n.id === 'R1')?.headM).toBe(30)
  })

  it('sisip PRV membelah pipa pengumpan klaster tekanan tinggi dengan ID unik', () => {
    const h = hasil(
      { J1: 80, J2: 75 },
      { P1: { debitLps: 2, kecepatanMps: 1 }, P2: { debitLps: 1, kecepatanMps: 0.5 } },
    )
    const varian = buatVarian(modelDasar, h, analisisRekomendasi(modelDasar, h))
    const prv = varian.find((v) => v.id.startsWith('prv-'))
    expect(prv).toBeDefined()
    const katup = prv?.model.links.filter((l) => l.jenis === 'katup') ?? []
    expect(katup).toHaveLength(1)
    expect(katup[0].katup).toEqual({ jenis: 'PRV', setting: AMBANG_DEFAULT.tekananMaksM })
    const semuaId = [...prv!.model.nodes.map((n) => n.id), ...prv!.model.links.map((l) => l.id)]
    expect(new Set(semuaId).size).toBe(semuaId.length)
    // Semua link menunjuk node yang ada.
    const idNode = new Set(prv!.model.nodes.map((n) => n.id))
    expect(prv!.model.links.every((l) => idNode.has(l.dari) && idNode.has(l.ke))).toBe(true)
    expect(sisipPrv(modelDasar, 'TIDAK-ADA', 60)).toBeNull()
  })

  it('turun diameter untuk kecepatan rendah', () => {
    const model: ModelEditor = {
      nodes: modelDasar.nodes,
      links: [pipa('P1', 'R1', 'J1', { diameterMm: 160 }), pipa('P2', 'J1', 'J2')],
    }
    const h = hasil(
      { J1: 20, J2: 20 },
      { P1: { debitLps: 0.5, kecepatanMps: 0.02 }, P2: { debitLps: 0.5, kecepatanMps: 0.25 } },
    )
    const varian = buatVarian(model, h, analisisRekomendasi(model, h))
    const turun = varian.find((v) => v.id === 'turun-P1')
    expect(turun?.model.links.find((l) => l.id === 'P1')?.diameterMm).toBe(125)
  })
})

describe('nilaiVarian dan terapkan', () => {
  it('menolak varian yang menambah temuan kritis baru walau skor turun', () => {
    const awal = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 5, J2: 5 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const varian = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 20, J2: -1 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const nilai = nilaiVarian(awal, varian)
    expect(nilai.diterima).toBe(false)
    expect(nilai.alasanTolak).toContain('J2')

    const membaik = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 15, J2: 12 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(nilaiVarian(awal, membaik).diterima).toBe(true)
    expect(nilaiVarian(awal, awal).diterima).toBe(false)
  })

  it('terapkan varian adalah satu langkah undo', () => {
    let k = { ...KEADAAN_AWAL, model: modelDasar }
    const varianModel: ModelEditor = {
      ...modelDasar,
      links: modelDasar.links.map((l) => ({ ...l, diameterMm: 63 })),
    }
    k = reducerEditor(k, { tipe: 'terapkanModel', model: varianModel })
    expect(k.model.links[0].diameterMm).toBe(63)
    expect(k.lampau).toHaveLength(1)
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model).toBe(modelDasar)
  })
})

describe('uji skenario EPANET sungguhan', () => {
  it('naik diameter pipa penghambat terbukti memperbaiki skor tekanan rendah', async () => {
    const model: ModelEditor = {
      nodes: [
        node('R1', 'reservoir', { headM: 30 }),
        node('J1', 'junction', { lng: 107.15, elevasiM: 25, demandLps: 2 }),
      ],
      links: [pipa('P1', 'R1', 'J1', { diameterMm: 50, panjangManualM: 1000 })],
    }
    const jalankan = async (m: ModelEditor) =>
      jalankanEpanet(buatInpEditor(m, 'uji rekomendasi'), m.nodes.map((n) => n.id), m.links.map((l) => l.id))

    const hAwal = await jalankan(model)
    const analisisAwal = analisisRekomendasi(model, hAwal)
    expect(analisisAwal.temuan.some((t) => t.jenis === 'tekananNegatif' || t.jenis === 'tekananRendah')).toBe(true)

    const varian = buatVarian(model, hAwal, analisisAwal)
    const naik = varian.find((v) => v.id === 'naik-P1')
    expect(naik).toBeDefined()
    const hVarian = await jalankan(naik!.model)
    const analisisVarian = analisisRekomendasi(naik!.model, hVarian)
    const nilai = nilaiVarian(analisisAwal, analisisVarian)
    expect(nilai.diterima).toBe(true)
    expect(analisisVarian.ringkasan.tekananMinM ?? -999).toBeGreaterThan(analisisAwal.ringkasan.tekananMinM ?? -999)
  })
})


describe('hasil uji gagal yang ramah', () => {
  const varianContoh = (id: string) => ({
    id,
    judul: `Varian ${id}`,
    tindakan: [`Tindakan ${id}`],
    model: modelDasar,
  })

  it('ringkasan membedakan diterima, ditolak, gagal teknis, dan batal sebagian', () => {
    const awal = analisisRekomendasi(
      modelDasar,
      hasil({ J1: -20, J2: 5 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const kritisBaru = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 20, J2: -1 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const penilaian = nilaiVarian(awal, kritisBaru)
    expect(penilaian.kritisBaru.map((t) => t.elemenId)).toEqual(['J2'])
    const rincian = [
      { varian: varianContoh('a'), keadaan: 'ditolak' as const, analisis: kritisBaru, penilaian, galat: null },
      { varian: varianContoh('b'), keadaan: 'gagalTeknis' as const, analisis: null, penilaian: null, galat: 'EPANET error' },
    ]
    expect(hampirBerhasil(rincian[0])).toBe(true)
    expect(ringkasHasilUji(rincian, 5, true)).toEqual({
      total: 5,
      selesai: 2,
      diterima: 0,
      ditolak: 1,
      gagalTeknis: 1,
      dibatalkan: true,
      tanpaVarian: false,
    })
    expect(ringkasHasilUji([], 0, false).tanpaVarian).toBe(true)
    // Batal yang kebetulan sesudah semua selesai bukan batal sebagian.
    expect(ringkasHasilUji(rincian, 2, true).dibatalkan).toBe(false)
  })

  it('langkah manual mengikuti jenis temuan terparah', () => {
    const rendah = analisisRekomendasi(
      modelDasar,
      hasil({ J1: -2, J2: 20 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const saranRendah = langkahManual(rendah)
    expect(saranRendah.temuan?.elemenId).toBe('J1')
    expect(saranRendah.langkah.join(' ')).toContain('elevasi')
    expect(saranRendah.langkah.join(' ')).toContain('Simulasikan ulang')

    const tinggi = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 80, J2: 20 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(langkahManual(tinggi).langkah.join(' ')).toContain('PRV')

    const cepat = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 20, J2: 20 }, { P1: { debitLps: 5, kecepatanMps: 2.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(langkahManual(cepat).judul).toContain('P1')

    const bersih = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 20, J2: 20 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    expect(langkahManual(bersih).langkah).toEqual([])
  })
})

describe('umpan balik setelah rekomendasi diterapkan', () => {
  it('elemen berubah: pipa diameter, head reservoir, dan katup PRV baru paling depan', () => {
    const naikDiameter: ModelEditor = {
      ...modelDasar,
      links: modelDasar.links.map((l) => (l.id === 'P1' ? { ...l, diameterMm: 63 } : l)),
    }
    expect(elemenBerubahRekomendasi(modelDasar, naikDiameter)).toEqual([
      { kind: 'link', id: 'P1', baru: false },
    ])

    const naikHead: ModelEditor = {
      ...modelDasar,
      nodes: modelDasar.nodes.map((n) => (n.id === 'R1' ? { ...n, headM: 40 } : n)),
    }
    expect(elemenBerubahRekomendasi(modelDasar, naikHead)).toEqual([
      { kind: 'node', id: 'R1', baru: false },
    ])

    const prv = sisipPrv(modelDasar, 'P1', 60)
    expect(prv).not.toBeNull()
    const elemenPrv = elemenBerubahRekomendasi(modelDasar, prv!)
    // Katup baru dipilih lebih dulu; pipa asal yang dibelah tidak ikut.
    expect(elemenPrv[0].kind).toBe('link')
    expect(prv!.links.find((l) => l.id === elemenPrv[0].id)?.jenis).toBe('katup')
    expect(elemenPrv[0].baru).toBe(true)
    expect(elemenPrv.map((e) => e.id)).not.toContain('P1')

    expect(elemenBerubahRekomendasi(modelDasar, modelDasar)).toEqual([])
  })

  it('keadaan banner mengikuti sidik model: menunggu, selesai, berubah lagi, dibatalkan', () => {
    const dasar = { sidikSebelum: 'awal', sidikSesudah: 'varian', sidikSaatSimulasi: null }
    expect(keadaanUmpanBalik({ ...dasar, sidikSekarang: 'varian' })).toBe('menungguSimulasi')
    expect(
      keadaanUmpanBalik({ ...dasar, sidikSekarang: 'varian', sidikSaatSimulasi: 'varian' }),
    ).toBe('selesai')
    expect(keadaanUmpanBalik({ ...dasar, sidikSekarang: 'awal' })).toBe('dibatalkan')
    expect(keadaanUmpanBalik({ ...dasar, sidikSekarang: 'edit-manual' })).toBe('berubahLagi')
    expect(
      keadaanUmpanBalik({ ...dasar, sidikSekarang: 'edit-manual', sidikSaatSimulasi: 'edit-manual' }),
    ).toBe('berubahLagiSelesai')
    // Selesai lalu diedit manual: perbandingan janji tidak lagi ditampilkan.
    expect(
      keadaanUmpanBalik({ ...dasar, sidikSekarang: 'edit-manual', sidikSaatSimulasi: 'varian' }),
    ).toBe('berubahLagi')
    // Urungkan lalu Ulangi sesudah simulasi ulang: kembali selesai.
    expect(
      keadaanUmpanBalik({ ...dasar, sidikSekarang: 'varian', sidikSaatSimulasi: 'varian' }),
    ).toBe('selesai')
  })

  it('perbandingan sebelum, janji, dan hasil nyata dari analisis existing', () => {
    const sebelum = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 1.2, J2: 51.7 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const janji = analisisRekomendasi(
      modelDasar,
      hasil({ J1: 6, J2: 51.7 }, { P1: { debitLps: 1, kecepatanMps: 0.5 }, P2: { debitLps: 1, kecepatanMps: 0.5 } }),
    )
    const belum = perbandinganTerapkan(sebelum, janji, null)
    expect(belum.sesuaiJanji).toBe(false)
    expect(belum.baris[0]).toMatchObject({ label: 'Tekanan terendah', sebelum: 1.2, janji: 6, nyata: null })

    const sesuai = perbandinganTerapkan(sebelum, janji, janji)
    expect(sesuai.sesuaiJanji).toBe(true)
    expect(sesuai.baris.map((b) => b.label)).toEqual([
      'Tekanan terendah',
      'Tekanan tertinggi',
      'Temuan kritis',
      'Total temuan',
      'Skor pelanggaran',
    ])

    const berbeda = perbandinganTerapkan(sebelum, janji, sebelum)
    expect(berbeda.sesuaiJanji).toBe(false)
  })
})

describe('rekomendasiUntukTemuan', () => {
  function temuanContoh(ubah: Partial<Temuan> = {}): Temuan {
    return {
      kunci: 'tekananRendah:J1',
      jenis: 'tekananRendah',
      keparahan: 'peringatan',
      elemenKind: 'node',
      elemenId: 'J1',
      nilai: 1.2,
      satuan: 'm',
      ambang: 10,
      penjelasan: 'Tekanan rendah.',
      ...ubah,
    }
  }

  function rekContoh(id: string, temuanVarian: Temuan[], perbaikanSkor = 10): RekomendasiTeruji {
    return {
      varian: { id, judul: `Varian ${id}`, tindakan: [`Tindakan ${id}`], model: modelDasar },
      analisis: {
        temuan: temuanVarian,
        ringkasan: { kritis: 0, peringatan: temuanVarian.length, info: 0, total: temuanVarian.length, tekananMinM: null, tekananMaksM: null, kecepatanMaksMps: null },
        skor: 0,
      },
      penilaian: { diterima: true, perbaikanSkor, alasanTolak: null, kritisBaru: [] },
    }
  }

  it('temuan link mengutamakan varian langsung pada pipa itu', () => {
    const temuan = temuanContoh({
      kunci: 'headlossTinggi:P1', jenis: 'headlossTinggi', elemenKind: 'link', elemenId: 'P1',
      nilai: 18, satuan: 'm/km', ambang: 10,
    })
    const langsung = rekContoh('naik-P1', [{ ...temuan, nilai: 12 }], 5)
    const kombinasi = rekContoh('naik-kombinasi', [], 50)
    const hasilPilih = rekomendasiUntukTemuan(temuan, [kombinasi, langsung])
    expect(hasilPilih?.rekomendasi.varian.id).toBe('naik-P1')
    expect(hasilPilih?.nilaiPrediksi).toBe(12)
    expect(hasilPilih?.terselesaikan).toBe(false)
  })

  it('temuan node memilih varian yang menyelesaikan, prediksi null bila temuan hilang', () => {
    const temuan = temuanContoh()
    const sebagian = rekContoh('naik-P1', [{ ...temuan, nilai: 6 }], 90)
    const selesai = rekContoh('head-plus-10', [], 10)
    const hasilPilih = rekomendasiUntukTemuan(temuan, [sebagian, selesai])
    expect(hasilPilih?.rekomendasi.varian.id).toBe('head-plus-10')
    expect(hasilPilih?.nilaiPrediksi).toBeNull()
    expect(hasilPilih?.terselesaikan).toBe(true)
  })

  it('tekanan negatif yang membaik menjadi tekanan rendah belum terselesaikan', () => {
    const temuan = temuanContoh({
      kunci: 'tekananNegatif:J1', jenis: 'tekananNegatif', keparahan: 'kritis', nilai: -5, ambang: 0,
    })
    const penerus = temuanContoh({ nilai: 4 })
    const hasilPilih = rekomendasiUntukTemuan(temuan, [rekContoh('head-plus-5', [penerus])])
    expect(hasilPilih?.nilaiPrediksi).toBe(4)
    expect(hasilPilih?.terselesaikan).toBe(false)
  })

  it('tidak membaik atau bergeser ke sisi berlawanan menghasilkan null', () => {
    const temuan = temuanContoh()
    expect(rekomendasiUntukTemuan(temuan, [rekContoh('naik-P2', [{ ...temuan, nilai: 1.2 }])])).toBeNull()
    expect(rekomendasiUntukTemuan(temuan, [rekContoh('naik-P2', [{ ...temuan, nilai: 0.5 }])])).toBeNull()
    const jadiTinggi = temuanContoh({
      kunci: 'tekananTinggi:J1', jenis: 'tekananTinggi', nilai: 70, ambang: 60,
    })
    expect(rekomendasiUntukTemuan(temuan, [rekContoh('head-plus-10', [jadiTinggi])])).toBeNull()
    expect(rekomendasiUntukTemuan(temuan, [])).toBeNull()
  })

  it('perbaikan nilai terbesar menang, perbaikanSkor menjadi penentu seri', () => {
    const temuan = temuanContoh()
    const kecil = rekContoh('naik-P1', [{ ...temuan, nilai: 4 }], 90)
    const besar = rekContoh('head-plus-5', [{ ...temuan, nilai: 8 }], 10)
    expect(rekomendasiUntukTemuan(temuan, [kecil, besar])?.rekomendasi.varian.id).toBe('head-plus-5')
    const seriA = rekContoh('naik-P1', [{ ...temuan, nilai: 8 }], 10)
    const seriB = rekContoh('head-plus-5', [{ ...temuan, nilai: 8 }], 20)
    expect(rekomendasiUntukTemuan(temuan, [seriA, seriB])?.rekomendasi.varian.id).toBe('head-plus-5')
  })
})
