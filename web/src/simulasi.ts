import type { Bbox, FeatureType, PipeFeature } from './types'

/** Bbox seluas Cianjur (di bawah batas 2 derajat backend) untuk mengambil seluruh jaringan satu unit. */
export const BBOX_CIANJUR: Bbox = { west: 106.6, south: -7.55, east: 107.85, north: -6.35 }

/** Semua jenis fitur yang ikut menyusun model dari jaringan unit SPAM. */
export const JENIS_FITUR_SIMULASI: FeatureType[] = [
  'pipa',
  'valve',
  'reservoir',
  'sr',
  'bronkaptering',
  'bak_penahan_tekanan',
  'menara_air',
  'hidran_umum',
  'intake',
  'pompa',
  'meter_induk',
  'tapping',
  'mata_air',
  'sumur_bor',
]

/**
 * Penyusun model EPANET dari fitur jaringan arsgis dan parser berkas .inp.
 *
 * Modul ini murni (tanpa Leaflet/React/jaringan) supaya bisa diuji unit.
 * Mesin hidroliknya paket npm `epanet-js` (toolkit OWA-EPANET ke WebAssembly,
 * MIT) yang dimuat malas di epanetRun.ts; aplikasi app.epanetjs.com tidak
 * ditanam karena lisensinya FSL-1.1-MIT.
 *
 * Satuan model: panjang meter, diameter mm, demand L/detik, elevasi/head
 * meter, koefisien kekasaran Hazen-Williams. Berkas .inp memakai
 * UNITS LPS + HEADLOSS H-W, jadi hasil tekanan dalam meter, debit L/detik,
 * kecepatan m/detik.
 */

export type AsumsiSimulasi = {
  /** Ujung pipa dalam jarak ini (meter) dianggap satu junction. */
  toleransiSnapM: number
  /** Demand asumsi per sambungan rumah (L/detik). */
  demandPerSrLps: number
  /** Diameter asumsi (mm) untuk pipa yang diameternya kosong. */
  diameterAsumsiMm: number
  /** Head sumber manual (meter) untuk sumber tanpa elevasi_m. Null = tidak diisi. */
  headSumberManualM: number | null
  /** Radius alokasi SR ke junction terdekat (meter). */
  radiusSrM: number
  /** Radius penyambungan sumber ke junction terdekat (meter). */
  radiusSumberM: number
  /**
   * Jumlah SR manual bila data SR tidak tersedia (mis. peran tanpa akses data
   * pelanggan). Demandnya dibagi rata ke semua junction. Null = tidak dipakai.
   */
  jumlahSrManual: number | null
}

export const ASUMSI_DEFAULT: AsumsiSimulasi = {
  toleransiSnapM: 2,
  demandPerSrLps: 0.005,
  diameterAsumsiMm: 50,
  headSumberManualM: null,
  radiusSrM: 100,
  radiusSumberM: 100,
  jumlahSrManual: null,
}

/** Koefisien kekasaran Hazen-Williams per material pipa. */
export const KEKASARAN_HW: Record<string, number> = {
  PVC: 140,
  HDPE: 140,
  ACP: 140,
  DCI: 130,
  GIP: 120,
  Steel: 120,
  Lainnya: 130,
}

export function kekasaranDariMaterial(material: string | null | undefined): number {
  if (!material) return 130
  return KEKASARAN_HW[material] ?? 130
}

export type JenisNode = 'junction' | 'reservoir' | 'tank'

export type NodeModel = {
  id: string
  jenis: JenisNode
  lat: number
  lng: number
  /** Elevasi junction/tank (meter). Null bila tidak ada data; .inp memakai 0. */
  elevasiM: number | null
  /** True bila elevasi junction berasal dari deteksi DEM, bukan data aset. */
  elevasiDariDem?: boolean
  /** Head reservoir (meter). Hanya untuk jenis reservoir. */
  headM: number | null
  demandLps: number
  nama: string | null
  /** Id fitur arsgis asal node ini, bila dari aset titik. */
  featureId: number | null
  tank: { levelAwalM: number; levelMinM: number; levelMaksM: number; diameterM: number } | null
}

export type PipaModel = {
  id: string
  featureId: number | null
  dari: string
  ke: string
  panjangM: number
  diameterMm: number
  kekasaranC: number
  material: string | null
  nama: string | null
  /** Garis pipa sebagai [lng, lat] untuk digambar ulang di peta. */
  coords: [number, number][]
  diameterAsumsi: boolean
  /** Pipa penghubung buatan dari sumber ke junction, bukan aset arsgis. */
  penghubungSumber: boolean
}

export type ModelSimulasi = {
  judul: string
  /** Identitas jaringan/unit yang sedang dipilih, untuk disimpan terikat unit SPAM. */
  networkId: number | null
  unitSpamId: number | null
  namaUnit: string | null
  nodes: NodeModel[]
  pipes: PipaModel[]
  inp: string
  /** Hal yang membuat simulasi tidak boleh dijalankan. */
  kesalahan: string[]
  peringatan: string[]
  belumDimodelkan: { jenis: string; label: string; jumlah: number }[]
  statistik: {
    jumlahJunction: number
    jumlahSumber: number
    jumlahPipa: number
    demandTotalLps: number
    srTeralokasi: number
    srTidakTeralokasi: number
    pipaDiameterAsumsi: number
    nodeTanpaElevasi: number
    /** Junction yang elevasinya dari data aset terdekat. */
    elevasiDariAset: number
    /** Junction yang elevasinya dari deteksi DEM. */
    elevasiDariDem: number
    pipaTerputusDariSumber: number
  }
}

const LABEL_BELUM: Record<string, string> = {
  valve: 'Katup (valve)',
  pompa: 'Pompa',
  bak_penahan_tekanan: 'Bak Pelepas Tekan (BPT)',
  meter_induk: 'Meter induk',
  tapping: 'Tapping pipa',
  hidran_umum: 'Hidran umum',
}

const JENIS_SUMBER = new Set(['reservoir', 'intake', 'bronkaptering', 'mata_air', 'sumur_bor'])

