import {
  coordsLink,
  idBaru,
  panjangLinkM,
  type LinkEditor,
  type ModelEditor,
  type NodeEditor,
} from './editorModel'
import type { HasilNode, HasilPipa } from './simulasi'

/**
 * Rekomendasi perbaikan model simulasi berbasis aturan + uji skenario.
 *
 * Tanpa AI: temuan diturunkan deterministik dari hasil EPANET terhadap
 * ambang desain, lalu varian perbaikan benar-benar dijalankan ulang di
 * EPANET (oleh pemanggil) dan hanya direkomendasikan bila skor
 * pelanggarannya membaik tanpa temuan kritis baru. Modul ini murni supaya
 * aturan, pembangkit varian, dan penilaiannya bisa diuji unit.
 *
 * Satuan sama dengan editorModel.ts: tekanan/head meter, kecepatan
 * m/detik, debit L/detik, diameter mm, gradien headloss m/km.
 */

export type AmbangRekomendasi = {
  /** Tekanan junction di bawah ini (meter) = peringatan; negatif = kritis. */
  tekananMinM: number
  /** Tekanan junction di atas ini (meter) = peringatan; di atas ini + 40 = kritis. */
  tekananMaksM: number
  /** Kecepatan pipa di atas ini (m/detik) = peringatan; di atas 2x = kritis. */
  kecepatanMaksMps: number
  /** Kecepatan pipa beraliran di bawah ini (m/detik) = info. */
  kecepatanMinMps: number
  /** Gradien headloss di atas ini (m/km) = peringatan; di atas 2x = kritis. */
  headlossMaksMPerKm: number
}

export const AMBANG_DEFAULT: AmbangRekomendasi = {
  tekananMinM: 10,
  tekananMaksM: 60,
  kecepatanMaksMps: 1.5,
  kecepatanMinMps: 0.3,
  headlossMaksMPerKm: 10,
}

export type Keparahan = 'kritis' | 'peringatan' | 'info'

export type JenisTemuan =
  | 'tekananNegatif'
  | 'tekananRendah'
  | 'tekananTinggi'
  | 'kecepatanTinggi'
  | 'kecepatanRendah'
  | 'headlossTinggi'

export type Temuan = {
  /** Kunci stabil jenis+elemen, untuk membandingkan temuan kritis antarskenario. */
  kunci: string
  jenis: JenisTemuan
  keparahan: Keparahan
  elemenKind: 'node' | 'link'
  elemenId: string
  nama?: string
  /** Nilai terukur (meter, m/detik, atau m/km sesuai jenis). */
  nilai: number
  satuan: string
  /** Ambang yang dilanggar. */
  ambang: number
  penjelasan: string
}

export type RingkasanAnalisis = {
  kritis: number
  peringatan: number
  info: number
  total: number
  tekananMinM: number | null
  tekananMaksM: number | null
  kecepatanMaksMps: number | null
}

export type AnalisisRekomendasi = {
  temuan: Temuan[]
  ringkasan: RingkasanAnalisis
  /** Skor pelanggaran berbobot; makin kecil makin baik. */
  skor: number
}

export type HasilUntukAnalisis = {
  nodes: Map<string, HasilNode>
  pipes: Map<string, HasilPipa>
}

const BOBOT: Record<Keparahan, number> = { kritis: 100, peringatan: 10, info: 1 }
const URUT_KEPARAHAN: Record<Keparahan, number> = { kritis: 0, peringatan: 1, info: 2 }

/** Debit di bawah ini dianggap tidak mengalir (L/detik). */
const DEBIT_MIN_ALIR_LPS = 0.01

function fmt(n: number, desimal = 1): string {
  return n.toFixed(desimal).replace('.', ',')
}

/**
 * Gradien headloss Hazen-Williams (m/km) dari debit hasil simulasi:
 * hf/L = 10,67 * Q^1,852 / (C^1,852 * d^4,87), Q m3/detik, d meter.
 * Dihitung sendiri (bukan dari toolkit) supaya konsisten dengan model
 * HEADLOSS H-W yang disusun editor.
 */
export function gradienHeadlossMPerKm(link: LinkEditor, debitLps: number): number {
  const q = Math.abs(debitLps) / 1000
  const d = link.diameterMm / 1000
  if (q <= 0 || d <= 0 || link.kekasaranC <= 0) return 0
  return (10.67 * q ** 1.852) / (link.kekasaranC ** 1.852 * d ** 4.87) * 1000
}

/** Skor satu temuan: bobot keparahan ditambah kelebihan relatif terhadap ambang (dijepit). */
function skorTemuan(t: Temuan, ambang: AmbangRekomendasi): number {
  let kelebihan = 0
  switch (t.jenis) {
    case 'tekananNegatif':
      kelebihan = Math.abs(t.nilai) / Math.max(ambang.tekananMinM, 1)
      break
    case 'tekananRendah':
      kelebihan = (ambang.tekananMinM - t.nilai) / Math.max(ambang.tekananMinM, 1)
      break
    case 'tekananTinggi':
      kelebihan = (t.nilai - ambang.tekananMaksM) / Math.max(ambang.tekananMaksM, 1)
      break
    case 'kecepatanTinggi':
      kelebihan = (t.nilai - ambang.kecepatanMaksMps) / Math.max(ambang.kecepatanMaksMps, 0.1)
      break
    case 'kecepatanRendah':
      kelebihan = (ambang.kecepatanMinMps - t.nilai) / Math.max(ambang.kecepatanMinMps, 0.1)
      break
    case 'headlossTinggi':
      kelebihan = (t.nilai - ambang.headlossMaksMPerKm) / Math.max(ambang.headlossMaksMPerKm, 1)
      break
  }
  return BOBOT[t.keparahan] * (1 + Math.min(Math.max(kelebihan, 0), 2))
}

