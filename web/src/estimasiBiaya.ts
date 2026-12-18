import { panjangLinkM, type ModelEditor } from './editorModel'
import { DIAMETER_PASARAN_MM } from './rekomendasi'

/**
 * Estimasi biaya kasar varian rekomendasi perbaikan.
 *
 * Tanpa AI dan tanpa data harga resmi: harga satuan di bawah ini ASUMSI
 * contoh supaya perbandingan antarvarian bisa dibaca, bukan HSPK, bukan
 * harga pasar terverifikasi, dan bukan dasar penganggaran. Pengguna dapat
 * mengubahnya; nilai tersimpan lokal di browser ini saja dan tidak ikut
 * model, hasil simulasi, maupun data existing.
 *
 * Ruang lingkup harga satuan (label yang sama tampil di panel):
 * - Pipa: per meter terpasang diameter baru, mencakup material pipa,
 *   galian, pemasangan, dan urugan sederhana.
 * - PRV: per unit terpasang, mencakup katup, fitting, dan chamber sederhana.
 * - Head reservoir: per meter kenaikan head per reservoir, diasumsikan
 *   linear (mis. muka air/bak lebih tinggi); biaya nyata menara atau
 *   struktur biasanya tidak linear.
 * - Pompa: per unit terpasang, mencakup unit pompa dan pemasangan dasar.
 * Belum termasuk pada semua komponen: perlintasan jalan/sungai,
 * pembongkaran dan perbaikan perkerasan, sambungan rumah, lahan,
 * perkuatan fondasi/struktur, sumber listrik, operasional dan perawatan,
 * PPN/pajak, serta biaya perencanaan dan pengawasan. Daftar ini tampil di
 * panel supaya total tidak dibaca sebagai biaya lengkap proyek.
 */

export type HargaSatuan = {
  /** Rupiah per meter terpasang, kunci diameter pasaran (mm). null = belum diisi. */
  pipaPerMeter: Record<number, number | null>
  /** Rupiah per unit PRV terpasang. null = belum diisi. */
  prvPerUnit: number | null
  /** Rupiah per meter kenaikan head, per reservoir. null = belum diisi. */
  headReservoirPerMeter: number | null
  /** Rupiah per unit pompa terpasang. null = belum diisi. */
  pompaPerUnit: number | null
}

/** Diameter yang harganya bisa diatur; sama dengan ukuran pasaran rekomendasi. */
export const DIAMETER_HARGA_MM = DIAMETER_PASARAN_MM

/** ASUMSI contoh, bukan harga resmi/HSPK. Lihat catatan modul di atas. */
export const HARGA_SATUAN_ASUMSI: HargaSatuan = {
  pipaPerMeter: {
    20: 55_000,
    25: 65_000,
    32: 85_000,
    40: 105_000,
    50: 135_000,
    63: 175_000,
    75: 220_000,
    90: 285_000,
    110: 380_000,
    125: 470_000,
    160: 720_000,
    200: 1_050_000,
    250: 1_550_000,
    315: 2_350_000,
  },
  prvPerUnit: 15_000_000,
  headReservoirPerMeter: 20_000_000,
  pompaPerUnit: 35_000_000,
}

/** Komponen yang selalu di luar harga satuan di atas; tampil apa adanya di panel. */
export const BELUM_TERMASUK_UMUM = [
  'perlintasan jalan/sungai',
  'pembongkaran dan perbaikan perkerasan',
  'sambungan rumah',
  'lahan dan perkuatan fondasi/struktur',
  'sumber listrik, operasional, dan perawatan',
  'PPN/pajak, perencanaan, dan pengawasan',
]

const KUNCI_SIMPAN = 'arsgis:harga-satuan-rekomendasi:v1'

function hargaValid(v: unknown): number | null | undefined {
  if (v === null) return null
  if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return v
  return undefined
}

/**
 * Baca harga satuan dari JSON tersimpan. Nilai yang rusak/tidak dikenal
 * kembali ke asumsi contoh per komponen, supaya satu nilai buruk tidak
 * menghapus pengaturan lain; null yang disengaja pengguna dipertahankan
 * sebagai "belum diisi", bukan diganti diam-diam.
 */