/** Jarak haversine meter antara dua titik [lng, lat]. */
export function jarakM(a: [number, number], b: [number, number]): number {
  const R = 6371000
  const dLat = ((b[1] - a[1]) * Math.PI) / 180
  const dLng = ((b[0] - a[0]) * Math.PI) / 180
  const lat1 = (a[1] * Math.PI) / 180
  const lat2 = (b[1] * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function panjangGarisM(coords: [number, number][]): number {
  let total = 0
  for (let i = 1; i < coords.length; i++) total += jarakM(coords[i - 1], coords[i])
  return total
}

function titikDari(f: PipeFeature): [number, number] | null {
  if (f.geometry.type !== 'Point') return null
  const [lng, lat] = f.geometry.coordinates
  return [lng, lat]
}

/** Bagian-bagian garis sebuah fitur pipa. MultiLineString menjadi beberapa bagian. */
function bagianGaris(f: PipeFeature): [number, number][][] {
  if (f.geometry.type === 'LineString') return [f.geometry.coordinates as [number, number][]]
  if (f.geometry.type === 'MultiLineString') return f.geometry.coordinates as [number, number][][]
  return []
}

type IdentitasJaringan = { networkId: number | null; unitSpamId: number | null; namaUnit: string | null }

/**
 * Susun model EPANET steady-state dari fitur satu jaringan.
 *
 * Junction diturunkan dari ujung pipa (snapping toleransi asumsi). Sumber
 * (reservoir/intake/bronkaptering/mata air/sumur bor/menara air) disambungkan ke
 * junction terdekat dalam radius asumsi. SR menjadi demand di junction
 * terdekat. Pipa pada komponen yang tidak terhubung ke sumber dikeluarkan
 * dari model dan dilaporkan, bukan dijalankan diam-diam.
 */
export function bangunModel(
  features: PipeFeature[],
  asumsi: AsumsiSimulasi,
  judul: string,
  identitas: IdentitasJaringan,
): ModelSimulasi {
  const peringatan: string[] = []
  const kesalahan: string[] = []

  const aktif = features.filter((f) => f.properties.status === 'aktif')
  const tidakAktif = features.length - aktif.length
  if (tidakAktif > 0) {
    peringatan.push(`${tidakAktif} aset berstatus bukan aktif tidak ikut dimodelkan.`)
  }

  // --- Pipa dan junction dari ujungnya -------------------------------------
  const nodes: NodeModel[] = []
  const cariJunction = (titik: [number, number]): NodeModel => {
    for (const n of nodes) {
      if (n.jenis === 'junction' && jarakM(titik, [n.lng, n.lat]) <= asumsi.toleransiSnapM) return n
    }
    const node: NodeModel = {
      id: `J${nodes.filter((n) => n.jenis === 'junction').length + 1}`,
      jenis: 'junction',
      lat: titik[1],
      lng: titik[0],
      elevasiM: null,
      headM: null,
      demandLps: 0,
      nama: null,
      featureId: null,
      tank: null,
    }
    nodes.push(node)
    return node
  }

  const pipes: PipaModel[] = []
  let pipaDiameterAsumsi = 0
  let pipaMulti = 0
  let pipaDilewati = 0
  for (const f of aktif) {
    if (f.properties.feature_type !== 'pipa') continue
    const bagian = bagianGaris(f)
    if (bagian.length === 0) {
      pipaDilewati++
      continue
    }
    if (bagian.length > 1) pipaMulti++
    bagian.forEach((coords, i) => {
      if (coords.length < 2) {
        pipaDilewati++
        return
      }
      const dari = cariJunction(coords[0])
      const ke = cariJunction(coords[coords.length - 1])
      if (dari.id === ke.id) {
        pipaDilewati++
        return
      }
      const panjang = panjangGarisM(coords)
      if (panjang < 0.5) {
        pipaDilewati++
        return
      }
      const diameterAsumsi = f.properties.diameter_mm === null || f.properties.diameter_mm === undefined
      if (diameterAsumsi) pipaDiameterAsumsi++
      pipes.push({
        id: bagian.length > 1 ? `P${f.id}_${i + 1}` : `P${f.id}`,
        featureId: f.id,
        dari: dari.id,
        ke: ke.id,
        panjangM: Math.max(panjang, 1),
        diameterMm: diameterAsumsi ? asumsi.diameterAsumsiMm : (f.properties.diameter_mm as number),
        kekasaranC: kekasaranDariMaterial(f.properties.material),
        material: f.properties.material,
        nama: f.properties.nama,
        coords,
        diameterAsumsi,
        penghubungSumber: false,
      })
    })
  }
  if (pipaMulti > 0) peringatan.push(`${pipaMulti} pipa MultiLineString dimodelkan sebagai beberapa ruas terpisah.`)
  if (pipaDilewati > 0) {
    peringatan.push(
      `${pipaDilewati} ruas pipa dilewati (geometri bukan garis, kedua ujung bertemu dalam toleransi snap, atau panjang mendekati nol).`,
    )
  }
  if (pipaDiameterAsumsi > 0) {
    peringatan.push(
      `${pipaDiameterAsumsi} pipa tidak punya diameter; dipakai diameter asumsi ${asumsi.diameterAsumsiMm} mm. Hasil tekanan pada ruas itu indikatif.`,
    )
  }
  if (pipes.length === 0) {
    kesalahan.push('Tidak ada pipa aktif yang bisa dimodelkan pada jaringan ini. Periksa data pipa unit terpilih.')
  }

  // --- Elevasi junction dari aset titik terdekat yang punya elevasi_m ------
  const titikBerelevasi = aktif
    .map((f) => ({ titik: titikDari(f), elevasi: f.properties.elevasi_m }))
    .filter((x): x is { titik: [number, number]; elevasi: number } => x.titik !== null && x.elevasi != null)
  let nodeTanpaElevasi = 0
  for (const n of nodes) {
    let terbaik: number | null = null
    let jarakTerbaik = Infinity
    for (const t of titikBerelevasi) {
      const d = jarakM([n.lng, n.lat], t.titik)
      if (d <= 100 && d < jarakTerbaik) {
        jarakTerbaik = d
        terbaik = t.elevasi
      }
    }
    n.elevasiM = terbaik
    if (terbaik === null) nodeTanpaElevasi++
  }
  if (nodeTanpaElevasi > 0) {
    peringatan.push(
      `${nodeTanpaElevasi} dari ${nodes.length} junction tidak punya elevasi (dianggap 0 m). Tekanan hasil simulasi indikatif sampai elevasi node dilengkapi.`,
    )
  }

  // --- Sumber ---------------------------------------------------------------
  let jumlahSumber = 0
  let sumberTanpaSambungan = 0
  let sumberTanpaElevasi = 0
  let penghubung = 0
  for (const f of aktif) {
    const jenis = f.properties.feature_type
    if (!JENIS_SUMBER.has(jenis) && jenis !== 'menara_air') continue
    const titik = titikDari(f)
    if (!titik) continue

    // Junction terdekat untuk disambungkan.
    let terdekat: NodeModel | null = null
    let jarakTerdekat = Infinity
    for (const n of nodes) {
      if (n.jenis !== 'junction') continue
      const d = jarakM(titik, [n.lng, n.lat])
      if (d < jarakTerdekat) {
        jarakTerdekat = d
        terdekat = n
      }
    }
    if (!terdekat || jarakTerdekat > asumsi.radiusSumberM) {
      sumberTanpaSambungan++
      continue
    }

    const elevasi = f.properties.elevasi_m ?? null
    const nodeSumber: NodeModel = {
      id: `S${f.id}`,
      jenis: 'reservoir',
      lat: titik[1],
      lng: titik[0],
      elevasiM: elevasi,
      headM: null,
      demandLps: 0,
      nama: f.properties.nama,
      featureId: f.id,
      tank: null,
    }
    if (jenis === 'menara_air' && f.properties.kapasitas_m3 != null && f.properties.kapasitas_m3 > 0) {
      // Tank sederhana: tinggi berguna 2,5 m, diameter dari kapasitas.
      const tinggi = 2.5
      nodeSumber.jenis = 'tank'
      nodeSumber.tank = {
        levelAwalM: 2,
        levelMinM: 0.5,
        levelMaksM: 3,
        diameterM: Math.sqrt((4 * f.properties.kapasitas_m3) / (Math.PI * tinggi)),
      }
      if (elevasi === null) sumberTanpaElevasi++
    } else {
      if (jenis === 'menara_air') {
        peringatan.push(
          `Menara air ${f.properties.nama ?? `#${f.id}`} tidak punya kapasitas; dimodelkan sebagai reservoir dengan head tetap.`,
        )
      }
      nodeSumber.headM = elevasi ?? asumsi.headSumberManualM ?? 0
      if (elevasi === null && asumsi.headSumberManualM === null) sumberTanpaElevasi++
    }
    nodes.push(nodeSumber)
    jumlahSumber++

    if (jarakTerdekat <= asumsi.toleransiSnapM) {
      // Sumber menempel di junction: sambungkan dengan pipa sangat pendek
      // berdiameter besar supaya headloss-nya dapat diabaikan.
      pipes.push({
        id: `PS${f.id}`,
        featureId: null,
        dari: nodeSumber.id,
        ke: terdekat.id,
        panjangM: 1,
        diameterMm: 300,
        kekasaranC: 140,
        material: null,
        nama: `Penghubung ${f.properties.nama ?? 'sumber'}`,
        coords: [titik, [terdekat.lng, terdekat.lat]],
        diameterAsumsi: false,
        penghubungSumber: true,
      })
    } else {
      penghubung++
      pipes.push({
        id: `PS${f.id}`,
        featureId: null,
        dari: nodeSumber.id,
        ke: terdekat.id,
        panjangM: Math.max(jarakTerdekat, 1),
        diameterMm: 300,
        kekasaranC: 140,
        material: null,
        nama: `Penghubung ${f.properties.nama ?? 'sumber'}`,
        coords: [titik, [terdekat.lng, terdekat.lat]],
        diameterAsumsi: false,
        penghubungSumber: true,
      })
    }
  }
  if (penghubung > 0) {
    peringatan.push(
      `${penghubung} sumber disambungkan ke junction terdekat dengan pipa penghubung buatan (diameter 300 mm) karena titik sumber tidak menempel di ujung pipa.`,
    )
  }
  if (sumberTanpaSambungan > 0) {
    peringatan.push(
      `${sumberTanpaSambungan} sumber tidak tersambung karena junction terdekat lebih jauh dari ${asumsi.radiusSumberM} m. Periksa posisi sumber atau naikkan radius sambungan sumber.`,
    )
  }
  if (sumberTanpaElevasi > 0) {
    peringatan.push(
      `${sumberTanpaElevasi} sumber tidak punya elevasi dan head manual belum diisi; head dianggap 0 m. Isi head sumber manual pada asumsi agar tekanan masuk akal.`,
    )
  }
  if (jumlahSumber === 0 && pipes.length > 0) {
    kesalahan.push(
      'Tidak ada sumber air (reservoir/intake/bronkaptering/mata air/sumur bor/menara air) yang tersambung ke jaringan. Simulasi butuh minimal satu sumber.',
    )
  }

  // --- Demand dari SR -------------------------------------------------------
  let srTeralokasi = 0
  let srTidakTeralokasi = 0
  const srFitur = aktif.filter((f) => f.properties.feature_type === 'sr')
  for (const f of srFitur) {
    const titik = titikDari(f)
    if (!titik) {
      srTidakTeralokasi++
      continue
    }
    let terdekat: NodeModel | null = null
    let jarakTerdekat = Infinity
    for (const n of nodes) {
      if (n.jenis !== 'junction') continue
      const d = jarakM(titik, [n.lng, n.lat])
      if (d < jarakTerdekat) {
        jarakTerdekat = d
        terdekat = n
      }
    }
    if (terdekat && jarakTerdekat <= asumsi.radiusSrM) {
      terdekat.demandLps += asumsi.demandPerSrLps
      srTeralokasi++
    } else {
      srTidakTeralokasi++
    }
  }
  if (srTidakTeralokasi > 0) {
    peringatan.push(
      `${srTidakTeralokasi} sambungan rumah tidak teralokasi karena junction terdekat lebih jauh dari ${asumsi.radiusSrM} m; demand-nya tidak ikut dihitung.`,
    )
  }
  const junction = nodes.filter((n) => n.jenis === 'junction')
  if (srFitur.length === 0 && asumsi.jumlahSrManual !== null && asumsi.jumlahSrManual > 0 && junction.length > 0) {
    const perJunction = (asumsi.jumlahSrManual * asumsi.demandPerSrLps) / junction.length
    for (const n of junction) n.demandLps += perJunction
    peringatan.push(
      `Data SR tidak dipakai; demand ${asumsi.jumlahSrManual} SR manual dibagi rata ke ${junction.length} junction.`,
    )
  }

  // --- Komponen terhubung ke sumber ----------------------------------------
  const tetangga = new Map<string, string[]>()
  for (const p of pipes) {
    tetangga.set(p.dari, [...(tetangga.get(p.dari) ?? []), p.ke])
    tetangga.set(p.ke, [...(tetangga.get(p.ke) ?? []), p.dari])
  }
  const terhubung = new Set<string>()
  const antre = nodes.filter((n) => n.jenis !== 'junction').map((n) => n.id)
  while (antre.length) {
    const id = antre.pop() as string
    if (terhubung.has(id)) continue
    terhubung.add(id)
    for (const t of tetangga.get(id) ?? []) antre.push(t)
  }
  const pipesTerhubung = pipes.filter((p) => terhubung.has(p.dari) && terhubung.has(p.ke))
  const pipaTerputus = pipes.length - pipesTerhubung.length
  if (pipaTerputus > 0 && jumlahSumber > 0) {
    peringatan.push(
      `${pipaTerputus} ruas pipa berada pada komponen yang tidak terhubung ke sumber mana pun dan dikeluarkan dari model. Periksa sambungan ujung pipa atau naikkan toleransi snap.`,
    )
  }
  const nodesTerhubung = nodes.filter((n) => terhubung.has(n.id))
  const demandTotal = nodesTerhubung.reduce((s, n) => s + n.demandLps, 0)
  if (pipesTerhubung.length > 0 && jumlahSumber > 0 && demandTotal <= 0) {
    kesalahan.push(
      'Demand total nol: tidak ada SR teralokasi. Isi jumlah SR manual pada asumsi, atau masuk dengan peran yang bisa membaca data SR.',
    )
  }

  // --- Belum dimodelkan ------------------------------------------------------
  const belum = new Map<string, number>()
  for (const f of aktif) {
    const jenis = f.properties.feature_type
    if (jenis in LABEL_BELUM) belum.set(jenis, (belum.get(jenis) ?? 0) + 1)
  }
  const belumDimodelkan = [...belum.entries()].map(([jenis, jumlah]) => ({
    jenis,
    label: LABEL_BELUM[jenis],
    jumlah,
  }))

  const model: ModelSimulasi = {
    judul,
    networkId: identitas.networkId,
    unitSpamId: identitas.unitSpamId,
    namaUnit: identitas.namaUnit,
    nodes: nodesTerhubung,
    pipes: pipesTerhubung,
    inp: '',
    kesalahan,
    peringatan,
    belumDimodelkan,
    statistik: {
      jumlahJunction: nodesTerhubung.filter((n) => n.jenis === 'junction').length,
      jumlahSumber,
      jumlahPipa: pipesTerhubung.length,
      demandTotalLps: demandTotal,
      srTeralokasi: srTeralokasi,
      srTidakTeralokasi: srTidakTeralokasi,
      pipaDiameterAsumsi,
      nodeTanpaElevasi: nodesTerhubung.filter(
        (n) => n.jenis === 'junction' && n.elevasiM === null,
      ).length,
      elevasiDariAset: nodesTerhubung.filter(
        (n) => n.jenis === 'junction' && n.elevasiM !== null,
      ).length,
      elevasiDariDem: 0,
      pipaTerputusDariSumber: pipaTerputus,
    },
  }
  model.inp = buatInp(model, asumsi)
  return model
}

/**
 * Isi elevasi junction yang tidak punya elevasi dari aset terdekat dengan
 * hasil deteksi DEM per id node, menggantikan asumsi 0 m. Junction yang
 * deteksinya gagal (hasil null) tetap tanpa elevasi dan dilaporkan.
 * Peringatan elevasi lama diganti ringkasan asal elevasi yang jujur dan
 * teks .inp disusun ulang.
 */
export function terapkanElevasiDem(
  model: ModelSimulasi,
  hasil: ReadonlyMap<string, number | null>,
  asumsi?: AsumsiSimulasi,
): ModelSimulasi {
  const nodes = model.nodes.map((n) => {
    if (n.jenis !== 'junction' || n.elevasiM !== null) return n
    const v = hasil.get(n.id)
    return v === null || v === undefined ? n : { ...n, elevasiM: v, elevasiDariDem: true }
  })
  const junction = nodes.filter((n) => n.jenis === 'junction')
  const dariDem = junction.filter((n) => n.elevasiDariDem).length
  const dariAset = junction.filter((n) => n.elevasiM !== null && !n.elevasiDariDem).length
  const tetapKosong = junction.filter((n) => n.elevasiM === null).length
  const peringatan = model.peringatan.filter((p) => !p.includes('tidak punya elevasi (dianggap 0 m)'))
  if (dariDem > 0 || tetapKosong > 0) {
    peringatan.push(
      `Elevasi junction: ${dariAset} dari data aset terdekat, ${dariDem} dari DEM Copernicus 90 m ` +
        `(Open-Meteo), ${tetapKosong} tetap dianggap 0 m karena deteksi gagal. Nilai DEM adalah model ` +
        `permukaan 90 m dan bisa meleset beberapa meter, jadi tekanan hasil simulasi indikatif.`,
    )
  }
  const berikut: ModelSimulasi = {
    ...model,
    nodes,
    peringatan,
    statistik: {
      ...model.statistik,
      nodeTanpaElevasi: tetapKosong,
      elevasiDariAset: dariAset,
      elevasiDariDem: dariDem,
    },
  }
  berikut.inp = buatInp(berikut, asumsi)
  return berikut
}

function angka(n: number, desimal = 4): string {
  return Number(n.toFixed(desimal)).toString()
}

/** Teks .inp EPANET (UNITS LPS, HEADLOSS H-W) dari model. */
export function buatInp(model: Pick<ModelSimulasi, 'judul' | 'nodes' | 'pipes'>, asumsi?: AsumsiSimulasi): string {
  const baris: string[] = []
  baris.push('[TITLE]', model.judul.replace(/[\r\n]+/g, ' '), '')
  if (asumsi) {
    baris.push(
      `; Dibuat arsgis. Asumsi: snap ${asumsi.toleransiSnapM} m, demand ${asumsi.demandPerSrLps} L/detik/SR, ` +
        `diameter asumsi ${asumsi.diameterAsumsiMm} mm, radius SR ${asumsi.radiusSrM} m, radius sumber ${asumsi.radiusSumberM} m.`,
      '',
    )
  }
  baris.push('[JUNCTIONS]', ';ID Elevasi Demand')
  for (const n of model.nodes.filter((x) => x.jenis === 'junction')) {
    baris.push(`${n.id} ${angka(n.elevasiM ?? 0, 2)} ${angka(n.demandLps, 6)}`)
  }
  baris.push('', '[RESERVOIRS]', ';ID Head')
  for (const n of model.nodes.filter((x) => x.jenis === 'reservoir')) {
    baris.push(`${n.id} ${angka(n.headM ?? 0, 2)}`)
  }
  const tanks = model.nodes.filter((x) => x.jenis === 'tank')
  if (tanks.length) {
    baris.push('', '[TANKS]', ';ID Elevasi LevelAwal LevelMin LevelMaks Diameter VolumeMin')
    for (const n of tanks) {
      const t = n.tank as NonNullable<NodeModel['tank']>
      baris.push(
        `${n.id} ${angka(n.elevasiM ?? 0, 2)} ${t.levelAwalM} ${t.levelMinM} ${t.levelMaksM} ${angka(t.diameterM, 2)} 0`,
      )
    }
  }
  baris.push('', '[PIPES]', ';ID Dari Ke Panjang Diameter Kekasaran MinorLoss Status')
  for (const p of model.pipes) {
    baris.push(`${p.id} ${p.dari} ${p.ke} ${angka(p.panjangM, 2)} ${p.diameterMm} ${p.kekasaranC} 0 Open`)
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
  for (const n of model.nodes) {
    baris.push(`${n.id} ${angka(n.lng, 7)} ${angka(n.lat, 7)}`)
  }
  const vertices = model.pipes.flatMap((p) =>
    p.coords.slice(1, -1).map((c) => `${p.id} ${angka(c[0], 7)} ${angka(c[1], 7)}`),
  )
  if (vertices.length) {
    baris.push('', '[VERTICES]', ';Pipa Bujur Lintang', ...vertices)
  }
  baris.push('', '[END]', '')
  return baris.join('\n')
}

// ---------------------------------------------------------------------------
// Parser .inp untuk impor
// ---------------------------------------------------------------------------

export type NodeImpor = {
  id: string
  /** Nama asli elemen bila ada (mis. dari impor peta); dipakai sebagai nama aset. */
  nama?: string
  jenis: JenisNode
  elevasiM: number | null
  demandLps: number
  headM: number | null
  tank: NodeModel['tank']
  /** Koordinat mentah dari [COORDINATES] sebagai [x, y]; null bila tidak ada. */
  koordinat: [number, number] | null
}

export type JenisKatup = 'PRV' | 'PSV' | 'TCV'

export type LinkImpor = {
  id: string
  /** Nama asli elemen bila ada (mis. dari impor peta); dipakai sebagai nama aset. */
  nama?: string
  jenis: 'pipa' | 'pompa' | 'valve'
  dari: string
  ke: string
  panjangM: number | null
  diameterMm: number | null
  kekasaranC: number | null
  vertices: [number, number][]
  /** Status pipa dari .inp (Open/Closed); null bila tidak tertulis. */
  status: 'buka' | 'tutup' | null
  /** Pompa: titik kurva pertama dari [CURVES] yang dirujuk, bila ada. */
  pompa: { debitLps: number; headM: number } | null
  /** Katup: jenis dan setting (tekanan meter untuk PRV/PSV, koefisien untuk TCV). */
  katup: { jenis: JenisKatup; setting: number } | null
}

export type ModelImpor = {
  judul: string
  inp: string
  nodes: NodeImpor[]
  links: LinkImpor[]
  peringatan: string[]
  /** True bila semua koordinat node masuk rentang bujur/lintang yang wajar. */
  koordinatGeografis: boolean
}

export class InpTidakValid extends Error {}

/** Jumlah angka desimal pada teks angka mentah; 107.190 terbaca 3, bukan 2. */
function desimalMentah(teks: string | undefined): number | null {
  if (!teks) return null
  const cocok = teks.trim().match(/^[+-]?(\d+)(?:\.(\d+))?(?:[eE]([+-]?\d+))?$/)
  if (!cocok) return null
  const desimal = cocok[2]?.length ?? 0
  const eksponen = cocok[3] ? Number(cocok[3]) : 0
  return Math.max(0, desimal - eksponen)
}

/**
 * Bersihkan titik belok yang tidak menambah bentuk jalur: duplikat berurutan
 * persis sama dan titik yang persis sama dengan salah satu node ujung.
 * Hanya geometri tampil/aset; teks .inp asli tidak diubah.
 */
export function bersihkanVertices(
  vertices: [number, number][],
  ujungA?: [number, number] | null,
  ujungB?: [number, number] | null,
): [number, number][] {
  const hasil: [number, number][] = []
  for (const v of vertices) {
    if (ujungA && v[0] === ujungA[0] && v[1] === ujungA[1]) continue
    if (ujungB && v[0] === ujungB[0] && v[1] === ujungB[1]) continue
    const terakhir = hasil[hasil.length - 1]
    if (terakhir && v[0] === terakhir[0] && v[1] === terakhir[1]) continue
    hasil.push(v)
  }
  return hasil
}


function parseAngka(s: string | undefined): number | null {
  if (s === undefined) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}

/**
 * Parse berkas .inp secukupnya untuk ditampilkan dan disimulasikan ulang.
 * Melempar InpTidakValid dengan pesan Bahasa Indonesia bila section kunci
 * hilang. Koordinat bukan lat/lng tidak menggagalkan parse; ditandai lewat
 * koordinatGeografis=false supaya peta dan penulisan aset bisa diblokir.
 */
export function parseInp(teks: string): ModelImpor {
  const peringatan: string[] = []
  const sections = new Map<string, string[][]>()
  let judul = ''
  let sectionAktif: string | null = null
  for (const mentah of teks.split(/\r?\n/)) {
    const tanpaKomentar = mentah.split(';')[0].trim()
    if (!tanpaKomentar) continue
    const cocok = tanpaKomentar.match(/^\[([A-Za-z]+)\]$/)
    if (cocok) {
      sectionAktif = cocok[1].toUpperCase()
      if (!sections.has(sectionAktif)) sections.set(sectionAktif, [])
      continue
    }
    if (!sectionAktif) continue
    if (sectionAktif === 'TITLE') {
      if (!judul) judul = tanpaKomentar
      continue
    }
    sections.get(sectionAktif)?.push(tanpaKomentar.split(/\s+/))
  }

  const junctions = sections.get('JUNCTIONS') ?? []
  const reservoirs = sections.get('RESERVOIRS') ?? []
  const tanks = sections.get('TANKS') ?? []
  const pipes = sections.get('PIPES') ?? []
  if (junctions.length + reservoirs.length + tanks.length === 0) {
    throw new InpTidakValid(
      'Berkas tidak memuat section [JUNCTIONS], [RESERVOIRS], atau [TANKS]. Pastikan berkas ini model EPANET (.inp).',
    )
  }
  if (pipes.length === 0 && !(sections.get('PUMPS')?.length || sections.get('VALVES')?.length)) {
    throw new InpTidakValid('Berkas tidak memuat section [PIPES]. Model tanpa pipa tidak bisa disimulasikan.')
  }

  const koordinat = new Map<string, [number, number]>()
  const desimalKoordinat: number[] = []
  for (const [id, x, y] of sections.get('COORDINATES') ?? []) {
    const nx = parseAngka(x)
    const ny = parseAngka(y)
    if (id && nx !== null && ny !== null) {
      koordinat.set(id, [nx, ny])
      const dx = desimalMentah(x)
      const dy = desimalMentah(y)
      if (dx !== null && dy !== null) desimalKoordinat.push(Math.min(dx, dy))
    }
  }
  if (koordinat.size === 0) {
    peringatan.push(
      'Berkas tidak punya section [COORDINATES]; jaringan tidak bisa digambar di peta dan tidak bisa dijadikan aset, tetapi simulasi tetap bisa dijalankan.',
    )
  }

  const nodes: NodeImpor[] = []
  for (const [id, elevasi, demand] of junctions) {
    if (!id) continue
    nodes.push({
      id,
      jenis: 'junction',
      elevasiM: parseAngka(elevasi),
      demandLps: parseAngka(demand) ?? 0,
      headM: null,
      tank: null,
      koordinat: koordinat.get(id) ?? null,
    })
  }
  for (const [id, head] of reservoirs) {
    if (!id) continue
    nodes.push({
      id,
      jenis: 'reservoir',
      elevasiM: null,
      demandLps: 0,
      headM: parseAngka(head),
      tank: null,
      koordinat: koordinat.get(id) ?? null,
    })
  }
  for (const [id, elevasi, levelAwal, levelMin, levelMaks, diameter] of tanks) {
    if (!id) continue
    nodes.push({
      id,
      jenis: 'tank',
      elevasiM: parseAngka(elevasi),
      demandLps: 0,
      headM: null,
      tank: {
        levelAwalM: parseAngka(levelAwal) ?? 0,
        levelMinM: parseAngka(levelMin) ?? 0,
        levelMaksM: parseAngka(levelMaks) ?? 0,
        diameterM: parseAngka(diameter) ?? 0,
      },
      koordinat: koordinat.get(id) ?? null,
    })
  }

  const verticesPerPipa = new Map<string, [number, number][]>()
  const desimalVertices: number[] = []
  for (const [id, x, y] of sections.get('VERTICES') ?? []) {
    const nx = parseAngka(x)
    const ny = parseAngka(y)
    if (id && nx !== null && ny !== null) {
      verticesPerPipa.set(id, [...(verticesPerPipa.get(id) ?? []), [nx, ny]])
      const dx = desimalMentah(x)
      const dy = desimalMentah(y)
      if (dx !== null && dy !== null) desimalVertices.push(Math.min(dx, dy))
    }
  }

  // Kurva pompa: titik pertama tiap kurva di [CURVES] (ID Debit Head).
  const titikKurva = new Map<string, { debitLps: number; headM: number }>()
  for (const [id, debit, head] of sections.get('CURVES') ?? []) {
    const d = parseAngka(debit)
    const h = parseAngka(head)
    if (id && d !== null && h !== null && !titikKurva.has(id)) titikKurva.set(id, { debitLps: d, headM: h })
  }

  const links: LinkImpor[] = []
  for (const [id, dari, ke, panjang, diameter, kekasaran, , status] of pipes) {
    if (!id || !dari || !ke) continue
    links.push({
      id,
      jenis: 'pipa',
      dari,
      ke,
      panjangM: parseAngka(panjang),
      diameterMm: parseAngka(diameter),
      kekasaranC: parseAngka(kekasaran),
      vertices: verticesPerPipa.get(id) ?? [],
      status: status?.toLowerCase() === 'closed' ? 'tutup' : status?.toLowerCase() === 'open' ? 'buka' : null,
      pompa: null,
      katup: null,
    })
  }
  for (const baris of sections.get('PUMPS') ?? []) {
    const [id, dari, ke] = baris
    if (!id || !dari || !ke) continue
    // Bentuk: ID Dari Ke HEAD KurvaID | POWER Nilai | SPEED Nilai ...
    const idxHead = baris.findIndex((b) => b.toUpperCase() === 'HEAD')
    const kurvaId = idxHead >= 0 ? baris[idxHead + 1] : undefined
    const pompa = kurvaId ? (titikKurva.get(kurvaId) ?? null) : null
    if (!pompa) {
      peringatan.push(
        `Pompa ${id} tidak memakai kurva HEAD yang terbaca; di editor halaman simulasi pompa ini memakai titik kurva bawaan dan perlu diperiksa.`,
      )
    }
    links.push({
      id,
      jenis: 'pompa',
      dari,
      ke,
      panjangM: null,
      diameterMm: null,
      kekasaranC: null,
      vertices: verticesPerPipa.get(id) ?? [],
      status: null,
      pompa,
      katup: null,
    })
  }
  for (const [id, dari, ke, diameter, jenisKatup, setting] of sections.get('VALVES') ?? []) {
    if (!id || !dari || !ke) continue
    const jenisUpper = (jenisKatup ?? '').toUpperCase()
    const jenis: JenisKatup = jenisUpper === 'PSV' || jenisUpper === 'TCV' ? jenisUpper : 'PRV'
    if (jenisUpper && jenisUpper !== jenis) {
      peringatan.push(
        `Katup ${id} berjenis ${jenisUpper} yang belum didukung editor; diperlakukan sebagai PRV dan perlu diperiksa.`,
      )
    }
    links.push({
      id,
      jenis: 'valve',
      dari,
      ke,
      panjangM: null,
      diameterMm: parseAngka(diameter),
      kekasaranC: null,
      vertices: verticesPerPipa.get(id) ?? [],
      status: null,
      pompa: null,
      katup: { jenis, setting: parseAngka(setting) ?? 0 },
    })
  }

  const idNode = new Set(nodes.map((n) => n.id))
  const linkYatim = links.filter((l) => !idNode.has(l.dari) || !idNode.has(l.ke))
  if (linkYatim.length > 0) {
    peringatan.push(`${linkYatim.length} link menunjuk node yang tidak ada di berkas; link itu tidak digambar di peta.`)
  }

  const berkoordinat = nodes.filter((n) => n.koordinat !== null)
  const koordinatGeografis =
    berkoordinat.length > 0 &&
    berkoordinat.every((n) => {
      const [x, y] = n.koordinat as [number, number]
      return x >= -180 && x <= 180 && y >= -90 && y <= 90
    })
  if (berkoordinat.length > 0 && !koordinatGeografis) {
    peringatan.push(
      'Koordinat pada berkas bukan bujur/lintang (di luar rentang wajar, kemungkinan koordinat lokal/UTM). Simulasi tetap bisa dijalankan, tetapi jaringan tidak digambar di peta dan tidak bisa dijadikan aset unit SPAM.',
    )
  } else if (
    koordinatGeografis &&
    berkoordinat.some((n) => {
      const [x, y] = n.koordinat as [number, number]
      return x < 95 || x > 141 || y < -11 || y > 6
    })
  ) {
    peringatan.push('Sebagian koordinat berada di luar wilayah Indonesia; periksa apakah berkas ini memang jaringan yang dimaksud.')
  }
  if (berkoordinat.length > 0 && berkoordinat.length < nodes.length) {
    peringatan.push(`${nodes.length - berkoordinat.length} node tidak punya koordinat dan tidak digambar di peta.`)
  }

  // Titik belok ganda dibersihkan dari geometri tampil/aset saja.
  let verticesDibersihkan = 0
  for (const l of links) {
    const bersih = bersihkanVertices(l.vertices, koordinat.get(l.dari), koordinat.get(l.ke))
    verticesDibersihkan += l.vertices.length - bersih.length
    l.vertices = bersih
  }
  if (verticesDibersihkan > 0) {
    peringatan.push(
      `${verticesDibersihkan} titik belok ganda atau sama dengan node ujung dibersihkan dari tampilan peta; teks .inp asli dan hasil simulasi tidak berubah.`,
    )
  }

  if (koordinatGeografis) {
    // Presisi kasar: mayoritas baris koordinat hanya <= 3 desimal. Satu
    // langkah 0,001 derajat kira-kira 110 m, jadi layout di peta satelit
    // bisa tampak bergeser dari gambar latar EPANET walau berkas digambar
    // persis apa adanya.
    const kasar = (daftar: number[]) =>
      daftar.length > 0 && daftar.filter((d) => d <= 3).length * 2 > daftar.length
    const desimalUmum = (daftar: number[]) => {
      const hitung = new Map<number, number>()
      for (const d of daftar.filter((x) => x <= 3)) hitung.set(d, (hitung.get(d) ?? 0) + 1)
      return [...hitung.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 3
    }
    if (kasar(desimalKoordinat)) {
      const n = desimalUmum(desimalKoordinat)
      const geser = n >= 3 ? 'sekitar 100 m' : n === 2 ? 'sekitar 1 km' : 'beberapa kilometer'
      peringatan.push(
        `Koordinat node pada berkas hanya ${n} angka desimal, jadi posisi di peta bisa bergeser ${geser} dari posisi sebenarnya dan layout-nya bisa berbeda dari gambar latar di EPANET. Ini bukan kesalahan impor: arsgis menggambar persis isi berkas. Untuk posisi yang tepat, pakai koordinat 6-7 angka desimal dari GIS/Google Earth, atau geser node manual di peta. Simulasi tetap bisa dijalankan.`,
      )
    } else if (kasar(desimalVertices)) {
      const n = desimalUmum(desimalVertices)
      peringatan.push(
        `Koordinat titik belok pipa pada berkas hanya ${n} angka desimal, jadi jalur pipa di peta bisa bergeser sekitar 100 m dari posisi sebenarnya walau node-nya tepat. Pakai koordinat titik belok 6-7 angka desimal dari GIS/Google Earth, atau geser titik belok manual di peta. Simulasi tetap bisa dijalankan.`,
      )
    }

    // Node bertumpuk pada koordinat persis sama.
    const kelompok = new Map<string, string[]>()
    for (const n of berkoordinat) {
      const [x, y] = n.koordinat as [number, number]
      const kunci = `${x},${y}`
      kelompok.set(kunci, [...(kelompok.get(kunci) ?? []), n.id])
    }
    const bertumpuk = [...kelompok.values()].filter((ids) => ids.length > 1)
    if (bertumpuk.length > 0) {
      const tampil = bertumpuk.slice(0, 5).map((ids) => ids.join(' dan ')).join('; ')
      const sisa = bertumpuk.length - 5
      peringatan.push(
        `Ada node bertumpuk pada koordinat yang persis sama: ${tampil}${sisa > 0 ? `; dan ${sisa} kelompok lain` : ''}. Di peta mereka tampil sebagai satu titik; geser node ke posisi sebenarnya bila memang berbeda tempat.`,
      )
    }
  }

  const units = (sections.get('OPTIONS') ?? []).find((b) => b[0]?.toUpperCase() === 'UNITS')?.[1]?.toUpperCase()
  if (units && units !== 'LPS') {
    peringatan.push(
      `Satuan berkas ${units}, bukan LPS. Hasil simulasi mengikuti satuan berkas; label L/detik dan meter pada panel bisa tidak sesuai.`,
    )
  }

  return { judul: judul || 'Model impor EPANET', inp: teks, nodes, links, peringatan, koordinatGeografis }
}

// ---------------------------------------------------------------------------
// Pemetaan model impor menjadi aset unit SPAM
// ---------------------------------------------------------------------------

export type AsetImpor = {
  feature_type: 'pipa' | 'reservoir' | 'menara_air' | 'pompa' | 'valve' | 'sr'
  nama: string
  diameter_mm: number | null
  elevasi_m: number | null
  kapasitas_m3: number | null
  geometry: { type: 'Point' | 'LineString'; coordinates: [number, number] | [number, number][] }
  extra: Record<string, unknown>
}

/**
 * Petakan model impor menjadi baris aset. Hanya dipanggil bila
 * koordinatGeografis true; pemanggil wajib memblokir selain itu.
 * Junction demand 0 tidak menjadi aset titik (hanya ujung pipa).
 */
export function petakanKeAset(model: ModelImpor): { aset: AsetImpor[]; perJenis: Record<string, number> } {
  const aset: AsetImpor[] = []
  const nodePerId = new Map(model.nodes.map((n) => [n.id, n]))

  for (const n of model.nodes) {
    if (!n.koordinat) continue
    if (n.jenis === 'reservoir') {
      aset.push({
        feature_type: 'reservoir',
        nama: n.nama ?? n.id,
        diameter_mm: null,
        elevasi_m: n.headM,
        kapasitas_m3: null,
        geometry: { type: 'Point', coordinates: n.koordinat },
        extra: { sumber: 'impor_epanet', epanet_id: n.id, epanet_jenis: 'reservoir', head_m: n.headM },
      })
    } else if (n.jenis === 'tank') {
      const t = n.tank
      const kapasitas =
        t && t.diameterM > 0 && t.levelMaksM > t.levelMinM
          ? Math.PI * (t.diameterM / 2) ** 2 * (t.levelMaksM - t.levelMinM)
          : null
      aset.push({
        feature_type: 'menara_air',
        nama: n.nama ?? n.id,
        diameter_mm: null,
        elevasi_m: n.elevasiM,
        kapasitas_m3: kapasitas === null ? null : Number(kapasitas.toFixed(2)),
        geometry: { type: 'Point', coordinates: n.koordinat },
        extra: { sumber: 'impor_epanet', epanet_id: n.id, epanet_jenis: 'tank' },
      })
    } else if (n.demandLps > 0) {
      aset.push({
        feature_type: 'sr',
        nama: n.nama ?? n.id,
        diameter_mm: null,
        elevasi_m: n.elevasiM,
        kapasitas_m3: null,
        geometry: { type: 'Point', coordinates: n.koordinat },
        extra: { sumber: 'impor_epanet', epanet_id: n.id, epanet_jenis: 'junction', demand_lps: n.demandLps },
      })
    }
  }

  for (const l of model.links) {
    const a = nodePerId.get(l.dari)?.koordinat
    const b = nodePerId.get(l.ke)?.koordinat
    if (!a || !b) continue
    if (l.jenis === 'pipa') {
      aset.push({
        feature_type: 'pipa',
        nama: l.nama ?? l.id,
        diameter_mm: l.diameterMm === null ? null : Math.round(l.diameterMm),
        elevasi_m: null,
        kapasitas_m3: null,
        geometry: { type: 'LineString', coordinates: [a, ...bersihkanVertices(l.vertices, a, b), b] },
        extra: {
          sumber: 'impor_epanet',
          epanet_id: l.id,
          epanet_jenis: 'pipe',
          dari: l.dari,
          ke: l.ke,
          panjang_m_inp: l.panjangM,
          kekasaran_c: l.kekasaranC,
        },
      })
    } else {
      aset.push({
        feature_type: l.jenis,
        nama: l.nama ?? l.id,
        diameter_mm: l.diameterMm === null ? null : Math.round(l.diameterMm),
        elevasi_m: null,
        kapasitas_m3: null,
        geometry: { type: 'Point', coordinates: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] },
        extra: { sumber: 'impor_epanet', epanet_id: l.id, epanet_jenis: l.jenis, dari: l.dari, ke: l.ke },
      })
    }
  }

  const perJenis: Record<string, number> = {}
  for (const a of aset) perJenis[a.feature_type] = (perJenis[a.feature_type] ?? 0) + 1
  return { aset, perJenis }
}

// ---------------------------------------------------------------------------
// Warna hasil dan CSV
// ---------------------------------------------------------------------------

/** Warna pipa menurut kecepatan (m/detik). Null = belum disimulasikan. */
export function warnaKecepatan(v: number | null): string {
  if (v === null) return '#64748b'
  const a = Math.abs(v)
  if (a < 0.1) return '#9ca3af'
  if (a < 0.5) return '#38bdf8'
  if (a < 1) return '#2563eb'
  if (a < 1.5) return '#f59e0b'
  return '#dc2626'
}

export const LEGENDA_KECEPATAN: { label: string; warna: string }[] = [
  { label: '< 0,1 m/detik', warna: warnaKecepatan(0.05) },
  { label: '0,1–0,5', warna: warnaKecepatan(0.3) },
  { label: '0,5–1,0', warna: warnaKecepatan(0.7) },
  { label: '1,0–1,5', warna: warnaKecepatan(1.2) },
  { label: '> 1,5', warna: warnaKecepatan(2) },
]

/** Warna node menurut tekanan (meter). Null = belum disimulasikan. */
export function warnaTekanan(p: number | null): string {
  if (p === null) return '#64748b'
  if (p < 0) return '#dc2626'
  if (p < 10) return '#f59e0b'
  if (p < 20) return '#eab308'
  if (p <= 40) return '#16a34a'
  return '#7c3aed'
}

export type HasilNode = { id: string; tekananM: number | null; demandLps: number | null }
export type HasilPipa = { id: string; debitLps: number | null; kecepatanMps: number | null }

/** CSV ringkasan hasil (pemisah ; dan desimal koma, siap dibuka Excel Indonesia). */
export function hasilCsv(
  nodes: (HasilNode & { jenis: string; elevasiM: number | null })[],
  pipes: (HasilPipa & { dari: string; ke: string; panjangM: number | null; diameterMm: number | null })[],
): string {
  const fmt = (n: number | null) => (n === null ? '' : n.toFixed(3).replace('.', ','))
  const baris = ['Node;Jenis;Elevasi (m);Demand (L/detik);Tekanan (m)']
  for (const n of nodes) {
    baris.push([n.id, n.jenis, fmt(n.elevasiM), fmt(n.demandLps), fmt(n.tekananM)].join(';'))
  }
  baris.push('', 'Pipa;Dari;Ke;Panjang (m);Diameter (mm);Debit (L/detik);Kecepatan (m/detik)')
  for (const p of pipes) {
    baris.push([p.id, p.dari, p.ke, fmt(p.panjangM), fmt(p.diameterMm), fmt(p.debitLps), fmt(p.kecepatanMps)].join(';'))
  }
  return baris.join('\n') + '\n'
}

/** Lapisan hasil simulasi/impor yang digambar MapView di atas peta. */
export type OverlaySimulasi = {
  pipa: {
    id: string
    label: string
    /** [lat, lng][] siap Leaflet. */
    coords: [number, number][]
    kecepatanMps: number | null
    debitLps: number | null
  }[]
  node: {
    id: string
    label: string
    lat: number
    lng: number
    tekananM: number | null
    jenis: JenisNode
  }[]
}