/** Periksa hasil simulasi terhadap ambang; reservoir/tangki bukan temuan tekanan. */
export function analisisRekomendasi(
  model: ModelEditor,
  hasil: HasilUntukAnalisis,
  ambang: AmbangRekomendasi = AMBANG_DEFAULT,
): AnalisisRekomendasi {
  const temuan: Temuan[] = []
  const tekananJunction: number[] = []

  for (const node of model.nodes) {
    if (node.jenis !== 'junction') continue
    const tekanan = hasil.nodes.get(node.id)?.tekananM
    if (tekanan === null || tekanan === undefined || Number.isNaN(tekanan)) continue
    tekananJunction.push(tekanan)
    const dasar = { elemenKind: 'node' as const, elemenId: node.id, nama: node.nama, nilai: tekanan, satuan: 'm' }
    if (tekanan < 0) {
      temuan.push({
        ...dasar,
        kunci: `tekananNegatif:${node.id}`,
        jenis: 'tekananNegatif',
        keparahan: 'kritis',
        ambang: 0,
        penjelasan: `Tekanan junction ${node.id} negatif (${fmt(tekanan)} m): air tidak sampai, demand tidak terpenuhi. Periksa elevasi, head sumber, dan pipa pengumpan yang sempit.`,
      })
    } else if (tekanan < ambang.tekananMinM) {
      temuan.push({
        ...dasar,
        kunci: `tekananRendah:${node.id}`,
        jenis: 'tekananRendah',
        keparahan: 'peringatan',
        ambang: ambang.tekananMinM,
        penjelasan: `Tekanan junction ${node.id} hanya ${fmt(tekanan)} m, di bawah ambang ${fmt(ambang.tekananMinM, 0)} m. Sambungan rumah di titik ini rawan kecil saat jam puncak.`,
      })
    } else if (tekanan > ambang.tekananMaksM) {
      const kritis = tekanan > ambang.tekananMaksM + 40
      temuan.push({
        ...dasar,
        kunci: `tekananTinggi:${node.id}`,
        jenis: 'tekananTinggi',
        keparahan: kritis ? 'kritis' : 'peringatan',
        ambang: ambang.tekananMaksM,
        penjelasan: `Tekanan junction ${node.id} ${fmt(tekanan)} m, di atas ambang ${fmt(ambang.tekananMaksM, 0)} m. Tekanan berlebih mempercepat kebocoran dan membebani sambungan; pertimbangkan PRV atau bak pelepas tekan (BPT).`,
      })
    }
  }

  let kecepatanMaks: number | null = null
  for (const link of model.links) {
    if (link.jenis !== 'pipa' || link.status !== 'buka') continue
    const h = hasil.pipes.get(link.id)
    if (!h) continue
    const debit = h.debitLps ?? 0
    const kecepatan = h.kecepatanMps === null ? null : Math.abs(h.kecepatanMps)
    if (kecepatan !== null) kecepatanMaks = Math.max(kecepatanMaks ?? 0, kecepatan)
    const dasar = { elemenKind: 'link' as const, elemenId: link.id, nama: link.nama }

    if (kecepatan !== null && kecepatan > ambang.kecepatanMaksMps) {
      temuan.push({
        ...dasar,
        kunci: `kecepatanTinggi:${link.id}`,
        jenis: 'kecepatanTinggi',
        keparahan: kecepatan > ambang.kecepatanMaksMps * 2 ? 'kritis' : 'peringatan',
        nilai: kecepatan,
        satuan: 'm/detik',
        ambang: ambang.kecepatanMaksMps,
        penjelasan: `Kecepatan pipa ${link.id} ${fmt(kecepatan, 2)} m/detik (diameter ${fmt(link.diameterMm, 0)} mm, debit ${fmt(Math.abs(debit), 2)} L/detik). Pipa ini kemungkinan terlalu kecil untuk debitnya.`,
      })
    } else if (
      kecepatan !== null &&
      kecepatan < ambang.kecepatanMinMps &&
      Math.abs(debit) >= DEBIT_MIN_ALIR_LPS
    ) {
      temuan.push({
        ...dasar,
        kunci: `kecepatanRendah:${link.id}`,
        jenis: 'kecepatanRendah',
        keparahan: 'info',
        nilai: kecepatan,
        satuan: 'm/detik',
        ambang: ambang.kecepatanMinMps,
        penjelasan: `Kecepatan pipa ${link.id} hanya ${fmt(kecepatan, 2)} m/detik. Diameter mungkin berlebihan untuk debit sekarang, kecuali disiapkan untuk pengembangan.`,
      })
    }

    const gradien = gradienHeadlossMPerKm(link, debit)
    if (gradien > ambang.headlossMaksMPerKm) {
      temuan.push({
        ...dasar,
        kunci: `headlossTinggi:${link.id}`,
        jenis: 'headlossTinggi',
        keparahan: gradien > ambang.headlossMaksMPerKm * 2 ? 'kritis' : 'peringatan',
        nilai: gradien,
        satuan: 'm/km',
        ambang: ambang.headlossMaksMPerKm,
        penjelasan: `Pipa ${link.id} kehilangan tekanan ${fmt(gradien)} m/km (panjang ${fmt(panjangLinkM(model, link), 0)} m, diameter ${fmt(link.diameterMm, 0)} mm). Ini penghambat aliran; menaikkan diameternya paling terasa di tekanan hilir.`,
      })
    }
  }

  temuan.sort(
    (a, b) =>
      URUT_KEPARAHAN[a.keparahan] - URUT_KEPARAHAN[b.keparahan] ||
      skorTemuan(b, ambang) - skorTemuan(a, ambang),
  )
  const hitung = (k: Keparahan) => temuan.filter((t) => t.keparahan === k).length
  return {
    temuan,
    ringkasan: {
      kritis: hitung('kritis'),
      peringatan: hitung('peringatan'),
      info: hitung('info'),
      total: temuan.length,
      tekananMinM: tekananJunction.length ? Math.min(...tekananJunction) : null,
      tekananMaksM: tekananJunction.length ? Math.max(...tekananJunction) : null,
      kecepatanMaksMps: kecepatanMaks,
    },
    skor: temuan.reduce((s, t) => s + skorTemuan(t, ambang), 0),
  }
}