export function parseHargaSatuan(json: string | null): HargaSatuan {
  const hasil: HargaSatuan = {
    pipaPerMeter: { ...HARGA_SATUAN_ASUMSI.pipaPerMeter },
    prvPerUnit: HARGA_SATUAN_ASUMSI.prvPerUnit,
    headReservoirPerMeter: HARGA_SATUAN_ASUMSI.headReservoirPerMeter,
    pompaPerUnit: HARGA_SATUAN_ASUMSI.pompaPerUnit,
  }
  if (!json) return hasil
  let mentah: unknown
  try {
    mentah = JSON.parse(json)
  } catch {
    return hasil
  }
  if (!mentah || typeof mentah !== 'object') return hasil
  const o = mentah as Record<string, unknown>
  if (o.pipaPerMeter && typeof o.pipaPerMeter === 'object') {
    const pipa = o.pipaPerMeter as Record<string, unknown>
    for (const d of DIAMETER_HARGA_MM) {
      const v = hargaValid(pipa[String(d)])
      if (v !== undefined) hasil.pipaPerMeter[d] = v
    }
  }
  const prv = hargaValid(o.prvPerUnit)
  if (prv !== undefined) hasil.prvPerUnit = prv
  const head = hargaValid(o.headReservoirPerMeter)
  if (head !== undefined) hasil.headReservoirPerMeter = head
  const pompa = hargaValid(o.pompaPerUnit)
  if (pompa !== undefined) hasil.pompaPerUnit = pompa
  return hasil
}

export function muatHargaSatuan(): HargaSatuan {
  try {
    return parseHargaSatuan(localStorage.getItem(KUNCI_SIMPAN))
  } catch {
    return parseHargaSatuan(null)
  }
}

export function simpanHargaSatuan(harga: HargaSatuan): void {
  try {
    localStorage.setItem(KUNCI_SIMPAN, JSON.stringify(harga))
  } catch {
    // Penyimpanan lokal bisa ditolak browser; harga tetap berlaku sesi ini.
  }
}

// ---------------------------------------------------------------------------
// Format rupiah
// ---------------------------------------------------------------------------

