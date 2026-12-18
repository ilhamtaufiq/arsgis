import {
  bersihkanVertices,
  jarakM,
  type JenisKatup,
  type JenisNode,
  type ModelImpor,
  type ModelSimulasi,
} from './simulasi'

/**
 * Model editor halaman simulasi (/simulasi): jaringan yang digambar dan
 * diedit pengguna di peta, lalu disusun menjadi berkas .inp EPANET.
 *
 * Modul ini murni (tanpa Leaflet/React/jaringan) supaya reducer, penyusun
 * .inp, dan validasinya bisa diuji unit. Satuan sama dengan simulasi.ts:
 * panjang meter, diameter mm, demand/debit L/detik, elevasi/head/tekanan
 * meter, kekasaran Hazen-Williams (UNITS LPS + HEADLOSS H-W).
 */

export type NodeEditor = {
  id: string
  /** Nama asli elemen (mis. dari impor peta KML/GPX); ID tetap yang dipakai EPANET. */
  nama?: string
  jenis: JenisNode
  lat: number
  lng: number
  /** Elevasi junction/tangki (meter). */
  elevasiM: number
  /** Demand junction (L/detik). */
  demandLps: number
  /** Head reservoir (meter). */
  headM: number
  /**
   * True bila elevasi/head terakhir berasal dari deteksi DEM otomatis
   * (atau belum pernah diubah manual), sehingga boleh diperbarui saat node
   * digeser. Nilai manual tidak pernah ditimpa deteksi otomatis. Flag ini
   * lokal editor: tidak ikut export .inp, simpan, atau jadikan aset.
   */
  elevasiOtomatis?: boolean
  tank: { levelAwalM: number; levelMinM: number; levelMaksM: number; diameterM: number } | null
}

export type JenisLinkEditor = 'pipa' | 'pompa' | 'katup'

export type LinkEditor = {
  id: string
  /** Nama asli elemen (mis. dari impor peta KML/GPX); ID tetap yang dipakai EPANET. */
  nama?: string
  jenis: JenisLinkEditor
  dari: string
  ke: string
  /** Titik belok antara kedua node sebagai [lng, lat]. */
  vertices: [number, number][]
  /** Panjang manual pipa (meter); null = hitung geodetik dari geometri. */
  panjangManualM: number | null
  diameterMm: number
  kekasaranC: number
  status: 'buka' | 'tutup'
  /** Pompa: satu titik kurva (debit desain + head pada debit itu). */
  pompa: { debitLps: number; headM: number } | null
  /** Katup: jenis dan setting (tekanan meter PRV/PSV, koefisien TCV). */
  katup: { jenis: JenisKatup; setting: number } | null
}

export type ModelEditor = {
  nodes: NodeEditor[]
  links: LinkEditor[]
}

export const MODEL_KOSONG: ModelEditor = { nodes: [], links: [] }

/** Pusat awal peta halaman simulasi (Cianjur), sama dengan peta utama. */
export const PUSAT_CIANJUR: [number, number] = [-6.82, 107.14]

const AWALAN_NODE: Record<JenisNode, string> = { junction: 'J', reservoir: 'R', tank: 'T' }
const AWALAN_LINK: Record<JenisLinkEditor, string> = { pipa: 'P', pompa: 'PU', katup: 'K' }

/** ID unik berikutnya untuk awalan tertentu, mis. J1, J2, … melewati yang sudah dipakai. */
export function idBaru(terpakai: Iterable<string>, awalan: string): string {
  const set = new Set(terpakai)
  let n = 1
  while (set.has(`${awalan}${n}`)) n++
  return `${awalan}${n}`
}

/** ID EPANET: tanpa spasi, huruf/angka/strip/garis bawah, maks 31 karakter. */
export function idValid(id: string): boolean {
  return /^[A-Za-z0-9][A-Za-z0-9_-]{0,30}$/.test(id)
}