// ---------------------------------------------------------------------------
// Pembangkit varian perbaikan
// ---------------------------------------------------------------------------

/** Ukuran diameter pasaran (mm) untuk naik/turun satu tingkat. */
export const DIAMETER_PASARAN_MM = [20, 25, 32, 40, 50, 63, 75, 90, 110, 125, 160, 200, 250, 315]

export function diameterNaikMm(d: number): number | null {
  return DIAMETER_PASARAN_MM.find((x) => x > d + 0.5) ?? null
}

export function diameterTurunMm(d: number): number | null {
  const lebihKecil = DIAMETER_PASARAN_MM.filter((x) => x < d - 0.5)
  return lebihKecil.length ? lebihKecil[lebihKecil.length - 1] : null
}

export type VarianRekomendasi = {
  id: string
  judul: string
  /** Tindakan persisnya, satu baris per perubahan elemen. */
  tindakan: string[]
  /** Salinan model dengan varian diterapkan; model pengguna tidak berubah. */
  model: ModelEditor
}

function salinModel(model: ModelEditor): ModelEditor {
  return {
    nodes: model.nodes.map((n) => ({ ...n, tank: n.tank ? { ...n.tank } : null })),
    links: model.links.map((l) => ({
      ...l,
      vertices: l.vertices.map((v) => [...v] as [number, number]),
      pompa: l.pompa ? { ...l.pompa } : null,
      katup: l.katup ? { ...l.katup } : null,
    })),
  }
}

/** Titik pada fraksi panjang garis [lng,lat]; mengembalikan titik dan sisa vertices sesudahnya. */
function titikPadaGaris(
  coords: [number, number][],
  fraksi: number,
): { titik: [number, number]; sebelum: [number, number][]; sesudah: [number, number][] } {
  // Panjang segmen dalam derajat cukup untuk interpolasi posisi belah.
  const panjangSegmen: number[] = []
  let total = 0
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i][0] - coords[i - 1][0]
    const dy = coords[i][1] - coords[i - 1][1]
    const p = Math.hypot(dx, dy)
    panjangSegmen.push(p)
    total += p
  }
  const target = total * fraksi
  let jalan = 0
  for (let i = 0; i < panjangSegmen.length; i++) {
    if (jalan + panjangSegmen[i] >= target || i === panjangSegmen.length - 1) {
      const sisa = panjangSegmen[i] > 0 ? (target - jalan) / panjangSegmen[i] : 0
      const a = coords[i]
      const b = coords[i + 1]
      return {
        titik: [a[0] + (b[0] - a[0]) * sisa, a[1] + (b[1] - a[1]) * sisa],
        sebelum: coords.slice(1, i + 1),
        sesudah: coords.slice(i + 1, -1),
      }
    }
    jalan += panjangSegmen[i]
  }
  return { titik: coords[coords.length - 1], sebelum: coords.slice(1, -1), sesudah: [] }
}

/**
 * Sisipkan PRV di tengah pipa: pipa dibelah menjadi pipa–katup–pipa dengan
 * dua junction baru berdekatan, supaya panjang dan headloss pipa asal
 * kurang lebih dipertahankan. Setting PRV = ambang tekanan maksimum.
 */