/** Rp1.234.567 — pemisah ribuan titik, tanpa desimal. */
export function formatRupiah(n: number): string {
  const bulat = Math.round(Math.abs(n))
  const teks = String(bulat).replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${n < 0 ? '-' : ''}Rp${teks}`
}

function ringkasSatuan(n: number, pembagi: number, satuan: string): string {
  const v = n / pembagi
  const teks = v
    .toFixed(1)
    .replace(/\.0$/, '')
    .replace('.', ',')
  return `Rp${teks} ${satuan}`
}

/**
 * Bentuk ringkas untuk angka besar: Rp125,4 juta / Rp1,3 miliar mulai
 * Rp10 juta; di bawah itu nilai penuh. Nilai penuh tetap ditampilkan
 * pemanggil di title/rincian.
 */
export function formatRupiahRingkas(n: number): string {
  const abs = Math.abs(n)
  if (abs >= 1_000_000_000) return `${n < 0 ? '-' : ''}${ringkasSatuan(abs, 1_000_000_000, 'miliar')}`
  if (abs >= 10_000_000) return `${n < 0 ? '-' : ''}${ringkasSatuan(abs, 1_000_000, 'juta')}`
  return formatRupiah(n)
}

// ---------------------------------------------------------------------------
// Estimasi biaya varian dari selisih model
// ---------------------------------------------------------------------------

export type BarisBiaya = {
  label: string
  /** Hitungan persisnya, mis. "120 m × Rp175.000/m". */
  rincian: string
  /** Subtotal rupiah; null bila harga satuannya belum diisi. */
  subtotal: number | null
}

export type EstimasiBiaya = {
  baris: BarisBiaya[]
  /** Jumlah baris yang harganya diketahui. Bukan biaya lengkap bila lengkap=false. */
  total: number
  /**
   * True hanya bila semua tindakan varian terharga. Komponen umum di luar
   * harga satuan (BELUM_TERMASUK_UMUM) tetap belum termasuk walau true.
   */
  lengkap: boolean
  /** Tindakan/komponen varian yang belum terharga; tidak dianggap nol. */
  belumTermasuk: string[]
  /** Catatan cara hitung yang perlu dibaca bersama total. */
  catatan: string[]
}

function fmtAngka(n: number, desimal = 0): string {
  return n.toFixed(desimal).replace('.', ',')
}

/**
 * Biaya varian diturunkan dari selisih model awal dan model varian, bukan
 * dari teks tindakan, supaya kombinasi beberapa pipa terjumlah dan
 * tindakan yang tidak dikenal harga satuannya muncul sebagai belum
 * termasuk, bukan nol diam-diam.
 */
export function estimasiBiayaVarian(
  modelAwal: ModelEditor,
  modelVarian: ModelEditor,
  harga: HargaSatuan,
): EstimasiBiaya {
  const baris: BarisBiaya[] = []
  const belumTermasuk: string[] = []
  const catatan: string[] = []

  const linkAwal = new Map(modelAwal.links.map((l) => [l.id, l]))
  const linkVarian = new Map(modelVarian.links.map((l) => [l.id, l]))
  const nodeAwal = new Map(modelAwal.nodes.map((n) => [n.id, n]))

  const adaPrvBaru = modelVarian.links.some(
    (l) => !linkAwal.has(l.id) && l.jenis === 'katup' && l.katup?.jenis === 'PRV',
  )

  const tambahBaris = (
    label: string,
    jumlah: number,
    satuanJumlah: string,
    hargaSatuan: number | null | undefined,
    satuanHarga: string,
    namaHarga: string,
  ) => {
    if (hargaSatuan === null || hargaSatuan === undefined) {
      baris.push({
        label,
        rincian: `${fmtAngka(jumlah, jumlah % 1 === 0 ? 0 : 1)} ${satuanJumlah} × harga ${namaHarga} belum diisi`,
        subtotal: null,
      })
      belumTermasuk.push(`${label}: harga ${namaHarga} belum diisi`)
      return
    }
    baris.push({
      label,
      rincian: `${fmtAngka(jumlah, jumlah % 1 === 0 ? 0 : 1)} ${satuanJumlah} × ${formatRupiah(hargaSatuan)}${satuanHarga}`,
      subtotal: jumlah * hargaSatuan,
    })
  }

  // Link yang sama: perubahan diameter pipa terharga per meter diameter
  // baru; perubahan lain dinyatakan belum termasuk.
  for (const l of modelVarian.links) {
    const lama = linkAwal.get(l.id)
    if (!lama) continue
    if (lama.jenis === 'pipa' && l.jenis === 'pipa' && lama.diameterMm !== l.diameterMm) {
      const panjang = panjangLinkM(modelAwal, lama)
      tambahBaris(
        `Pipa ${l.id} diameter ${fmtAngka(lama.diameterMm)} → ${fmtAngka(l.diameterMm)} mm`,
        panjang,
        'm',
        harga.pipaPerMeter[l.diameterMm],
        '/m terpasang',
        `pipa ${fmtAngka(l.diameterMm)} mm per meter`,
      )
    } else if (
      lama.jenis !== l.jenis ||
      lama.status !== l.status ||
      lama.diameterMm !== l.diameterMm ||
      JSON.stringify(lama.katup) !== JSON.stringify(l.katup) ||
      JSON.stringify(lama.pompa) !== JSON.stringify(l.pompa)
    ) {
      belumTermasuk.push(`Perubahan ${l.jenis} ${l.id} belum ada harga satuannya`)
    }
  }

  // Link baru: PRV dan pompa per unit, pipa baru per meter. Pipa belahan
  // PRV bukan pipa baru: panjangnya menggantikan pipa asal yang dibelah,
  // jadi tidak dihitung terpisah dari harga sisip PRV.
  let adaBelahanPrv = false
  for (const l of modelVarian.links) {
    if (linkAwal.has(l.id)) continue
    if (l.jenis === 'katup' && l.katup?.jenis === 'PRV') {
      tambahBaris(`Sisip PRV ${l.id}`, 1, 'unit', harga.prvPerUnit, '/unit terpasang', 'sisip PRV per unit')
    } else if (l.jenis === 'pompa') {
      tambahBaris(`Pompa baru ${l.id}`, 1, 'unit', harga.pompaPerUnit, '/unit terpasang', 'pompa per unit')
    } else if (l.jenis === 'pipa' && adaPrvBaru) {
      adaBelahanPrv = true
    } else if (l.jenis === 'pipa') {
      tambahBaris(
        `Pipa baru ${l.id} diameter ${fmtAngka(l.diameterMm)} mm`,
        panjangLinkM(modelVarian, l),
        'm',
        harga.pipaPerMeter[l.diameterMm],
        '/m terpasang',
        `pipa ${fmtAngka(l.diameterMm)} mm per meter`,
      )
    } else {
      belumTermasuk.push(`Katup baru ${l.id} (${l.katup?.jenis ?? 'tanpa jenis'}) belum ada harga satuannya`)
    }
  }
  if (adaBelahanPrv) {
    catatan.push(
      'Pipa belahan PRV tidak dihitung terpisah karena menggantikan pipa asal; biayanya dianggap termasuk harga sisip PRV.',
    )
  }

  // Link yang hilang selain pipa asal yang dibelah PRV.
  for (const l of modelAwal.links) {
    if (linkVarian.has(l.id)) continue
    if (l.jenis === 'pipa' && adaPrvBaru) continue
    belumTermasuk.push(`Pembongkaran ${l.jenis} ${l.id} belum termasuk`)
  }

  // Node: kenaikan head reservoir per meter per reservoir; perubahan
  // node lain dinyatakan belum termasuk.
  for (const n of modelVarian.nodes) {
    const lama = nodeAwal.get(n.id)
    if (!lama) {
      // Node belah PRV adalah bagian dari sisip PRV, bukan pekerjaan baru.
      if (!adaPrvBaru) belumTermasuk.push(`Node baru ${n.id} belum ada harga satuannya`)
      continue
    }
    if (lama.jenis === 'reservoir' && n.jenis === 'reservoir' && n.headM !== lama.headM) {
      const delta = n.headM - lama.headM
      if (delta > 0) {
        tambahBaris(
          `Naikkan head reservoir ${n.id} ${fmtAngka(lama.headM, 1)} → ${fmtAngka(n.headM, 1)} m`,
          delta,
          'm kenaikan',
          harga.headReservoirPerMeter,
          '/m kenaikan',
          'kenaikan head reservoir per meter',
        )
      } else {
        belumTermasuk.push(
          `Penurunan head reservoir ${n.id} sebesar ${fmtAngka(-delta, 1)} m tidak diberi biaya; penyesuaian struktur/operasionalnya belum termasuk`,
        )
      }
    } else if (
      lama.jenis !== n.jenis ||
      lama.elevasiM !== n.elevasiM ||
      lama.demandLps !== n.demandLps ||
      JSON.stringify(lama.tank) !== JSON.stringify(n.tank)
    ) {
      belumTermasuk.push(`Perubahan node ${n.id} belum ada harga satuannya`)
    }
  }
  for (const n of modelAwal.nodes) {
    if (!modelVarian.nodes.some((x) => x.id === n.id)) {
      belumTermasuk.push(`Pembongkaran node ${n.id} belum termasuk`)
    }
  }

  const total = baris.reduce((s, b) => s + (b.subtotal ?? 0), 0)
  return {
    baris,
    total,
    lengkap: baris.length > 0 && belumTermasuk.length === 0,
    belumTermasuk,
    catatan,
  }
}

/** Kenaikan tekanan terendah varian terhadap awal; null bila salah satu tidak ada. */
export function kenaikanTekananTerendahM(
  tekananMinAwalM: number | null,
  tekananMinVarianM: number | null,
): number | null {
  if (tekananMinAwalM === null || tekananMinVarianM === null) return null
  return tekananMinVarianM - tekananMinAwalM
}

/** Biaya per 1 m kenaikan tekanan terendah; null bila tidak ada kenaikan. */
export function biayaPerKenaikanTekanan(
  estimasi: EstimasiBiaya,
  kenaikanM: number | null,
): number | null {
  if (kenaikanM === null || kenaikanM <= 0.01 || estimasi.baris.length === 0) return null
  return estimasi.total / kenaikanM
}

// ---------------------------------------------------------------------------
// Urutan rekomendasi teruji
// ---------------------------------------------------------------------------

export type UrutanRekomendasi = 'skor' | 'biaya' | 'biayaPerKenaikan'

export const LABEL_URUTAN: Record<UrutanRekomendasi, string> = {
  skor: 'Perbaikan skor terbesar',
  biaya: 'Estimasi biaya termurah',
  biayaPerKenaikan: 'Biaya per 1 m kenaikan tekanan terendah',
}

export type EntriUrutRekomendasi = {
  perbaikanSkor: number
  estimasi: EstimasiBiaya
  kenaikanTekananM: number | null
}

/**
 * Urutkan salinan daftar tanpa mengubah aslinya. Estimasi yang belum
 * lengkap selalu sesudah yang lengkap pada kedua urutan biaya, supaya total
 * sebagian yang tampak murah tidak menang diam-diam; varian tanpa
 * kenaikan tekanan terendah selalu terakhir pada urutan biaya per
 * kenaikan. Seri dipecahkan oleh perbaikan skor.
 */
export function urutkanRekomendasi<T extends EntriUrutRekomendasi>(
  daftar: T[],
  urutan: UrutanRekomendasi,
): T[] {
  const salinan = [...daftar]
  const seriSkor = (a: T, b: T) => b.perbaikanSkor - a.perbaikanSkor
  switch (urutan) {
    case 'skor':
      return salinan.sort((a, b) => seriSkor(a, b) || a.estimasi.total - b.estimasi.total)
    case 'biaya':
      return salinan.sort(
        (a, b) =>
          Number(b.estimasi.lengkap) - Number(a.estimasi.lengkap) ||
          a.estimasi.total - b.estimasi.total ||
          seriSkor(a, b),
      )
    case 'biayaPerKenaikan':
      return salinan.sort((a, b) => {
        const lengkap = Number(b.estimasi.lengkap) - Number(a.estimasi.lengkap)
        if (lengkap !== 0) return lengkap
        const ka = biayaPerKenaikanTekanan(a.estimasi, a.kenaikanTekananM)
        const kb = biayaPerKenaikanTekanan(b.estimasi, b.kenaikanTekananM)
        if (ka === null && kb === null) return seriSkor(a, b)
        if (ka === null) return 1
        if (kb === null) return -1
        return ka - kb || seriSkor(a, b)
      })
  }
}
