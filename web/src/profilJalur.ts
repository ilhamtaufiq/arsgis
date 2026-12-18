import {
  nilaiElevasiNode,
  panjangLinkM,
  type JenisLinkEditor,
  type ModelEditor,
} from './editorModel'
import type { JenisNode } from './simulasi'

/**
 * Profil memanjang jalur jaringan pada halaman simulasi (/simulasi):
 * jalur terpendek topologi antara dua node, lalu deret titiknya menurut
 * jarak kumulatif dengan elevasi, tekanan sisa, dan head hidrolik
 * (elevasi + tekanan) dari hasil simulasi bila tersedia.
 *
 * Modul ini murni (tanpa Leaflet/React/jaringan) supaya pencarian jalur,
 * penyusunan profil, dan ekspor CSV bisa diuji unit. Model editor dan
 * data existing tidak diubah; modul ini hanya membaca.
 *
 * Jalur dicari dengan Dijkstra berbobot panjang link (panjang manual bila
 * diisi, selain itu geodetik dari geometri, sama seperti panjangLinkM).
 * Link diperlakukan dua arah: profil memanjang adalah potongan topologi
 * jaringan, bukan arah aliran hasil simulasi. Pompa dan katup ikut menjadi
 * segmen jalur; diameternya hanya ada pada pipa dan katup.
 */

export type TitikProfil = {
  nodeId: string
  nama?: string
  jenis: JenisNode
  /** Jarak dari node awal mengikuti jalur (meter). */
  jarakKumulatifM: number
  /** Elevasi node (meter); reservoir memakai head-nya. */
  elevasiM: number
  /** Tekanan sisa hasil simulasi (meter); null bila belum ada hasil. */
  tekananM: number | null
  /** Head hidrolik = elevasi + tekanan (meter); null bila tekanan null. */
  headM: number | null
}

export type SegmenProfil = {
  linkId: string
  nama?: string
  jenis: JenisLinkEditor
  /** Node asal dan tujuan menurut arah jalur profil (awal menuju akhir). */
  dari: string
  ke: string
  panjangM: number
  /** Diameter pipa/katup (mm); null untuk pompa. */
  diameterMm: number | null
  jarakAwalM: number
  jarakAkhirM: number
}

export type ProfilJalur =
  | {
      keadaan: 'ok'
      titik: TitikProfil[]
      segmen: SegmenProfil[]
      panjangTotalM: number
      /** Titik dengan elevasi tertinggi; yang pertama bila seri. */
      titikTertinggi: TitikProfil
      /**
       * Junction dengan tekanan sisa terendah; null bila belum ada tekanan.
       * Reservoir tidak ikut: tekanannya nol menurut definisi, dan ringkasan
       * hasil existing juga hanya menilai junction.
       */
      tekananTerendah: TitikProfil | null
    }
  | { keadaan: 'nodeSama' }
  | { keadaan: 'nodeTidakAda'; id: string }
  | { keadaan: 'tidakAdaJalur' }

type Sisi = { ke: string; linkId: string; panjangM: number }

/**
 * Susun profil memanjang dari node awal ke node akhir.
 *
 * `tekananPerNode` adalah tekanan sisa hasil simulasi per id node; kirim
 * null bila simulasi belum dijalankan atau hasilnya basi, supaya profil
 * hanya menampilkan elevasi dan tidak mengarang garis head. Node yang
 * tidak ada di peta tekanan mendapat tekanan null.
 */