export function sisipPrv(model: ModelEditor, linkId: string, settingM: number): ModelEditor | null {
  const link = model.links.find((l) => l.id === linkId && l.jenis === 'pipa')
  if (!link) return null
  const nodeDari = model.nodes.find((n) => n.id === link.dari)
  const nodeKe = model.nodes.find((n) => n.id === link.ke)
  if (!nodeDari || !nodeKe) return null
  const coords = coordsLink(model, link)
  if (coords.length < 2) return null

  const hasil = salinModel(model)
  const idNodeTerpakai = hasil.nodes.map((n) => n.id)
  const idA = idBaru(idNodeTerpakai, 'J')
  const idB = idBaru([...idNodeTerpakai, idA], 'J')
  const idLinkTerpakai = hasil.links.map((l) => l.id)
  const idPipaA = idBaru(idLinkTerpakai, 'P')
  const idKatup = idBaru([...idLinkTerpakai, idPipaA], 'K')
  const idPipaB = idBaru([...idLinkTerpakai, idPipaA, idKatup], 'P')

  const belahA = titikPadaGaris(coords, 0.49)
  const belahB = titikPadaGaris(coords, 0.51)
  const elevasiTengah = (nodeDari.elevasiM + nodeKe.elevasiM) / 2
  const nodeBaru = (id: string, titik: [number, number]): NodeEditor => ({
    id,
    jenis: 'junction',
    lat: titik[1],
    lng: titik[0],
    elevasiM: elevasiTengah,
    demandLps: 0,
    headM: 0,
    tank: null,
  })
  hasil.nodes.push(nodeBaru(idA, belahA.titik), nodeBaru(idB, belahB.titik))

  const panjangAsal = panjangLinkM(model, link)
  const pipaBaru = (id: string, dari: string, ke: string, vertices: [number, number][], fraksi: number): LinkEditor => ({
    ...link,
    id,
    nama: link.nama ? `${link.nama} (belah PRV)` : undefined,
    dari,
    ke,
    vertices,
    panjangManualM: link.panjangManualM !== null ? panjangAsal * fraksi : null,
  })
  hasil.links = hasil.links.filter((l) => l.id !== link.id)
  hasil.links.push(
    pipaBaru(idPipaA, link.dari, idA, belahA.sebelum, 0.49),
    {
      id: idKatup,
      nama: `PRV usulan pada ${link.id}`,
      jenis: 'katup',
      dari: idA,
      ke: idB,
      vertices: [],
      panjangManualM: null,
      diameterMm: link.diameterMm,
      kekasaranC: link.kekasaranC,
      status: 'buka',
      pompa: null,
      katup: { jenis: 'PRV', setting: settingM },
    },
    pipaBaru(idPipaB, idB, link.ke, belahB.sesudah, 0.49),
  )
  return hasil
}

export const MAKS_VARIAN = 12

/**
 * Bangkitkan varian kandidat dari temuan. Urutan: yang paling mungkin
 * berdampak dulu. Maksimal MAKS_VARIAN, didedupe berdasarkan isi model.
 */
export function buatVarian(
  model: ModelEditor,
  hasil: HasilUntukAnalisis,
  analisis: AnalisisRekomendasi,
  ambang: AmbangRekomendasi = AMBANG_DEFAULT,
): VarianRekomendasi[] {
  const varian: VarianRekomendasi[] = []
  const pipaBuka = model.links.filter((l) => l.jenis === 'pipa' && l.status === 'buka')
  const gradien = new Map(pipaBuka.map((l) => [l.id, gradienHeadlossMPerKm(l, hasil.pipes.get(l.id)?.debitLps ?? 0)]))
  const adaTekananRendah = analisis.temuan.some((t) => t.jenis === 'tekananRendah' || t.jenis === 'tekananNegatif')
  const adaTekananTinggi = analisis.temuan.some((t) => t.jenis === 'tekananTinggi')

  // (a) Naik diameter pipa headloss/kecepatan tertinggi, satu per varian.
  const kandidatNaik = pipaBuka
    .filter(
      (l) =>
        (gradien.get(l.id) ?? 0) > ambang.headlossMaksMPerKm ||
        Math.abs(hasil.pipes.get(l.id)?.kecepatanMps ?? 0) > ambang.kecepatanMaksMps,
    )
    .sort((a, b) => (gradien.get(b.id) ?? 0) - (gradien.get(a.id) ?? 0))
    .slice(0, 5)
  const naikSatu = (links: LinkEditor[]): { model: ModelEditor; tindakan: string[] } | null => {
    const salinan = salinModel(model)
    const tindakan: string[] = []
    for (const l of links) {
      const baru = diameterNaikMm(l.diameterMm)
      if (baru === null) continue
      const target = salinan.links.find((x) => x.id === l.id)
      if (!target) continue
      target.diameterMm = baru
      tindakan.push(`Pipa ${l.id}: diameter ${fmt(l.diameterMm, 0)} mm → ${baru} mm`)
    }
    return tindakan.length ? { model: salinan, tindakan } : null
  }
  for (const l of kandidatNaik) {
    const v = naikSatu([l])
    if (v) {
      varian.push({
        id: `naik-${l.id}`,
        judul: `Naikkan diameter pipa ${l.id}`,
        tindakan: v.tindakan,
        model: v.model,
      })
    }
  }

  // (b) Kombinasi tiga pipa headloss tertinggi.
  if (kandidatNaik.length >= 2) {
    const tiga = kandidatNaik.slice(0, 3)
    const v = naikSatu(tiga)
    if (v && v.tindakan.length >= 2) {
      varian.push({
        id: 'naik-kombinasi',
        judul: `Naikkan diameter ${v.tindakan.length} pipa penghambat sekaligus`,
        tindakan: v.tindakan,
        model: v.model,
      })
    }
  }

  // (c) Naikkan head reservoir bila ada tekanan rendah.
  const reservoirs = model.nodes.filter((n) => n.jenis === 'reservoir')
  if (adaTekananRendah && reservoirs.length > 0) {
    for (const tambah of [5, 10]) {
      const salinan = salinModel(model)
      const tindakan: string[] = []
      for (const r of reservoirs) {
        const target = salinan.nodes.find((n) => n.id === r.id)
        if (!target) continue
        target.headM = r.headM + tambah
        tindakan.push(`Reservoir ${r.id}: head ${fmt(r.headM)} m → ${fmt(r.headM + tambah)} m`)
      }
      varian.push({
        id: `head-plus-${tambah}`,
        judul: `Naikkan head reservoir ${tambah} m`,
        tindakan,
        model: salinan,
      })
    }
  }

  // (d) PRV pada pipa pengumpan klaster tekanan tinggi: pipa beraliran masuk
  // terbesar ke junction bertekanan tinggi.
  if (adaTekananTinggi) {
    const idTinggi = new Set(
      analisis.temuan.filter((t) => t.jenis === 'tekananTinggi').map((t) => t.elemenId),
    )
    let terbaik: { link: LinkEditor; debitMasuk: number } | null = null
    for (const l of pipaBuka) {
      const debit = hasil.pipes.get(l.id)?.debitLps ?? 0
      // Aliran masuk ke junction tinggi: debit positif menuju `ke`, negatif menuju `dari`.
      const masuk =
        idTinggi.has(l.ke) && debit > 0 ? debit : idTinggi.has(l.dari) && debit < 0 ? -debit : 0
      if (masuk > 0 && (!terbaik || masuk > terbaik.debitMasuk)) terbaik = { link: l, debitMasuk: masuk }
    }
    if (terbaik) {
      const modelPrv = sisipPrv(model, terbaik.link.id, ambang.tekananMaksM)
      if (modelPrv) {
        varian.push({
          id: `prv-${terbaik.link.id}`,
          judul: `Sisipkan PRV pada pipa ${terbaik.link.id}`,
          tindakan: [
            `Belah pipa ${terbaik.link.id} di titik tengah dan sisipkan katup PRV setting ${fmt(ambang.tekananMaksM, 0)} m`,
          ],
          model: modelPrv,
        })
      }
    }
  }

  // (e) Turun diameter pipa kecepatan rendah terbesar; penerimaan skor
  // menjaga agar tidak menimbulkan tekanan rendah baru.
  const kandidatTurun = pipaBuka
    .filter((l) => {
      const h = hasil.pipes.get(l.id)
      const v = Math.abs(h?.kecepatanMps ?? 0)
      return v > 0 && v < ambang.kecepatanMinMps && Math.abs(h?.debitLps ?? 0) >= DEBIT_MIN_ALIR_LPS
    })
    .sort((a, b) => b.diameterMm - a.diameterMm)
    .slice(0, 2)
  for (const l of kandidatTurun) {
    const baru = diameterTurunMm(l.diameterMm)
    if (baru === null) continue
    const salinan = salinModel(model)
    const target = salinan.links.find((x) => x.id === l.id)
    if (!target) continue
    target.diameterMm = baru
    varian.push({
      id: `turun-${l.id}`,
      judul: `Turunkan diameter pipa ${l.id}`,
      tindakan: [`Pipa ${l.id}: diameter ${fmt(l.diameterMm, 0)} mm → ${baru} mm (kecepatan terlalu rendah)`],
      model: salinan,
    })
  }

  const terlihat = new Set<string>()
  return varian
    .filter((v) => {
      const sidik = JSON.stringify(v.model)
      if (terlihat.has(sidik)) return false
      terlihat.add(sidik)
      return true
    })
    .slice(0, MAKS_VARIAN)
}