export function nodeBaru(model: ModelEditor, jenis: JenisNode, lat: number, lng: number): NodeEditor {
  return {
    id: idBaru(model.nodes.map((n) => n.id), AWALAN_NODE[jenis]),
    jenis,
    lat,
    lng,
    elevasiM: 0,
    demandLps: jenis === 'junction' ? 0.1 : 0,
    headM: 30,
    elevasiOtomatis: true,
    tank: jenis === 'tank' ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 3, diameterM: 5 } : null,
  }
}

export function linkBaru(
  model: ModelEditor,
  jenis: JenisLinkEditor,
  dari: string,
  ke: string,
  vertices: [number, number][] = [],
): LinkEditor {
  return {
    id: idBaru(model.links.map((l) => l.id), AWALAN_LINK[jenis]),
    jenis,
    dari,
    ke,
    vertices,
    panjangManualM: null,
    diameterMm: jenis === 'katup' ? 100 : 100,
    kekasaranC: 130,
    status: 'buka',
    pompa: jenis === 'pompa' ? { debitLps: 10, headM: 30 } : null,
    katup: jenis === 'katup' ? { jenis: 'PRV', setting: 20 } : null,
  }
}

/** Koordinat garis link sebagai [lng, lat]: node awal, titik belok, node akhir. */
export function coordsLink(model: ModelEditor, link: LinkEditor): [number, number][] {
  const a = model.nodes.find((n) => n.id === link.dari)
  const b = model.nodes.find((n) => n.id === link.ke)
  if (!a || !b) return []
  return [[a.lng, a.lat], ...link.vertices, [b.lng, b.lat]]
}

/** Panjang pipa: manual bila diisi, selain itu geodetik dari geometri (min 1 m). */
export function panjangLinkM(model: ModelEditor, link: LinkEditor): number {
  if (link.panjangManualM !== null && link.panjangManualM > 0) return link.panjangManualM
  const coords = coordsLink(model, link)
  let total = 0
  for (let i = 1; i < coords.length; i++) total += jarakM(coords[i - 1], coords[i])
  return Math.max(total, 1)
}

// ---------------------------------------------------------------------------
// Reducer editor dengan undo/redo
// ---------------------------------------------------------------------------

export type KeadaanEditor = {
  model: ModelEditor
  lampau: ModelEditor[]
  depan: ModelEditor[]
}

export const KEADAAN_AWAL: KeadaanEditor = { model: MODEL_KOSONG, lampau: [], depan: [] }

export type AksiEditor =
  | { tipe: 'tambahNode'; node: NodeEditor }
  | { tipe: 'geserNode'; id: string; lat: number; lng: number }
  | { tipe: 'ubahNode'; id: string; ubah: Partial<NodeEditor> }
  | { tipe: 'hapusNode'; id: string }
  | { tipe: 'tambahLink'; link: LinkEditor }
  | { tipe: 'ubahLink'; id: string; ubah: Partial<LinkEditor> }
  | { tipe: 'geserVertex'; id: string; indeks: number; lat: number; lng: number }
  | { tipe: 'tambahVertex'; id: string; indeks: number; lat: number; lng: number }
  | { tipe: 'hapusVertex'; id: string; indeks: number }
  | { tipe: 'hapusLink'; id: string }
  | { tipe: 'gantiModel'; model: ModelEditor }
  | { tipe: 'tambahModel'; model: ModelEditor }
  | { tipe: 'terapkanModel'; model: ModelEditor }
  | { tipe: 'terapkanTanpaRiwayat'; model: ModelEditor }
  | { tipe: 'undo' }
  | { tipe: 'redo' }

const BATAS_RIWAYAT = 100

function koordinatValid(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
}

/**
 * Ganti titik belok satu link. Mengembalikan model yang sama bila link tidak
 * ada atau hasil ubah tidak mengubah apa pun, supaya aksi tidak sah tidak
 * masuk riwayat undo. Titik belok hanya geometri ([VERTICES] EPANET), bukan
 * junction: menggesernya tidak mengubah topologi aliran.
 */
function ubahVertices(
  model: ModelEditor,
  id: string,
  ubah: (vertices: [number, number][]) => [number, number][] | null,
): ModelEditor {
  const lama = model.links.find((l) => l.id === id)
  if (!lama) return model
  const vertices = ubah(lama.vertices)
  if (vertices === null || vertices === lama.vertices) return model
  return { ...model, links: model.links.map((l) => (l.id === id ? { ...l, vertices } : l)) }
}