export function buatProfilJalur(
  model: ModelEditor,
  awalId: string,
  akhirId: string,
  tekananPerNode: ReadonlyMap<string, number | null> | null,
): ProfilJalur {
  const nodePerId = new Map(model.nodes.map((n) => [n.id, n]))
  if (!nodePerId.has(awalId)) return { keadaan: 'nodeTidakAda', id: awalId }
  if (!nodePerId.has(akhirId)) return { keadaan: 'nodeTidakAda', id: akhirId }
  if (awalId === akhirId) return { keadaan: 'nodeSama' }

  // Graf tak berarah berbobot panjang link. Urutan sisi diurutkan menurut
  // id link supaya jalur yang sama panjang selalu dipilih dengan cara yang
  // sama, tidak bergantung pada urutan link di model.
  const tetangga = new Map<string, Sisi[]>()
  const tambahSisi = (dari: string, sisi: Sisi) => {
    tetangga.set(dari, [...(tetangga.get(dari) ?? []), sisi])
  }
  for (const link of model.links) {
    if (!nodePerId.has(link.dari) || !nodePerId.has(link.ke) || link.dari === link.ke) continue
    const panjangM = panjangLinkM(model, link)
    tambahSisi(link.dari, { ke: link.ke, linkId: link.id, panjangM })
    tambahSisi(link.ke, { ke: link.dari, linkId: link.id, panjangM })
  }
  for (const sisi of tetangga.values()) sisi.sort((a, b) => a.linkId.localeCompare(b.linkId))

  // Dijkstra dengan antrean sederhana; jaringan editor berukuran kecil
  // sampai menengah, jadi pemindaian linear node belum selesai cukup.
  const jarak = new Map<string, number>([[awalId, 0]])
  const sebelum = new Map<string, { dari: string; linkId: string; panjangM: number }>()
  const selesai = new Set<string>()
  for (;;) {
    let kini: string | null = null
    let jarakKini = Infinity
    for (const [id, d] of jarak) {
      if (!selesai.has(id) && d < jarakKini) {
        kini = id
        jarakKini = d
      }
    }
    if (kini === null) break
    if (kini === akhirId) break
    selesai.add(kini)
    for (const sisi of tetangga.get(kini) ?? []) {
      if (selesai.has(sisi.ke)) continue
      const calon = jarakKini + sisi.panjangM
      if (calon < (jarak.get(sisi.ke) ?? Infinity)) {
        jarak.set(sisi.ke, calon)
        sebelum.set(sisi.ke, { dari: kini, linkId: sisi.linkId, panjangM: sisi.panjangM })
      }
    }
  }
  if (!jarak.has(akhirId)) return { keadaan: 'tidakAdaJalur' }

  // Telusuri balik dari node akhir ke node awal.
  const urutanNode: string[] = [akhirId]
  const urutanLink: { linkId: string; panjangM: number }[] = []
  let penelusuran = akhirId
  while (penelusuran !== awalId) {
    const langkah = sebelum.get(penelusuran)
    if (!langkah) return { keadaan: 'tidakAdaJalur' }
    urutanLink.unshift({ linkId: langkah.linkId, panjangM: langkah.panjangM })
    urutanNode.unshift(langkah.dari)
    penelusuran = langkah.dari
  }

  const linkPerId = new Map(model.links.map((l) => [l.id, l]))
  const titik: TitikProfil[] = []
  const segmen: SegmenProfil[] = []
  let kumulatif = 0
  urutanNode.forEach((nodeId, i) => {
    const node = nodePerId.get(nodeId) as NonNullable<ReturnType<typeof nodePerId.get>>
    const elevasiM = nilaiElevasiNode(node)
    const tekananMentah = tekananPerNode?.get(nodeId)
    const tekananM =
      tekananMentah === null || tekananMentah === undefined || !Number.isFinite(tekananMentah)
        ? null
        : tekananMentah
    titik.push({
      nodeId,
      nama: node.nama,
      jenis: node.jenis,
      jarakKumulatifM: kumulatif,
      elevasiM,
      tekananM,
      headM: tekananM === null ? null : elevasiM + tekananM,
    })
    const langkah = urutanLink[i]
    if (langkah) {
      const link = linkPerId.get(langkah.linkId) as NonNullable<ReturnType<typeof linkPerId.get>>
      segmen.push({
        linkId: link.id,
        nama: link.nama,
        jenis: link.jenis,
        dari: nodeId,
        ke: urutanNode[i + 1],
        panjangM: langkah.panjangM,
        diameterMm: link.jenis === 'pompa' ? null : link.diameterMm,
        jarakAwalM: kumulatif,
        jarakAkhirM: kumulatif + langkah.panjangM,
      })
      kumulatif += langkah.panjangM
    }
  })

  const titikTertinggi = titik.reduce((best, t) => (t.elevasiM > best.elevasiM ? t : best), titik[0])
  const bertekanan = titik.filter((t) => t.jenis === 'junction' && t.tekananM !== null)
  const tekananTerendah = bertekanan.length
    ? bertekanan.reduce((best, t) => ((t.tekananM as number) < (best.tekananM as number) ? t : best), bertekanan[0])
    : null

  return {
    keadaan: 'ok',
    titik,
    segmen,
    panjangTotalM: kumulatif,
    titikTertinggi,
    tekananTerendah,
  }
}

/**
 * CSV profil memanjang: satu baris per node, dengan segmen berikutnya
 * (link, diameter, panjang) pada baris node awalnya. Pemisah titik koma
 * dan desimal koma, sama seperti hasilCsv di simulasi.ts, supaya langsung
 * terbaca spreadsheet berbahasa Indonesia. Tekanan/head kosong bila
 * simulasi belum dijalankan atau hasilnya basi.
 */
export function profilCsv(profil: Extract<ProfilJalur, { keadaan: 'ok' }>): string {
  const fmt = (n: number | null) => (n === null ? '' : n.toFixed(3).replace('.', ','))
  const baris = [
    'Node;Jenis;Jarak kumulatif (m);Elevasi (m);Tekanan sisa (m);Head hidrolik (m);Segmen berikutnya;Jenis segmen;Diameter segmen (mm);Panjang segmen (m)',
  ]
  profil.titik.forEach((t, i) => {
    const s = profil.segmen[i]
    baris.push(
      [
        t.nodeId,
        t.jenis,
        fmt(t.jarakKumulatifM),
        fmt(t.elevasiM),
        fmt(t.tekananM),
        fmt(t.headM),
        s ? s.linkId : '',
        s ? s.jenis : '',
        fmt(s ? s.diameterMm : null),
        fmt(s ? s.panjangM : null),
      ].join(';'),
    )
  })
  return baris.join('\n') + '\n'
}