// ---------------------------------------------------------------------------
// Penilaian varian
// ---------------------------------------------------------------------------

export type PenilaianVarian = {
  diterima: boolean
  /** Penurunan skor pelanggaran (positif = membaik). */
  perbaikanSkor: number
  alasanTolak: string | null
  /** Temuan kritis yang baru muncul pada varian (kosong bila tidak ada). */
  kritisBaru: Temuan[]
}

/**
 * Varian diterima hanya bila skor pelanggaran turun dan tidak ada temuan
 * kritis baru (kunci jenis+elemen yang belum kritis pada model awal).
 */
export function nilaiVarian(awal: AnalisisRekomendasi, varian: AnalisisRekomendasi): PenilaianVarian {
  const perbaikanSkor = awal.skor - varian.skor
  const kritisAwal = new Set(awal.temuan.filter((t) => t.keparahan === 'kritis').map((t) => t.kunci))
  const kritisBaru = varian.temuan.filter((t) => t.keparahan === 'kritis' && !kritisAwal.has(t.kunci))
  if (kritisBaru.length > 0) {
    return {
      diterima: false,
      perbaikanSkor,
      alasanTolak: `Menimbulkan temuan kritis baru: ${kritisBaru.map((t) => t.elemenId).join(', ')}`,
      kritisBaru,
    }
  }
  if (perbaikanSkor <= 0.01) {
    return { diterima: false, perbaikanSkor, alasanTolak: 'Skor pelanggaran tidak membaik', kritisBaru: [] }
  }
  return { diterima: true, perbaikanSkor, alasanTolak: null, kritisBaru: [] }
}

export type RekomendasiTeruji = {
  varian: VarianRekomendasi
  analisis: AnalisisRekomendasi
  penilaian: PenilaianVarian
}

// ---------------------------------------------------------------------------
// Pemetaan temuan -> rekomendasi terbukti yang menanganinya
// ---------------------------------------------------------------------------

export type RekomendasiUntukTemuan = {
  rekomendasi: RekomendasiTeruji
  /**
   * Nilai temuan yang sama pada analisis varian (satuan sama dengan
   * temuan asal); null bila temuan itu hilang pada varian.
   */
  nilaiPrediksi: number | null
  /** True bila temuan hilang pada varian, bukan hanya membaik sebagian. */
  terselesaikan: boolean
}

/** Jenis temuan sekeluarga pada elemen yang sama (nilai fisik yang sama). */
function keluargaTemuan(jenis: JenisTemuan): JenisTemuan[] {
  switch (jenis) {
    case 'tekananNegatif':
    case 'tekananRendah':
    case 'tekananTinggi':
      return ['tekananNegatif', 'tekananRendah', 'tekananTinggi']
    case 'kecepatanTinggi':
    case 'kecepatanRendah':
      return ['kecepatanTinggi', 'kecepatanRendah']
    case 'headlossTinggi':
      return ['headlossTinggi']
  }
}

