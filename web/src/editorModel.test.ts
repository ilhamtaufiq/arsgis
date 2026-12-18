import { describe, expect, it } from 'vitest'
import {
  KEADAAN_AWAL,
  bolehDeteksiOtomatis,
  buatInpEditor,
  dariModelImpor,
  idBaru,
  keModelImpor,
  linkBaru,
  nodeBaru,
  nodeElevasiKosong,
  terapkanElevasi,
  terapkanElevasiOtomatis,
  panjangLinkM,
  reducerEditor,
  validasiEditor,
  type KeadaanEditor,
  type ModelEditor,
} from './editorModel'
import { parseInp, petakanKeAset } from './simulasi'
import { jalankanEpanet } from './epanetRun'

function modelContoh(): ModelEditor {
  let k: KeadaanEditor = KEADAAN_AWAL
  const tambah = (jenis: 'reservoir' | 'junction', lat: number, lng: number) => {
    const node = nodeBaru(k.model, jenis, lat, lng)
    k = reducerEditor(k, { tipe: 'tambahNode', node })
    return node.id
  }
  const r = tambah('reservoir', -6.82, 107.14)
  const j1 = tambah('junction', -6.82, 107.145)
  const j2 = tambah('junction', -6.82, 107.15)
  k = reducerEditor(k, { tipe: 'ubahNode', id: r, ubah: { headM: 40 } })
  k = reducerEditor(k, { tipe: 'ubahNode', id: j2, ubah: { elevasiM: 5, demandLps: 2 } })
  k = reducerEditor(k, { tipe: 'tambahLink', link: linkBaru(k.model, 'pipa', r, j1) })
  k = reducerEditor(k, { tipe: 'tambahLink', link: linkBaru(k.model, 'pipa', j1, j2) })
  return k.model
}