function denganRiwayat(keadaan: KeadaanEditor, model: ModelEditor): KeadaanEditor {
  if (model === keadaan.model) return keadaan
  return {
    model,
    lampau: [...keadaan.lampau.slice(-(BATAS_RIWAYAT - 1)), keadaan.model],
    depan: [],
  }
}

export function reducerEditor(keadaan: KeadaanEditor, aksi: AksiEditor): KeadaanEditor {
  const { model } = keadaan
  switch (aksi.tipe) {
    case 'tambahNode': {
      if (model.nodes.some((n) => n.id === aksi.node.id)) return keadaan
      return denganRiwayat(keadaan, { ...model, nodes: [...model.nodes, aksi.node] })
    }
    case 'geserNode': {
      const nodes = model.nodes.map((n) => (n.id === aksi.id ? { ...n, lat: aksi.lat, lng: aksi.lng } : n))
      return denganRiwayat(keadaan, { ...model, nodes })
    }
    case 'ubahNode': {
      const lama = model.nodes.find((n) => n.id === aksi.id)
      if (!lama) return keadaan
      const idBaruNode = aksi.ubah.id
      if (
        idBaruNode !== undefined &&
        idBaruNode !== aksi.id &&
        (!idValid(idBaruNode) || model.nodes.some((n) => n.id === idBaruNode))
      ) {
        return keadaan
      }
      const nodes = model.nodes.map((n) => (n.id === aksi.id ? { ...n, ...aksi.ubah } : n))
      const links =
        idBaruNode !== undefined && idBaruNode !== aksi.id
          ? model.links.map((l) => ({
              ...l,
              dari: l.dari === aksi.id ? idBaruNode : l.dari,
              ke: l.ke === aksi.id ? idBaruNode : l.ke,
            }))
          : model.links
      return denganRiwayat(keadaan, { nodes, links })
    }
    case 'hapusNode': {
      // Link yang menempel ikut terhapus supaya tidak ada link yatim.
      return denganRiwayat(keadaan, {
        nodes: model.nodes.filter((n) => n.id !== aksi.id),
        links: model.links.filter((l) => l.dari !== aksi.id && l.ke !== aksi.id),
      })
    }
    case 'tambahLink': {
      const { link } = aksi
      if (link.dari === link.ke) return keadaan
      if (model.links.some((l) => l.id === link.id)) return keadaan
      if (!model.nodes.some((n) => n.id === link.dari) || !model.nodes.some((n) => n.id === link.ke)) {
        return keadaan
      }
      return denganRiwayat(keadaan, { ...model, links: [...model.links, link] })
    }
    case 'ubahLink': {
      const lama = model.links.find((l) => l.id === aksi.id)
      if (!lama) return keadaan
      const idBaruLink = aksi.ubah.id
      if (
        idBaruLink !== undefined &&
        idBaruLink !== aksi.id &&
        (!idValid(idBaruLink) || model.links.some((l) => l.id === idBaruLink))
      ) {
        return keadaan
      }
      const links = model.links.map((l) => (l.id === aksi.id ? { ...l, ...aksi.ubah } : l))
      return denganRiwayat(keadaan, { ...model, links })
    }
    case 'geserVertex': {
      if (!koordinatValid(aksi.lat, aksi.lng)) return keadaan
      return denganRiwayat(
        keadaan,
        ubahVertices(model, aksi.id, (vertices) => {
          if (!Number.isInteger(aksi.indeks) || aksi.indeks < 0 || aksi.indeks >= vertices.length) return null
          const [lngLama, latLama] = vertices[aksi.indeks]
          if (latLama === aksi.lat && lngLama === aksi.lng) return vertices
          return vertices.map((v, i) => (i === aksi.indeks ? [aksi.lng, aksi.lat] : v))
        }),
      )
    }
    case 'tambahVertex': {
      if (!koordinatValid(aksi.lat, aksi.lng)) return keadaan
      return denganRiwayat(
        keadaan,
        ubahVertices(model, aksi.id, (vertices) => {
          // Indeks sisip 0..panjang: 0 sebelum titik belok pertama,
          // panjang sesudah titik belok terakhir (segmen terakhir).
          if (!Number.isInteger(aksi.indeks) || aksi.indeks < 0 || aksi.indeks > vertices.length) return null
          const hasil = [...vertices]
          hasil.splice(aksi.indeks, 0, [aksi.lng, aksi.lat])
          return hasil
        }),
      )
    }
    case 'hapusVertex': {
      return denganRiwayat(
        keadaan,
        ubahVertices(model, aksi.id, (vertices) => {
          if (!Number.isInteger(aksi.indeks) || aksi.indeks < 0 || aksi.indeks >= vertices.length) return null
          return vertices.filter((_, i) => i !== aksi.indeks)
        }),
      )
    }
    case 'hapusLink': {
      return denganRiwayat(keadaan, { ...model, links: model.links.filter((l) => l.id !== aksi.id) })
    }
    case 'gantiModel': {
      // Muat model baru (kosong/impor/unit/tersimpan): riwayat dibersihkan.
      return { model: aksi.model, lampau: [], depan: [] }
    }
    case 'tambahModel': {
      // Gabung model lain (mis. hasil impor peta) sebagai satu langkah undo.
      // ID yang bentrok dilewati supaya tidak ada elemen ganda; pemanggil
      // menjamin ID unik lewat idTerpakai saat konversi.
      const idNodeAda = new Set(model.nodes.map((n) => n.id))
      const idLinkAda = new Set(model.links.map((l) => l.id))
      const nodesBaru = aksi.model.nodes.filter((n) => !idNodeAda.has(n.id))
      const idNodeBaru = new Set(nodesBaru.map((n) => n.id))
      const linksBaru = aksi.model.links.filter(
        (l) =>
          !idLinkAda.has(l.id) &&
          (idNodeAda.has(l.dari) || idNodeBaru.has(l.dari)) &&
          (idNodeAda.has(l.ke) || idNodeBaru.has(l.ke)),
      )
      if (nodesBaru.length === 0 && linksBaru.length === 0) return keadaan
      return denganRiwayat(keadaan, {
        nodes: [...model.nodes, ...nodesBaru],
        links: [...model.links, ...linksBaru],
      })
    }
    case 'terapkanModel': {
      // Terapkan varian rekomendasi sebagai satu langkah undo.
      return denganRiwayat(keadaan, aksi.model)
    }
    case 'terapkanTanpaRiwayat': {
      // Hasil deteksi elevasi async yang menempel pada aksi yang sudah
      // tercatat (tambah/geser node): bukan langkah undo tersendiri, jadi
      // satu Urungkan membatalkan aksi asalnya beserta elevasinya.
      if (aksi.model === keadaan.model) return keadaan
      return { ...keadaan, model: aksi.model }
    }
    case 'undo': {
      const sebelumnya = keadaan.lampau[keadaan.lampau.length - 1]
      if (!sebelumnya) return keadaan
      return {
        model: sebelumnya,
        lampau: keadaan.lampau.slice(0, -1),
        depan: [keadaan.model, ...keadaan.depan],
      }
    }
    case 'redo': {
      const berikutnya = keadaan.depan[0]
      if (!berikutnya) return keadaan
      return {
        model: berikutnya,
        lampau: [...keadaan.lampau, keadaan.model],
        depan: keadaan.depan.slice(1),
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Elevasi otomatis (DEM)
// ---------------------------------------------------------------------------

/** Nilai elevasi yang berlaku untuk node: head reservoir, elevasi junction/tangki. */
export function nilaiElevasiNode(node: NodeEditor): number {
  return node.jenis === 'reservoir' ? node.headM : node.elevasiM
}

/** Elevasi dianggap kosong bila 0 (default editor/impor tanpa data). */
export function elevasiKosongNode(node: NodeEditor): boolean {
  return nilaiElevasiNode(node) === 0
}

/**
 * Deteksi otomatis boleh mengisi node ini: nilainya masih kosong atau
 * hasil deteksi sebelumnya. Nilai yang diubah manual tidak ditimpa.
 */
export function bolehDeteksiOtomatis(node: NodeEditor): boolean {
  return node.elevasiOtomatis === true || elevasiKosongNode(node)
}

/** Node yang elevasinya masih kosong/0, untuk isi massal. */
export function nodeElevasiKosong(model: ModelEditor): NodeEditor[] {
  return model.nodes.filter(elevasiKosongNode)
}

function nodeDenganElevasi(node: NodeEditor, elevasiM: number): NodeEditor {
  return node.jenis === 'reservoir'
    ? { ...node, headM: elevasiM, elevasiOtomatis: true }
    : { ...node, elevasiM, elevasiOtomatis: true }
}

/**
 * Terapkan hasil deteksi elevasi per id node. Dengan hanyaKosong, node yang
 * elevasinya sudah terisi dilewati. Hasil null (deteksi gagal) tidak
 * mengubah node. Model yang sama dikembalikan bila tidak ada yang berubah.
 */
export function terapkanElevasi(
  model: ModelEditor,
  hasil: ReadonlyMap<string, number | null>,
  hanyaKosong = false,
): ModelEditor {
  let berubah = false
  const nodes = model.nodes.map((n) => {
    const v = hasil.get(n.id)
    if (v === null || v === undefined) return n
    if (hanyaKosong && !elevasiKosongNode(n)) return n
    berubah = true
    return nodeDenganElevasi(n, v)
  })
  return berubah ? { ...model, nodes } : model
}

/**
 * Terapkan satu hasil deteksi otomatis yang tiba async untuk node di posisi
 * (lat, lng) saat permintaan dibuat. Dihanguskan bila node sudah dihapus,
 * sudah digeser lagi, atau nilainya sudah diubah manual selama menunggu.
 */
export function terapkanElevasiOtomatis(
  model: ModelEditor,
  id: string,
  lat: number,
  lng: number,
  elevasiM: number | null,
): ModelEditor {
  if (elevasiM === null) return model
  const node = model.nodes.find((n) => n.id === id)
  if (!node || !bolehDeteksiOtomatis(node)) return model
  if (Math.abs(node.lat - lat) > 1e-9 || Math.abs(node.lng - lng) > 1e-9) return model
  return {
    ...model,
    nodes: model.nodes.map((n) => (n.id === id ? nodeDenganElevasi(n, elevasiM) : n)),
  }
}

// ---------------------------------------------------------------------------
// Validasi dan penyusunan .inp
// ---------------------------------------------------------------------------

export type ValidasiEditor = { kesalahan: string[]; peringatan: string[] }

export function validasiEditor(model: ModelEditor): ValidasiEditor {
  const kesalahan: string[] = []
  const peringatan: string[] = []

  if (model.nodes.length === 0) {
    kesalahan.push('Model masih kosong. Tambahkan reservoir atau tangki, junction, lalu hubungkan dengan pipa.')
    return { kesalahan, peringatan }
  }
  const sumber = model.nodes.filter((n) => n.jenis !== 'junction')
  if (sumber.length === 0) {
    kesalahan.push('Belum ada sumber air. Tambahkan minimal satu reservoir atau tangki.')
  }
  if (model.links.length === 0) {
    kesalahan.push('Belum ada pipa/pompa/katup yang menghubungkan node.')
  }

  const idNode = new Set(model.nodes.map((n) => n.id))
  for (const l of model.links) {
    if (!idNode.has(l.dari) || !idNode.has(l.ke)) {
      kesalahan.push(`Link ${l.id} menunjuk node yang tidak ada (${l.dari} → ${l.ke}). Hapus atau perbaiki link itu.`)
    }
    if (l.jenis === 'pipa' && !(l.diameterMm > 0)) {
      kesalahan.push(`Pipa ${l.id} diameternya harus lebih dari 0 mm.`)
    }
    if (l.jenis === 'pipa' && !(l.kekasaranC > 0)) {
      kesalahan.push(`Pipa ${l.id} kekasaran Hazen-Williams harus lebih dari 0.`)
    }
    if (l.jenis === 'pompa' && (!l.pompa || !(l.pompa.debitLps > 0) || !(l.pompa.headM > 0))) {
      kesalahan.push(`Pompa ${l.id} titik kurvanya (debit dan head) harus lebih dari 0.`)
    }
    if (l.jenis === 'katup' && !(l.diameterMm > 0)) {
      kesalahan.push(`Katup ${l.id} diameternya harus lebih dari 0 mm.`)
    }
  }
  for (const n of model.nodes) {
    if (n.jenis === 'tank' && n.tank) {
      if (!(n.tank.diameterM > 0)) kesalahan.push(`Tangki ${n.id} diameternya harus lebih dari 0 m.`)
      if (n.tank.levelMinM > n.tank.levelMaksM) {
        kesalahan.push(`Tangki ${n.id} level minimum melebihi level maksimum.`)
      }
      if (n.tank.levelAwalM < n.tank.levelMinM || n.tank.levelAwalM > n.tank.levelMaksM) {
        peringatan.push(`Tangki ${n.id} level awalnya di luar rentang level minimum–maksimum.`)
      }
    }
    if (n.jenis === 'junction' && n.demandLps < 0) {
      kesalahan.push(`Junction ${n.id} demand-nya negatif.`)
    }
  }

  // Konektivitas ke sumber.
  if (sumber.length > 0 && model.links.length > 0) {
    const tetangga = new Map<string, string[]>()
    for (const l of model.links) {
      tetangga.set(l.dari, [...(tetangga.get(l.dari) ?? []), l.ke])
      tetangga.set(l.ke, [...(tetangga.get(l.ke) ?? []), l.dari])
    }
    const terhubung = new Set<string>()
    const antre = sumber.map((n) => n.id)
    while (antre.length) {
      const id = antre.pop() as string
      if (terhubung.has(id)) continue
      terhubung.add(id)
      for (const t of tetangga.get(id) ?? []) antre.push(t)
    }
    const terputus = model.nodes.filter((n) => !terhubung.has(n.id)).map((n) => n.id)
    if (terputus.length > 0) {
      kesalahan.push(
        `Node tidak terhubung ke sumber mana pun: ${terputus.join(', ')}. Hubungkan dengan pipa/pompa/katup atau hapus node itu.`,
      )
    }
  }

  const demandTotal = model.nodes.reduce((s, n) => s + (n.jenis === 'junction' ? n.demandLps : 0), 0)
  if (demandTotal <= 0) {
    peringatan.push('Demand total nol; tekanan akan sama dengan head sumber di semua node. Isi demand junction bila ingin melihat penurunan tekanan.')
  }
  return { kesalahan, peringatan }
}

function angka(n: number, desimal = 4): string {
  return Number(n.toFixed(desimal)).toString()
}

/** Teks .inp EPANET (UNITS LPS, HEADLOSS H-W) dari model editor. */
export function buatInpEditor(model: ModelEditor, judul: string): string {
  const baris: string[] = []
  baris.push('[TITLE]', judul.replace(/[\r\n]+/g, ' ') || 'Model simulasi arsgis', '')
  baris.push('; Dibuat di halaman simulasi arsgis. Satuan LPS, headloss Hazen-Williams.', '')

  baris.push('[JUNCTIONS]', ';ID Elevasi Demand')
  for (const n of model.nodes.filter((x) => x.jenis === 'junction')) {
    baris.push(`${n.id} ${angka(n.elevasiM, 2)} ${angka(n.demandLps, 6)}`)
  }
  baris.push('', '[RESERVOIRS]', ';ID Head')
  for (const n of model.nodes.filter((x) => x.jenis === 'reservoir')) {
    baris.push(`${n.id} ${angka(n.headM, 2)}`)
  }
  const tanks = model.nodes.filter((x) => x.jenis === 'tank')
  if (tanks.length) {
    baris.push('', '[TANKS]', ';ID Elevasi LevelAwal LevelMin LevelMaks Diameter VolumeMin')
    for (const n of tanks) {
      const t = n.tank ?? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 3, diameterM: 5 }
      baris.push(
        `${n.id} ${angka(n.elevasiM, 2)} ${angka(t.levelAwalM, 2)} ${angka(t.levelMinM, 2)} ${angka(t.levelMaksM, 2)} ${angka(t.diameterM, 2)} 0`,
      )
    }
  }

  const pipa = model.links.filter((l) => l.jenis === 'pipa')
  baris.push('', '[PIPES]', ';ID Dari Ke Panjang Diameter Kekasaran MinorLoss Status')
  for (const l of pipa) {
    baris.push(
      `${l.id} ${l.dari} ${l.ke} ${angka(panjangLinkM(model, l), 2)} ${angka(l.diameterMm, 1)} ${angka(l.kekasaranC, 1)} 0 ${l.status === 'tutup' ? 'Closed' : 'Open'}`,
    )
  }

  const pompa = model.links.filter((l) => l.jenis === 'pompa')
  if (pompa.length) {
    baris.push('', '[PUMPS]', ';ID Dari Ke HEAD Kurva')
    for (const l of pompa) baris.push(`${l.id} ${l.dari} ${l.ke} HEAD KURVA_${l.id}`)
  }
  const katup = model.links.filter((l) => l.jenis === 'katup')
  if (katup.length) {
    baris.push('', '[VALVES]', ';ID Dari Ke Diameter Jenis Setting MinorLoss')
    for (const l of katup) {
      baris.push(
        `${l.id} ${l.dari} ${l.ke} ${angka(l.diameterMm, 1)} ${l.katup?.jenis ?? 'PRV'} ${angka(l.katup?.setting ?? 0, 3)} 0`,
      )
    }
  }
  if (pompa.length) {
    baris.push('', '[CURVES]', ';ID Debit Head')
    for (const l of pompa) {
      baris.push(`KURVA_${l.id} ${angka(l.pompa?.debitLps ?? 10, 3)} ${angka(l.pompa?.headM ?? 30, 2)}`)
    }
  }

  baris.push(
    '',
    '[OPTIONS]',
    'UNITS LPS',
    'HEADLOSS H-W',
    'DEMAND MULTIPLIER 1',
    '',
    '[REPORT]',
    'STATUS YES',
    'SUMMARY YES',
    'NODES ALL',
    'LINKS ALL',
    '',
    '[COORDINATES]',
    ';ID Bujur Lintang',
  )
  for (const n of model.nodes) baris.push(`${n.id} ${angka(n.lng, 7)} ${angka(n.lat, 7)}`)
  const vertices = model.links.flatMap((l) => l.vertices.map((c) => `${l.id} ${angka(c[0], 7)} ${angka(c[1], 7)}`))
  if (vertices.length) baris.push('', '[VERTICES]', ';Link Bujur Lintang', ...vertices)
  baris.push('', '[END]', '')
  return baris.join('\n')
}

// ---------------------------------------------------------------------------
// Konversi dari/ke model existing
// ---------------------------------------------------------------------------

/** Model jaringan unit SPAM (PR #11) menjadi model yang bisa diedit. */
export function dariModelSimulasi(m: ModelSimulasi): ModelEditor {
  return {
    nodes: m.nodes.map((n) => ({
      id: n.id,
      jenis: n.jenis,
      lat: n.lat,
      lng: n.lng,
      elevasiM: n.elevasiM ?? 0,
      demandLps: n.demandLps,
      headM: n.headM ?? 0,
      tank: n.tank,
    })),
    links: m.pipes.map((p) => ({
      id: p.id,
      jenis: 'pipa' as const,
      dari: p.dari,
      ke: p.ke,
      vertices: p.coords.slice(1, -1),
      panjangManualM: null,
      diameterMm: p.diameterMm,
      kekasaranC: p.kekasaranC,
      status: 'buka' as const,
      pompa: null,
      katup: null,
    })),
  }
}

/**
 * Model hasil parse .inp menjadi model editor. Node tanpa koordinat
 * bujur/lintang yang wajar ditaruh pada kisi sementara di sekitar Cianjur
 * (dilaporkan lewat peringatan) supaya tetap bisa digeser ke posisi benar.
 */
export function dariModelImpor(m: ModelImpor): { model: ModelEditor; peringatan: string[] } {
  const peringatan: string[] = []
  let kisi = 0
  const posisiKisi = (): [number, number] => {
    const kolom = kisi % 8
    const barisKisi = Math.floor(kisi / 8)
    kisi++
    return [PUSAT_CIANJUR[0] - barisKisi * 0.002, PUSAT_CIANJUR[1] + kolom * 0.002]
  }
  let tanpaPosisi = 0
  const nodes: NodeEditor[] = m.nodes.map((n) => {
    const k = n.koordinat
    const geografis = k !== null && k[0] >= -180 && k[0] <= 180 && k[1] >= -90 && k[1] <= 90
    const [lat, lng] = geografis ? [k[1], k[0]] : posisiKisi()
    if (!geografis) tanpaPosisi++
    return {
      id: n.id,
      jenis: n.jenis,
      lat,
      lng,
      elevasiM: n.elevasiM ?? 0,
      demandLps: n.demandLps,
      headM: n.headM ?? 0,
      tank: n.tank,
    }
  })
  if (tanpaPosisi > 0) {
    peringatan.push(
      `${tanpaPosisi} node tidak punya koordinat bujur/lintang pada berkas; posisinya ditaruh pada kisi sementara di sekitar Cianjur. Geser node ke posisi yang benar sebelum menyimpan atau menjadikannya aset.`,
    )
  }
  const idNode = new Set(nodes.map((n) => n.id))
  const koordinatNode = new Map(m.nodes.map((n) => [n.id, n.koordinat]))
  const links: LinkEditor[] = []
  for (const l of m.links) {
    if (!idNode.has(l.dari) || !idNode.has(l.ke)) continue
    links.push({
      id: l.id,
      jenis: l.jenis === 'valve' ? 'katup' : l.jenis,
      dari: l.dari,
      ke: l.ke,
      vertices: m.koordinatGeografis
        ? bersihkanVertices(l.vertices, koordinatNode.get(l.dari), koordinatNode.get(l.ke))
        : [],
      panjangManualM: l.jenis === 'pipa' ? l.panjangM : null,
      diameterMm: l.diameterMm ?? 100,
      kekasaranC: l.kekasaranC ?? 130,
      status: l.status ?? 'buka',
      pompa: l.jenis === 'pompa' ? (l.pompa ?? { debitLps: 10, headM: 30 }) : null,
      katup: l.jenis === 'valve' ? (l.katup ?? { jenis: 'PRV', setting: 20 }) : null,
    })
  }
  return { model: { nodes, links }, peringatan }
}

/** Model editor menjadi ModelImpor agar pemetaan aset existing bisa dipakai ulang. */
export function keModelImpor(model: ModelEditor, judul: string, inp: string): ModelImpor {
  return {
    judul,
    inp,
    nodes: model.nodes.map((n) => ({
      id: n.id,
      nama: n.nama,
      jenis: n.jenis,
      elevasiM: n.jenis === 'reservoir' ? null : n.elevasiM,
      demandLps: n.demandLps,
      headM: n.jenis === 'reservoir' ? n.headM : null,
      tank: n.tank,
      koordinat: [n.lng, n.lat],
    })),
    links: model.links.map((l) => ({
      id: l.id,
      nama: l.nama,
      jenis: l.jenis === 'katup' ? 'valve' : l.jenis,
      dari: l.dari,
      ke: l.ke,
      panjangM: l.jenis === 'pipa' ? panjangLinkM(model, l) : null,
      diameterMm: l.jenis === 'pompa' ? null : l.diameterMm,
      kekasaranC: l.jenis === 'pipa' ? l.kekasaranC : null,
      vertices: l.vertices,
      status: l.status,
      pompa: l.pompa,
      katup: l.katup,
    })),
    peringatan: [],
    koordinatGeografis: true,
  }
}