/** Arah perbaikan nilai temuan: +1 nilai harus naik, -1 nilai harus turun. */
function arahPerbaikan(jenis: JenisTemuan): 1 | -1 {
  return jenis === 'tekananNegatif' || jenis === 'tekananRendah' || jenis === 'kecepatanRendah'
    ? 1
    : -1
}

/**
 * Pilih rekomendasi terbukti yang menangani satu temuan, untuk tombol
 * Terapkan langsung di baris temuan. Aturannya:
 *
 * - Varian menangani temuan bila pada analisis varian temuan sekeluarga
 *   pada elemen yang sama hilang (terselesaikan) atau nilainya bergerak
 *   membaik menuju ambang. Temuan sekeluarga dipakai karena kunci temuan
 *   berubah saat keadaannya bergeser (mis. tekanan negatif membaik menjadi
 *   tekanan rendah: kunci lama hilang, tetapi temuannya belum selesai).
 *   Bergeser ke sisi berlawanan (tekanan rendah menjadi tekanan tinggi,
 *   kecepatan tinggi menjadi kecepatan rendah) tidak dihitung menangani.
 * - Temuan link mengutamakan varian langsung pada elemen itu
 *   (naik-<id> untuk headloss/kecepatan tinggi, turun-<id> untuk kecepatan
 *   rendah) bila varian itu terbukti dan menangani temuannya, karena itulah
 *   perbaikan yang diharapkan pengguna dari baris temuan tersebut.
 * - Selain itu penangan terbaik yang dipilih: terselesaikan mengalahkan
 *   sekadar membaik, lalu perbaikan nilai terbesar relatif terhadap jarak
 *   awal temuan ke ambangnya, lalu perbaikanSkor terbesar.
 *
 * Hanya daftar rekomendasi terbukti yang boleh masuk; varian yang ditolak
 * uji skenario tidak pernah dipilih. Null bila tidak ada penangan.
 */
export function rekomendasiUntukTemuan(
  temuan: Temuan,
  daftar: RekomendasiTeruji[],
): RekomendasiUntukTemuan | null {
  const arah = arahPerbaikan(temuan.jenis)
  const keluarga = keluargaTemuan(temuan.jenis)
  const jarakAwal = Math.abs(temuan.nilai - temuan.ambang)

  type Kandidat = RekomendasiUntukTemuan & { langsung: boolean; perbaikanRelatif: number }
  const kandidat: Kandidat[] = []
  for (const rekomendasi of daftar) {
    const penerus = rekomendasi.analisis.temuan.find(
      (t) => t.elemenKind === temuan.elemenKind && t.elemenId === temuan.elemenId && keluarga.includes(t.jenis),
    )
    if (penerus && arahPerbaikan(penerus.jenis) !== arah) continue
    const nilaiPrediksi = penerus ? penerus.nilai : null
    const perbaikan = nilaiPrediksi === null ? jarakAwal : arah * (nilaiPrediksi - temuan.nilai)
    if (nilaiPrediksi !== null && perbaikan <= 1e-9) continue
    kandidat.push({
      rekomendasi,
      nilaiPrediksi,
      terselesaikan: nilaiPrediksi === null,
      langsung:
        rekomendasi.varian.id === `naik-${temuan.elemenId}` ||
        rekomendasi.varian.id === `turun-${temuan.elemenId}`,
      perbaikanRelatif: jarakAwal > 1e-9 ? perbaikan / jarakAwal : perbaikan,
    })
  }
  if (kandidat.length === 0) return null

  kandidat.sort((a, b) => {
    if (temuan.elemenKind === 'link' && a.langsung !== b.langsung) return a.langsung ? -1 : 1
    if (a.terselesaikan !== b.terselesaikan) return a.terselesaikan ? -1 : 1
    if (Math.abs(a.perbaikanRelatif - b.perbaikanRelatif) > 1e-9) {
      return b.perbaikanRelatif - a.perbaikanRelatif
    }
    return b.rekomendasi.penilaian.perbaikanSkor - a.rekomendasi.penilaian.perbaikanSkor
  })
  const { rekomendasi, nilaiPrediksi, terselesaikan } = kandidat[0]
  return { rekomendasi, nilaiPrediksi, terselesaikan }
}

// ---------------------------------------------------------------------------
// Hasil uji per varian dan langkah manual saat rekomendasi gagal
// ---------------------------------------------------------------------------

export type KeadaanUjiVarian = 'diterima' | 'ditolak' | 'gagalTeknis'

export type HasilUjiVarian = {
  varian: VarianRekomendasi
  keadaan: KeadaanUjiVarian
  /** Analisis varian; null bila EPANET gagal menjalankannya. */
  analisis: AnalisisRekomendasi | null
  /** Penilaian terhadap model awal; null bila gagal teknis. */
  penilaian: PenilaianVarian | null
  /** Pesan galat singkat dari EPANET; hanya untuk gagal teknis. */
  galat: string | null
}

export type RingkasanUji = {
  /** Varian yang dibangkitkan. */
  total: number
  /** Varian yang benar-benar selesai diuji (diterima+ditolak+gagal teknis). */
  selesai: number
  diterima: number
  ditolak: number
  gagalTeknis: number
  /** Uji dihentikan pengguna sebelum semua varian selesai. */
  dibatalkan: boolean
  /** Tidak ada varian yang bisa dibangkitkan dari temuan. */
  tanpaVarian: boolean
}