describe('reducerEditor', () => {
  it('menambah node dan link dengan ID unik berurutan', () => {
    const m = modelContoh()
    expect(m.nodes.map((n) => n.id)).toEqual(['R1', 'J1', 'J2'])
    expect(m.links.map((l) => l.id)).toEqual(['P1', 'P2'])
    expect(idBaru(['J1', 'J3'], 'J')).toBe('J2')
  })

  it('menolak link ke node yang sama dan node yang tidak ada', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    const sebelum = k.model
    k = reducerEditor(k, { tipe: 'tambahLink', link: linkBaru(k.model, 'pipa', 'J1', 'J1') })
    expect(k.model).toBe(sebelum)
    k = reducerEditor(k, { tipe: 'tambahLink', link: linkBaru(k.model, 'pipa', 'J1', 'JX') })
    expect(k.model).toBe(sebelum)
  })

  it('menggeser node dan pipa terhubung mengikuti lewat coords', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    const panjangAwal = panjangLinkM(k.model, k.model.links[0])
    k = reducerEditor(k, { tipe: 'geserNode', id: 'J1', lat: -6.81, lng: 107.145 })
    expect(k.model.nodes.find((n) => n.id === 'J1')?.lat).toBe(-6.81)
    expect(panjangLinkM(k.model, k.model.links[0])).toBeGreaterThan(panjangAwal)
  })

  it('menggeser titik belok pipa, panjang geodetik dan export vertices mengikuti', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -6.82, lng: 107.1425 })
    const panjangLurus = panjangLinkM(k.model, k.model.links[0])
    k = reducerEditor(k, { tipe: 'geserVertex', id: 'P1', indeks: 0, lat: -6.815, lng: 107.1425 })
    expect(k.model.links[0].vertices).toEqual([[107.1425, -6.815]])
    expect(panjangLinkM(k.model, k.model.links[0])).toBeGreaterThan(panjangLurus)
    expect(buatInpEditor(k.model, 'Titik belok')).toContain('[VERTICES]')
    expect(buatInpEditor(k.model, 'Titik belok')).toContain('P1 107.1425 -6.815')
    // Satu seret = satu langkah undo/redo.
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model.links[0].vertices).toEqual([[107.1425, -6.82]])
    k = reducerEditor(k, { tipe: 'redo' })
    expect(k.model.links[0].vertices).toEqual([[107.1425, -6.815]])
  })

  it('menambah titik belok di segmen mana pun dan menghapusnya, node ujung tidak ikut', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    // Pipa lurus tanpa titik belok: sisip di indeks 0 membengkokkannya.
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -6.818, lng: 107.1425 })
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 1, lat: -6.819, lng: 107.144 })
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -6.819, lng: 107.141 })
    expect(k.model.links[0].vertices).toEqual([
      [107.141, -6.819],
      [107.1425, -6.818],
      [107.144, -6.819],
    ])
    k = reducerEditor(k, { tipe: 'hapusVertex', id: 'P1', indeks: 1 })
    expect(k.model.links[0].vertices).toEqual([
      [107.141, -6.819],
      [107.144, -6.819],
    ])
    expect(k.model.links[0].dari).toBe('R1')
    expect(k.model.links[0].ke).toBe('J1')
    expect(k.model.nodes).toHaveLength(3)
  })

  it('menolak aksi titik belok yang tidak sah tanpa masuk riwayat', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -6.818, lng: 107.1425 })
    const sebelum = k.model
    const riwayat = k.lampau.length
    const tidakSah = [
      { tipe: 'geserVertex', id: 'PX', indeks: 0, lat: -6.81, lng: 107.14 },
      { tipe: 'geserVertex', id: 'P1', indeks: 1, lat: -6.81, lng: 107.14 },
      { tipe: 'geserVertex', id: 'P1', indeks: -1, lat: -6.81, lng: 107.14 },
      { tipe: 'geserVertex', id: 'P1', indeks: 0, lat: Number.NaN, lng: 107.14 },
      { tipe: 'tambahVertex', id: 'P1', indeks: 2, lat: -6.81, lng: 107.14 },
      { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -91, lng: 107.14 },
      { tipe: 'hapusVertex', id: 'P1', indeks: 5 },
    ] as const
    for (const aksi of tidakSah) {
      k = reducerEditor(k, aksi)
      expect(k.model).toBe(sebelum)
      expect(k.lampau).toHaveLength(riwayat)
    }
    // Geser ke posisi yang sama juga bukan perubahan.
    k = reducerEditor(k, { tipe: 'geserVertex', id: 'P1', indeks: 0, lat: -6.818, lng: 107.1425 })
    expect(k.model).toBe(sebelum)
    expect(k.lampau).toHaveLength(riwayat)
  })

  it('panjang manual tidak ditimpa saat titik belok digeser', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'ubahLink', id: 'P1', ubah: { panjangManualM: 750 } })
    k = reducerEditor(k, { tipe: 'tambahVertex', id: 'P1', indeks: 0, lat: -6.81, lng: 107.1425 })
    expect(k.model.links[0].panjangManualM).toBe(750)
    expect(panjangLinkM(k.model, k.model.links[0])).toBe(750)
  })

  it('menghapus node ikut menghapus link yang menempel', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'hapusNode', id: 'J1' })
    expect(k.model.nodes.map((n) => n.id)).toEqual(['R1', 'J2'])
    expect(k.model.links).toEqual([])
  })

  it('ganti ID node memperbarui rujukan link, ID bentrok ditolak', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'ubahNode', id: 'J1', ubah: { id: 'J-UTAMA' } })
    expect(k.model.links[0].ke).toBe('J-UTAMA')
    expect(k.model.links[1].dari).toBe('J-UTAMA')
    const sebelum = k.model
    k = reducerEditor(k, { tipe: 'ubahNode', id: 'J2', ubah: { id: 'J-UTAMA' } })
    expect(k.model).toBe(sebelum)
    k = reducerEditor(k, { tipe: 'ubahNode', id: 'J2', ubah: { id: 'ada spasi' } })
    expect(k.model).toBe(sebelum)
  })

  it('undo dan redo memulihkan keadaan, aksi baru membersihkan redo', () => {
    let k: KeadaanEditor = KEADAAN_AWAL
    k = reducerEditor(k, { tipe: 'tambahNode', node: nodeBaru(k.model, 'junction', -6.82, 107.14) })
    k = reducerEditor(k, { tipe: 'tambahNode', node: nodeBaru(k.model, 'junction', -6.82, 107.15) })
    expect(k.model.nodes).toHaveLength(2)
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model.nodes).toHaveLength(1)
    k = reducerEditor(k, { tipe: 'redo' })
    expect(k.model.nodes).toHaveLength(2)
    k = reducerEditor(k, { tipe: 'undo' })
    k = reducerEditor(k, { tipe: 'tambahNode', node: nodeBaru(k.model, 'reservoir', -6.83, 107.14) })
    expect(k.depan).toEqual([])
    k = reducerEditor(k, { tipe: 'redo' })
    expect(k.model.nodes.map((n) => n.jenis)).toEqual(['junction', 'reservoir'])
  })

  it('gantiModel membersihkan riwayat', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [modelContoh()], depan: [modelContoh()] }
    k = reducerEditor(k, { tipe: 'gantiModel', model: { nodes: [], links: [] } })
    expect(k.lampau).toEqual([])
    expect(k.depan).toEqual([])
  })
})