export function ringkasHasilUji(
  hasil: HasilUjiVarian[],
  total: number,
  dibatalkan: boolean,
): RingkasanUji {
  const hitung = (k: KeadaanUjiVarian) => hasil.filter((h) => h.keadaan === k).length
  return {
    total,
    selesai: hasil.length,
    diterima: hitung('diterima'),
    ditolak: hitung('ditolak'),
    gagalTeknis: hitung('gagalTeknis'),
    dibatalkan: dibatalkan && hasil.length < total,
    tanpaVarian: total === 0,
  }
}

/** Skor membaik tetapi ditolak karena temuan kritis baru. */
export function hampirBerhasil(h: HasilUjiVarian): boolean {
  return (
    h.keadaan === 'ditolak' &&
    h.penilaian !== null &&
    h.penilaian.perbaikanSkor > 0.01 &&
    h.penilaian.kritisBaru.length > 0
  )
}

export type LangkahManual = {
  judul: string
  langkah: string[]
  /** Temuan terparah yang menjadi dasar saran; null bila tidak ada temuan. */
  temuan: Temuan | null
}

/**
 * Langkah manual berikutnya dari temuan terparah. Saran faktual berbasis
 * aturan yang sama dengan temuan, bukan janji perbaikan: perubahan manual
 * tetap harus disimulasikan ulang untuk membuktikan hasilnya.
 */
export function langkahManual(analisis: AnalisisRekomendasi): LangkahManual {
  const temuan = analisis.temuan[0] ?? null
  if (!temuan) {
    return { judul: 'Tidak ada langkah manual yang diperlukan', langkah: [], temuan: null }
  }
  const id = temuan.elemenId
  switch (temuan.jenis) {
    case 'tekananNegatif':
    case 'tekananRendah':
      return {
        judul: `Tekanan rendah di ${id}: periksa sumber dan pengumpannya`,
        langkah: [
          `Cek elevasi dan demand junction ${id}; nilai elevasi yang keliru adalah penyebab tekanan rendah yang paling sering.`,
          'Cek head reservoir atau level tangki sumber; naikkan hanya bila memang sesuai kondisi lapangan.',
          'Lihat pipa dengan headloss tertinggi pada daftar temuan, lalu naikkan diameternya manual atau pertimbangkan pipa loop, pompa pendorong, atau sumber/tangki baru — perubahan sebesar itu belum dibangkitkan otomatis.',
          'Simulasikan ulang sesudah perubahan manual untuk membuktikan tekanannya membaik.',
        ],
        temuan,
      }
    case 'tekananTinggi':
      return {
        judul: `Tekanan berlebih di ${id}: turunkan tekanannya bertahap`,
        langkah: [
          `Pertimbangkan PRV pada pipa pengumpan menuju ${id} atau bak pelepas tekan (BPT), lalu simulasikan ulang.`,
          'Cek head reservoir sumber; turunkan hanya bila junction lain tetap di atas ambang tekanan minimum.',
          'Periksa apakah elevasi junction terlalu rendah dibanding data lapangan sebelum mengubah jaringan.',
        ],
        temuan,
      }
    case 'kecepatanTinggi':
    case 'headlossTinggi':
      return {
        judul: `Pipa ${id} menjadi penghambat: naikkan diameternya manual`,
        langkah: [
          `Naikkan diameter pipa ${id} satu atau dua tingkat ukuran pasaran di panel propertinya, lalu simulasikan ulang.`,
          'Cek demand junction hilir dan debit pipa ini; debit yang terlalu besar sering berasal dari demand yang belum sesuai.',
          'Bila satu pipa tidak cukup, naikkan juga pipa penghambat berikutnya pada daftar temuan secara bertahap.',
        ],
        temuan,
      }
    case 'kecepatanRendah':
      return {
        judul: `Kecepatan rendah di pipa ${id}: cek kebutuhan diameternya`,
        langkah: [
          `Pertimbangkan diameter pipa ${id} yang lebih kecil hanya bila tidak disiapkan untuk pengembangan atau debit jam puncak.`,
          'Cek demand junction hilir; kecepatan rendah bisa berarti demand model lebih kecil dari rencana layanan.',
          'Simulasikan ulang sesudah perubahan manual dan pastikan tidak muncul tekanan rendah baru.',
        ],
        temuan,
      }
  }
}

// ---------------------------------------------------------------------------
// Umpan balik setelah rekomendasi diterapkan
// ---------------------------------------------------------------------------

export type ElemenBerubahRekomendasi = {
  kind: 'node' | 'link'
  id: string
  /** Elemen baru pada model varian (mis. katup PRV dan node belahnya). */
  baru: boolean
}

/**
 * Elemen yang berubah antara model sebelum dan sesudah varian diterapkan,
 * terurut dari yang paling layak dipilih/disorot: katup baru (PRV), link
 * yang nilainya berubah (diameter), node yang nilainya berubah (head
 * reservoir), lalu elemen baru lain. Elemen yang hilang (pipa asal yang
 * dibelah PRV) tidak ikut karena tidak bisa dipilih pada model baru.
 */