describe('validasiEditor', () => {
  it('model contoh valid tanpa kesalahan', () => {
    const v = validasiEditor(modelContoh())
    expect(v.kesalahan).toEqual([])
  })

  it('menolak model tanpa sumber dan node terputus', () => {
    const m = modelContoh()
    const tanpaSumber: ModelEditor = {
      nodes: m.nodes.filter((n) => n.jenis === 'junction'),
      links: m.links.filter((l) => l.dari !== 'R1'),
    }
    expect(validasiEditor(tanpaSumber).kesalahan.join(' ')).toMatch(/sumber/)
    const terputus: ModelEditor = {
      ...m,
      nodes: [...m.nodes, { ...m.nodes[1], id: 'J9', lat: -6.9, lng: 107.2 }],
    }
    expect(validasiEditor(terputus).kesalahan.join(' ')).toMatch(/J9/)
  })

  it('demand total nol hanya peringatan', () => {
    const m = modelContoh()
    const nol: ModelEditor = { ...m, nodes: m.nodes.map((n) => ({ ...n, demandLps: 0 })) }
    const v = validasiEditor(nol)
    expect(v.kesalahan).toEqual([])
    expect(v.peringatan.join(' ')).toMatch(/Demand total nol/)
  })
})

describe('buatInpEditor', () => {
  it('memuat section pipa dan koordinat, bisa di-parse balik', () => {
    const inp = buatInpEditor(modelContoh(), 'Contoh')
    expect(inp).toContain('[JUNCTIONS]')
    expect(inp).toContain('[RESERVOIRS]')
    expect(inp).toContain('[PIPES]')
    expect(inp).toContain('UNITS LPS')
    const parsed = parseInp(inp)
    expect(parsed.nodes).toHaveLength(3)
    expect(parsed.links).toHaveLength(2)
    expect(parsed.koordinatGeografis).toBe(true)
  })

  it('pompa berkurva satu titik dan katup PRV masuk ke .inp dan terbaca balik', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    // Ganti pipa pertama dengan pompa, tambah katup sesudahnya.
    k = reducerEditor(k, { tipe: 'hapusLink', id: 'P1' })
    const pompa = { ...linkBaru(k.model, 'pompa', 'R1', 'J1'), pompa: { debitLps: 12, headM: 25 } }
    k = reducerEditor(k, { tipe: 'tambahLink', link: pompa })
    const katup = { ...linkBaru(k.model, 'katup', 'J1', 'J2'), katup: { jenis: 'PRV' as const, setting: 18 } }
    k = reducerEditor(k, { tipe: 'hapusLink', id: 'P2' })
    k = reducerEditor(k, { tipe: 'tambahLink', link: katup })

    const inp = buatInpEditor(k.model, 'Pompa katup')
    expect(inp).toContain('[PUMPS]')
    expect(inp).toContain(`HEAD KURVA_${pompa.id}`)
    expect(inp).toContain('[CURVES]')
    expect(inp).toContain('[VALVES]')
    expect(inp).toMatch(/PRV 18/)

    const parsed = parseInp(inp)
    const pompaParsed = parsed.links.find((l) => l.jenis === 'pompa')
    expect(pompaParsed?.pompa).toEqual({ debitLps: 12, headM: 25 })
    const katupParsed = parsed.links.find((l) => l.jenis === 'valve')
    expect(katupParsed?.katup).toEqual({ jenis: 'PRV', setting: 18 })

    const { model } = dariModelImpor(parsed)
    expect(model.links.find((l) => l.jenis === 'pompa')?.pompa).toEqual({ debitLps: 12, headM: 25 })
    expect(model.links.find((l) => l.jenis === 'katup')?.katup).toEqual({ jenis: 'PRV', setting: 18 })
  })

  it('pipa tertutup tertulis Closed dan panjang manual dipakai', () => {
    let k: KeadaanEditor = { model: modelContoh(), lampau: [], depan: [] }
    k = reducerEditor(k, {
      tipe: 'ubahLink',
      id: 'P1',
      ubah: { status: 'tutup', panjangManualM: 999 },
    })
    const inp = buatInpEditor(k.model, 'Tutup')
    expect(inp).toMatch(/P1 R1 J1 999 .* Closed/)
    expect(parseInp(inp).links[0].status).toBe('tutup')
  })

  it('model editor bisa dipetakan menjadi aset unit SPAM', () => {
    const m = modelContoh()
    const { perJenis } = petakanKeAset(keModelImpor(m, 'Contoh', buatInpEditor(m, 'Contoh')))
    // Kedua junction ber-demand (J1 bawaan 0,1 dan J2 2 L/detik) menjadi SR.
    expect(perJenis).toEqual({ reservoir: 1, sr: 2, pipa: 2 })
  })
})