export function elemenBerubahRekomendasi(
  sebelum: ModelEditor,
  sesudah: ModelEditor,
): ElemenBerubahRekomendasi[] {
  const nodeSebelum = new Map(sebelum.nodes.map((n) => [n.id, n]))
  const linkSebelum = new Map(sebelum.links.map((l) => [l.id, l]))
  const katupBaru: ElemenBerubahRekomendasi[] = []
  const linkBerubah: ElemenBerubahRekomendasi[] = []
  const nodeBerubah: ElemenBerubahRekomendasi[] = []
  const elemenBaru: ElemenBerubahRekomendasi[] = []

  for (const l of sesudah.links) {
    const lama = linkSebelum.get(l.id)
    if (!lama) {
      const elemen = { kind: 'link' as const, id: l.id, baru: true }
      if (l.jenis === 'katup') katupBaru.push(elemen)
      else elemenBaru.push(elemen)
    } else if (
      lama.diameterMm !== l.diameterMm ||
      lama.status !== l.status ||
      lama.jenis !== l.jenis ||
      JSON.stringify(lama.katup) !== JSON.stringify(l.katup) ||
      JSON.stringify(lama.pompa) !== JSON.stringify(l.pompa)
    ) {
      linkBerubah.push({ kind: 'link', id: l.id, baru: false })
    }
  }
  for (const n of sesudah.nodes) {
    const lama = nodeSebelum.get(n.id)
    if (!lama) {
      elemenBaru.push({ kind: 'node', id: n.id, baru: true })
    } else if (
      lama.headM !== n.headM ||
      lama.elevasiM !== n.elevasiM ||
      lama.demandLps !== n.demandLps ||
      lama.jenis !== n.jenis
    ) {
      nodeBerubah.push({ kind: 'node', id: n.id, baru: false })
    }
  }
  return [...katupBaru, ...linkBerubah, ...nodeBerubah, ...elemenBaru]
}

export type KeadaanUmpanBalik =
  | 'menungguSimulasi'
  | 'selesai'
  | 'berubahLagi'
  | 'berubahLagiSelesai'
  | 'dibatalkan'

/**
 * Keadaan banner umpan balik diturunkan dari sidik model, bukan disimpan:
 * kembali persis ke model sebelum = penerapan dibatalkan (Urungkan),
 * persis model varian = menunggu/selesai, selain itu model sudah diubah
 * lagi manual sehingga janji varian tidak lagi berlaku persis.
 */
export function keadaanUmpanBalik(keadaan: {
  sidikSekarang: string
  sidikSebelum: string
  sidikSesudah: string
  /** Sidik model saat simulasi ulang terakhir selesai; null bila belum. */
  sidikSaatSimulasi: string | null
}): KeadaanUmpanBalik {
  const { sidikSekarang, sidikSebelum, sidikSesudah, sidikSaatSimulasi } = keadaan
  if (sidikSekarang === sidikSebelum) return 'dibatalkan'
  if (sidikSekarang === sidikSesudah) {
    return sidikSaatSimulasi === sidikSesudah ? 'selesai' : 'menungguSimulasi'
  }
  return sidikSaatSimulasi === sidikSekarang ? 'berubahLagiSelesai' : 'berubahLagi'
}

export type BarisPerbandinganTerapkan = {
  label: string
  satuan: string
  desimal: number
  sebelum: number | null
  /** Nilai yang dijanjikan analisis varian saat uji skenario. */
  janji: number | null
  /** Nilai nyata sesudah simulasi ulang; null sebelum dijalankan. */
  nyata: number | null
}

export type PerbandinganTerapkan = {
  baris: BarisPerbandinganTerapkan[]
  /** Hasil nyata sama dengan janji varian (dalam toleransi pembulatan). */
  sesuaiJanji: boolean
}

/**
 * Perbandingan sebelum -> janji varian -> hasil nyata simulasi ulang.
 * Semua angka dari analisis yang sudah ada; tidak ada yang dikarang.
 */
export function perbandinganTerapkan(
  sebelum: AnalisisRekomendasi,
  janji: AnalisisRekomendasi,
  nyata: AnalisisRekomendasi | null,
): PerbandinganTerapkan {
  const baris: BarisPerbandinganTerapkan[] = [
    {
      label: 'Tekanan terendah',
      satuan: 'm',
      desimal: 1,
      sebelum: sebelum.ringkasan.tekananMinM,
      janji: janji.ringkasan.tekananMinM,
      nyata: nyata?.ringkasan.tekananMinM ?? null,
    },
    {
      label: 'Tekanan tertinggi',
      satuan: 'm',
      desimal: 1,
      sebelum: sebelum.ringkasan.tekananMaksM,
      janji: janji.ringkasan.tekananMaksM,
      nyata: nyata?.ringkasan.tekananMaksM ?? null,
    },
    {
      label: 'Temuan kritis',
      satuan: '',
      desimal: 0,
      sebelum: sebelum.ringkasan.kritis,
      janji: janji.ringkasan.kritis,
      nyata: nyata?.ringkasan.kritis ?? null,
    },
    {
      label: 'Total temuan',
      satuan: '',
      desimal: 0,
      sebelum: sebelum.ringkasan.total,
      janji: janji.ringkasan.total,
      nyata: nyata?.ringkasan.total ?? null,
    },
    {
      label: 'Skor pelanggaran',
      satuan: '',
      desimal: 0,
      sebelum: sebelum.skor,
      janji: janji.skor,
      nyata: nyata?.skor ?? null,
    },
  ]
  const toleransi = [0.05, 0.05, 0, 0, 0.5]
  const sesuaiJanji =
    nyata !== null &&
    baris.every((b, i) => {
      if (b.janji === null || b.nyata === null) return b.janji === b.nyata
      return Math.abs(b.nyata - b.janji) <= toleransi[i]
    })
  return { baris, sesuaiJanji }
}