describe('simulasi model editor', () => {
  it('menjalankan EPANET sungguhan dan tekanan ujung masuk akal', async () => {
    const m = modelContoh()
    const inp = buatInpEditor(m, 'Contoh jalan')
    const h = await jalankanEpanet(inp, m.nodes.map((n) => n.id), m.links.map((l) => l.id))
    const tekananJ2 = h.nodes.get('J2')?.tekananM
    // Head reservoir 40 m, elevasi J2 5 m, demand 2 L/detik: tekanan di bawah 35 m tapi positif.
    expect(tekananJ2).not.toBeNull()
    expect(tekananJ2 as number).toBeGreaterThan(20)
    expect(tekananJ2 as number).toBeLessThan(35)
    expect(h.pipes.get('P2')?.debitLps).toBeCloseTo(2, 1)
  })
})


describe('elevasi otomatis (DEM)', () => {
  it('node baru boleh diisi otomatis; nilai manual tidak ditimpa saat digeser', () => {
    const m = modelContoh()
    const j1 = m.nodes.find((n) => n.id === 'J1')!
    const j2 = m.nodes.find((n) => n.id === 'J2')!
    // J1 belum diubah manual (elevasi 0), J2 sudah diisi manual 5 m.
    expect(bolehDeteksiOtomatis(j1)).toBe(true)
    const manual = { ...j2, elevasiOtomatis: false }
    expect(bolehDeteksiOtomatis(manual)).toBe(false)
    // Hasil deteksi async untuk node manual dihanguskan.
    const modelManual = { ...m, nodes: m.nodes.map((n) => (n.id === 'J2' ? manual : n)) }
    expect(terapkanElevasiOtomatis(modelManual, 'J2', manual.lat, manual.lng, 612)).toBe(modelManual)
  })

  it('hasil deteksi otomatis menempel tanpa langkah undo tersendiri', () => {
    let k: KeadaanEditor = KEADAAN_AWAL
    const node = nodeBaru(k.model, 'junction', -6.82, 107.14)
    k = reducerEditor(k, { tipe: 'tambahNode', node })
    const terisi = terapkanElevasiOtomatis(k.model, node.id, node.lat, node.lng, 612.3)
    k = reducerEditor(k, { tipe: 'terapkanTanpaRiwayat', model: terisi })
    expect(k.model.nodes[0].elevasiM).toBe(612.3)
    expect(k.model.nodes[0].elevasiOtomatis).toBe(true)
    // Satu Urungkan membatalkan penambahan node beserta elevasinya.
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model.nodes).toHaveLength(0)
  })

  it('hasil deteksi basi dihanguskan bila node sudah digeser lagi atau dihapus', () => {
    const m = modelContoh()
    const j1 = m.nodes.find((n) => n.id === 'J1')!
    expect(terapkanElevasiOtomatis(m, 'J1', j1.lat + 0.01, j1.lng, 612)).toBe(m)
    expect(terapkanElevasiOtomatis(m, 'JX', j1.lat, j1.lng, 612)).toBe(m)
    expect(terapkanElevasiOtomatis(m, 'J1', j1.lat, j1.lng, null)).toBe(m)
  })

  it('isi massal hanya node kosong/0 dan reservoir head-nya dari elevasi tanah', () => {
    const m = modelContoh()
    // R1 head manual 40 (terisi), J1 kosong, J2 terisi 5.
    expect(nodeElevasiKosong(m).map((n) => n.id)).toEqual(['J1'])
    const hasil = new Map<string, number | null>([
      ['R1', 700],
      ['J1', 612.3],
      ['J2', 800],
    ])
    const terisi = terapkanElevasi(m, hasil, true)
    expect(terisi.nodes.find((n) => n.id === 'J1')?.elevasiM).toBe(612.3)
    expect(terisi.nodes.find((n) => n.id === 'J2')?.elevasiM).toBe(5)
    expect(terisi.nodes.find((n) => n.id === 'R1')?.headM).toBe(40)
    // Tanpa hanyaKosong (deteksi eksplisit massal) reservoir head ikut elevasi.
    const semua = terapkanElevasi(m, hasil)
    expect(semua.nodes.find((n) => n.id === 'R1')?.headM).toBe(700)
    // Isi massal sebagai satu langkah undo.
    let k: KeadaanEditor = { model: m, lampau: [], depan: [] }
    k = reducerEditor(k, { tipe: 'terapkanModel', model: terisi })
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model).toBe(m)
  })
})
