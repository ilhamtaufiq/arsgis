import { coordsLink, panjangLinkM, type ModelEditor } from './editorModel'
import {
  BELUM_TERMASUK_UMUM,
  DIAMETER_HARGA_MM,
  estimasiBiayaVarian,
  formatRupiah,
  type HargaSatuan,
} from './estimasiBiaya'
import {
  gradienHeadlossMPerKm,
  langkahManual,
  rekomendasiUntukTemuan,
  type AmbangRekomendasi,
  type AnalisisRekomendasi,
  type HasilUjiVarian,
  type PerbandinganTerapkan,
  type RekomendasiTeruji,
  type RingkasanUji,
} from './rekomendasi'
import { LEGENDA_KECEPATAN, type HasilNode, type HasilPipa } from './simulasi'
import {
  daftarProfilUtama,
  MAKS_PROFIL_UTAMA,
  type ProfilUtama,
} from './profilJalur'

/**
 * Penyusun data laporan PDF halaman simulasi (/simulasi).
 *
 * Prinsipnya laporan mencerminkan seluruh panel kanan saat tombol Laporan
 * PDF diklik: tiap bagian panel menjadi satu bagian laporan mengikuti
 * urutan panel, dan bagian yang datanya belum ada tetap ditulis dengan
 * status eksplisit ("Belum dijalankan" dan sejenisnya) supaya tidak
 * terkesan terlewat. Modul ini murni (tanpa jsPDF/DOM) supaya struktur
 * laporannya bisa diuji unit; rendering PDF ada di laporanPdfRender.ts
 * yang di-lazy-load saat tombol diklik.
 *
 * Bagian panel anak (profil, skenario, 24 jam, kualitas air, alokasi)
 * menyerahkan datanya sebagai BagianLaporan lewat callback, karena
 * parameter dan hasil rincinya adalah state internal panel tersebut.
 * Bagian yang tidak menyerahkan data diisi status belum ada data oleh
 * penyusun ini, bukan dihilangkan.
 */

export type TabelLaporan = {
  judul?: string
  kolom: string[]
  baris: string[][]
  /** Kolom yang diratakan kanan (angka); kosong = deteksi otomatis renderer. */
  kolomRataKanan?: boolean[]
  /**
   * Indeks kolom keparahan yang digambar sebagai lencana berwarna
   * (nilai "Kritis"/"Peringatan"/"Info"); teksnya tetap tertulis supaya
   * terbaca saat dicetak hitam-putih.
   */
  lencanaKolom?: number
  /** Tabel pendukung yang tampil lebih redup, mis. varian yang ditolak. */
  redup?: boolean
}

/** Satu angka kunci pada sampul dan kotak KPI ringkasan hasil. */
export type KpiLaporan = {
  label: string
  nilai: string
  keterangan?: string
}

/** Rekomendasi teruji sebagai blok terstruktur pada laporan. */
export type BlokRekomendasiLaporan = {
  judul: string
  tindakan: string[]
  perbaikan: string
  estimasi: string
}

/** Data grafik vektor satu profil memanjang pada lampiran laporan. */
export type GrafikProfilLaporan = {
  titik: {
    nodeId: string
    jarakKumulatifM: number
    elevasiM: number
    headM: number | null
  }[]
  panjangTotalM: number
}

/** Satu profil jalur utama pada lampiran, dengan grafik dan tabelnya. */
export type ProfilUtamaLaporan = {
  judul: string
  baris: string[]
  /** Null bila profil ini sama dengan profil terpilih panel (tidak diduplikat). */
  grafik: GrafikProfilLaporan | null
  tabel: TabelLaporan[]
}

export type BagianLaporan = {
  id: string
  judul: string
  /** Status eksplisit bila bagian belum ada datanya, mis. "Belum dijalankan". */
  status?: string
  /** Peringatan mencolok, mis. label hasil basi. */
  peringatan?: string
  baris: string[]
  tabel: TabelLaporan[]
  /** Kotak KPI sesudah baris bagian (ringkasan hasil simulasi). */
  kpi?: KpiLaporan[]
  /** Blok rekomendasi teruji, digambar sesudah tabel ke-blokSesudahTabelKe. */
  blokRekomendasi?: BlokRekomendasiLaporan[]
  blokSesudahTabelKe?: number
  blokJudul?: string
  blokIntro?: string
  /** Baris penutup sesudah tabel/blok, mis. asumsi harga satuan. */
  barisAkhir?: string[]
  barisAkhirJudul?: string
  /** Teks monospace apa adanya (lampiran laporan EPANET). */
  teksMono?: string
  /** True bila skema jaringan digambar pada bagian ini. */
  skema?: boolean
  /** Profil jalur utama lampiran, digambar berurutan sesudah baris bagian. */
  profilUtama?: ProfilUtamaLaporan[]
  /**
   * Urutan node dan link profil yang sedang dipilih di panel, diserahkan
   * panel profil supaya lampiran tidak menduplikat profil yang sama.
   */
  profilTerpilih?: { nodeIds: string[]; linkIds: string[] }
}

export type SkemaLaporan = {
  nodes: { id: string; jenis: string; lat: number; lng: number; tekananM: number | null }[]
  links: { id: string; coords: [number, number][]; kecepatanMps: number | null }[]
  /** Keterangan pewarnaan, termasuk bila hasil basi/belum ada. */
  keterangan: string
}

export type KeadaanHasilLaporan = 'segar' | 'basi' | 'belum'

export type LaporanSimulasi = {
  judulModel: string
  asalLabel: string
  dibuatPadaLabel: string
  /** Tanggal singkat untuk footer halaman isi. */
  dibuatPadaSingkatLabel: string
  /** Sampul laporan: keadaan hasil dan angka kunci. */
  sampul: {
    keadaan: KeadaanHasilLaporan
    keadaanLabel: string
    kpi: KpiLaporan[]
  }
  bagian: BagianLaporan[]
  skema: SkemaLaporan | null
  catatan: string[]
}

export function fmtLaporan(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

/** Bagian panel anak yang wajib ada di laporan, mengikuti urutan panel kanan. */
export const BAGIAN_PANEL_ANAK: { id: string; judul: string }[] = [
  { id: 'profil', judul: 'Profil memanjang' },
  { id: 'skenario', judul: 'Skenario' },
  { id: 'simulasi-24-jam', judul: 'Simulasi 24 jam' },
  { id: 'kualitas-air', judul: 'Kualitas air' },
  { id: 'alokasi-topologi', judul: 'Alokasi demand dan validasi topologi' },
]

export type MasukanLaporan = {
  judul: string
  asalLabel: string
  dibuatPada: Date
  model: ModelEditor
  pilihan: { kind: 'node' | 'link'; id: string } | null
  catatan: string[]
  validasi: { kesalahan: string[]; peringatan: string[] }
  deteksiElevasiOtomatis: boolean
  /** Baris asumsi tambahan yang benar-benar ada di state pemanggil. */
  asumsiTambahan: string[]
  hasil: { nodes: Map<string, HasilNode>; pipes: Map<string, HasilPipa>; laporan: string } | null
  hasilBasi: boolean
  analisis: AnalisisRekomendasi | null
  ambang: AmbangRekomendasi
  rekomendasi: { daftar: RekomendasiTeruji[]; rincian: HasilUjiVarian[]; ringkasan: RingkasanUji } | null
  harga: HargaSatuan
  umpanBalik: {
    judul: string
    tindakan: string[]
    keadaanLabel: string
    perbandingan: PerbandinganTerapkan | null
  } | null
  /** Data bagian panel anak yang terkumpul saat tombol diklik. */
  bagianPanel: BagianLaporan[]
}

const LABEL_NODE: Record<string, string> = { junction: 'Junction', reservoir: 'Reservoir', tank: 'Tangki' }
const LABEL_LINK: Record<string, string> = { pipa: 'Pipa', pompa: 'Pompa', katup: 'Katup' }
const LABEL_KEPARAHAN: Record<string, string> = { kritis: 'Kritis', peringatan: 'Peringatan', info: 'Info' }

/** Batas baris lampiran laporan EPANET supaya PDF tidak membengkak tanpa batas. */
export const MAKS_BARIS_LAMPIRAN_RPT = 1500

function bagianUmpanBalik(m: MasukanLaporan): BagianLaporan {
  if (!m.umpanBalik) {
    return {
      id: 'umpan-balik',
      judul: 'Umpan balik Terapkan terakhir',
      status: 'Tidak ada rekomendasi yang baru diterapkan pada sesi ini.',
      baris: [],
      tabel: [],
    }
  }
  const tabel: TabelLaporan[] = []
  if (m.umpanBalik.perbandingan) {
    tabel.push({
      judul: 'Perbandingan sebelum, janji varian, dan hasil nyata',
      kolom: ['Ukuran', 'Sebelum', 'Janji varian', 'Hasil nyata'],
      baris: m.umpanBalik.perbandingan.baris.map((b) => [
        b.label,
        fmtLaporan(b.sebelum, b.desimal),
        fmtLaporan(b.janji, b.desimal),
        fmtLaporan(b.nyata, b.desimal),
      ]),
    })
  }
  return {
    id: 'umpan-balik',
    judul: 'Umpan balik Terapkan terakhir',
    baris: [
      `Rekomendasi diterapkan: ${m.umpanBalik.judul}`,
      ...m.umpanBalik.tindakan.map((t) => `Tindakan: ${t}`),
      `Keadaan: ${m.umpanBalik.keadaanLabel}`,
    ],
    tabel,
  }
}

function bagianPropertiModel(m: MasukanLaporan): BagianLaporan {
  const { model } = m
  const hitungNode = (jenis: string) => model.nodes.filter((n) => n.jenis === jenis).length
  const hitungLink = (jenis: string) => model.links.filter((l) => l.jenis === jenis).length
  const panjangPipa = model.links
    .filter((l) => l.jenis === 'pipa')
    .reduce((s, l) => s + panjangLinkM(model, l), 0)
  const demandTotal = model.nodes.reduce((s, n) => s + (n.jenis === 'junction' ? n.demandLps : 0), 0)
  const baris: string[] = [
    `Nama model: ${m.judul}`,
    `Asal model: ${m.asalLabel}`,
    `Node: ${model.nodes.length} (junction ${hitungNode('junction')}, reservoir ${hitungNode('reservoir')}, tangki ${hitungNode('tank')})`,
    `Link: ${model.links.length} (pipa ${hitungLink('pipa')}, pompa ${hitungLink('pompa')}, katup ${hitungLink('katup')})`,
    `Total panjang pipa: ${fmtLaporan(panjangPipa, 0)} m`,
    `Demand total junction: ${fmtLaporan(demandTotal, 3)} L/detik`,
    'Satuan LPS (demand/debit L/detik, tekanan meter), headloss Hazen-Williams, steady-state.',
    `Deteksi elevasi otomatis saat node ditaruh/digeser: ${m.deteksiElevasiOtomatis ? 'aktif' : 'mati'}`,
    ...m.asumsiTambahan,
  ]
  if (m.validasi.kesalahan.length > 0) {
    baris.push(...m.validasi.kesalahan.map((k) => `Kesalahan validasi model: ${k}`))
  }
  if (m.validasi.peringatan.length > 0) {
    baris.push(...m.validasi.peringatan.map((p) => `Peringatan model: ${p}`))
  }

  const hasilSegar = m.hasil && !m.hasilBasi ? m.hasil : null
  if (!m.pilihan) {
    baris.push('Elemen terpilih: tidak ada elemen terpilih di panel properti.')
  } else if (m.pilihan.kind === 'node') {
    const n = model.nodes.find((x) => x.id === m.pilihan!.id)
    if (!n) {
      baris.push(`Elemen terpilih: node ${m.pilihan.id} tidak ditemukan pada model saat ini.`)
    } else {
      baris.push(
        `Elemen terpilih: ${LABEL_NODE[n.jenis]} ${n.id}${n.nama ? ` (${n.nama})` : ''}`,
        `Koordinat: ${fmtLaporan(n.lat, 6)}, ${fmtLaporan(n.lng, 6)}`,
        n.jenis === 'reservoir'
          ? `Head reservoir: ${fmtLaporan(n.headM)} m`
          : `Elevasi: ${fmtLaporan(n.elevasiM)} m`,
      )
      if (n.jenis === 'junction') baris.push(`Demand: ${fmtLaporan(n.demandLps, 3)} L/detik`)
      if (n.tank) {
        baris.push(
          `Tangki: level awal ${fmtLaporan(n.tank.levelAwalM)} m, minimum ${fmtLaporan(n.tank.levelMinM)} m, maksimum ${fmtLaporan(n.tank.levelMaksM)} m, diameter ${fmtLaporan(n.tank.diameterM)} m`,
        )
      }
      const tekanan = hasilSegar?.nodes.get(n.id)?.tekananM
      baris.push(
        tekanan === null || tekanan === undefined
          ? 'Tekanan hasil simulasi elemen terpilih: belum ada hasil segar.'
          : `Tekanan hasil simulasi elemen terpilih: ${fmtLaporan(tekanan, 1)} m`,
      )
    }
  } else {
    const l = model.links.find((x) => x.id === m.pilihan!.id)
    if (!l) {
      baris.push(`Elemen terpilih: link ${m.pilihan.id} tidak ditemukan pada model saat ini.`)
    } else {
      baris.push(
        `Elemen terpilih: ${LABEL_LINK[l.jenis]} ${l.id}${l.nama ? ` (${l.nama})` : ''}, ${l.dari} ke ${l.ke}, status ${l.status}`,
        `Panjang: ${fmtLaporan(panjangLinkM(model, l), 0)} m${l.panjangManualM !== null ? ' (manual)' : ' (geodetik dari geometri)'}`,
        `Titik belok: ${l.vertices.length}`,
      )
      if (l.jenis === 'pipa') {
        baris.push(`Diameter: ${fmtLaporan(l.diameterMm, 0)} mm, kekasaran Hazen-Williams C ${fmtLaporan(l.kekasaranC, 0)}`)
      }
      if (l.pompa) {
        baris.push(`Pompa: debit desain ${fmtLaporan(l.pompa.debitLps)} L/detik, head ${fmtLaporan(l.pompa.headM)} m`)
      }
      if (l.katup) {
        baris.push(`Katup: ${l.katup.jenis}, setting ${fmtLaporan(l.katup.setting)}`)
      }
      const h = hasilSegar?.pipes.get(l.id)
      baris.push(
        h
          ? `Hasil simulasi elemen terpilih: debit ${fmtLaporan(h.debitLps, 3)} L/detik, kecepatan ${fmtLaporan(h.kecepatanMps)} m/detik`
          : 'Hasil simulasi elemen terpilih: belum ada hasil segar.',
      )
    }
  }

  return { id: 'properti-model', judul: 'Properti dan model', baris, tabel: [] }
}

function bagianCatatan(m: MasukanLaporan): BagianLaporan {
  if (m.catatan.length === 0) {
    return {
      id: 'catatan-pemuatan',
      judul: 'Catatan pemuatan model',
      status: 'Tidak ada catatan pemuatan model.',
      baris: [],
      tabel: [],
    }
  }
  return { id: 'catatan-pemuatan', judul: 'Catatan pemuatan model', baris: [...m.catatan], tabel: [] }
}

/** Angka ringkasan hasil untuk kotak KPI hasil dan sampul laporan. */
function ringkasanHasil(m: MasukanLaporan): {
  terendah: { id: string; v: number } | null
  tertinggi: { id: string; v: number } | null
  tercepat: { id: string; v: number } | null
} {
  if (!m.hasil) return { terendah: null, tertinggi: null, tercepat: null }
  const hasil = m.hasil
  const tekanan = m.model.nodes
    .filter((n) => n.jenis === 'junction')
    .map((n) => ({ id: n.id, v: hasil.nodes.get(n.id)?.tekananM ?? null }))
    .filter((x): x is { id: string; v: number } => x.v !== null)
  const kecepatan = m.model.links
    .map((l) => ({ id: l.id, v: hasil.pipes.get(l.id)?.kecepatanMps ?? null }))
    .filter((x): x is { id: string; v: number } => x.v !== null)
  return {
    terendah: tekanan.reduce<{ id: string; v: number } | null>(
      (best, cur) => (best === null || cur.v < best.v ? cur : best),
      null,
    ),
    tertinggi: tekanan.reduce<{ id: string; v: number } | null>(
      (best, cur) => (best === null || cur.v > best.v ? cur : best),
      null,
    ),
    tercepat: kecepatan.reduce<{ id: string; v: number } | null>(
      (best, cur) => (best === null || Math.abs(cur.v) > Math.abs(best.v) ? cur : best),
      null,
    ),
  }
}

function bagianHasil(m: MasukanLaporan): BagianLaporan {
  const { model, hasil } = m
  const baris: string[] = []
  let status: string | undefined
  let peringatan: string | undefined
  if (!hasil) {
    status = 'Belum dijalankan: simulasi steady-state belum dijalankan untuk model ini.'
  } else if (m.hasilBasi) {
    peringatan =
      'HASIL BASI — model berubah setelah simulasi terakhir. Angka hasil di bawah adalah hasil simulasi sebelumnya dan ditandai basi; jalankan ulang simulasi untuk hasil terbaru.'
  }

  const ringkas = ringkasanHasil(m)
  const kpi: KpiLaporan[] = []
  if (hasil) {
    const { terendah, tertinggi, tercepat } = ringkas
    const tandaBasi = m.hasilBasi ? ' (basi)' : ''
    baris.push(
      `Tekanan terendah${tandaBasi}: ${terendah ? `${fmtLaporan(terendah.v, 1)} m (${terendah.id})` : '–'}`,
      `Tekanan tertinggi${tandaBasi}: ${tertinggi ? `${fmtLaporan(tertinggi.v, 1)} m (${tertinggi.id})` : '–'}`,
      `Kecepatan tertinggi${tandaBasi}: ${tercepat ? `${fmtLaporan(tercepat.v)} m/detik (${tercepat.id})` : '–'}`,
    )
    if (m.analisis) {
      const r = m.analisis.ringkasan
      baris.push(
        `Temuan: ${r.total} (kritis ${r.kritis}, peringatan ${r.peringatan}, info ${r.info}), skor pelanggaran ${fmtLaporan(m.analisis.skor, 0)}`,
      )
    }
    const keteranganBasi = m.hasilBasi ? 'Hasil basi' : undefined
    kpi.push(
      {
        label: 'Tekanan terendah',
        nilai: terendah ? `${fmtLaporan(terendah.v, 1)} m` : '–',
        keterangan: terendah ? `${terendah.id}${keteranganBasi ? ` · ${keteranganBasi}` : ''}` : keteranganBasi,
      },
      {
        label: 'Tekanan tertinggi',
        nilai: tertinggi ? `${fmtLaporan(tertinggi.v, 1)} m` : '–',
        keterangan: tertinggi ? `${tertinggi.id}${keteranganBasi ? ` · ${keteranganBasi}` : ''}` : keteranganBasi,
      },
      {
        label: 'Kecepatan tertinggi',
        nilai: tercepat ? `${fmtLaporan(tercepat.v)} m/detik` : '–',
        keterangan: tercepat ? `${tercepat.id}${keteranganBasi ? ` · ${keteranganBasi}` : ''}` : keteranganBasi,
      },
      m.analisis
        ? {
            label: 'Temuan',
            nilai: `${m.analisis.ringkasan.total}`,
            keterangan: `kritis ${m.analisis.ringkasan.kritis} · peringatan ${m.analisis.ringkasan.peringatan} · info ${m.analisis.ringkasan.info}`,
          }
        : {
            label: 'Temuan',
            nilai: '–',
            keterangan: m.hasilBasi ? 'Hasil basi' : 'Belum dianalisis',
          },
    )
  }
  baris.push(
    `Legenda kecepatan link: ${LEGENDA_KECEPATAN.map((l) => l.label).join('; ')}`,
    'Legenda tekanan node: < 0 m; 0–10 m; 10–20 m; 20–40 m; > 40 m',
    'Skema jaringan di bawah bukan peta berskala; warna link mengikuti kecepatan dan warna node mengikuti tekanan dengan legenda yang sama seperti panel.',
  )

  const tabelNode: TabelLaporan = {
    judul: `Tabel node${m.hasilBasi && hasil ? ' (hasil basi)' : ''}`,
    kolom: ['ID', 'Jenis', 'Elevasi/head (m)', 'Demand (L/detik)', 'Tekanan (m)'],
    kolomRataKanan: [false, false, true, true, true],
    baris: model.nodes.map((n) => [
      n.nama ? `${n.id} (${n.nama})` : n.id,
      LABEL_NODE[n.jenis],
      fmtLaporan(n.jenis === 'reservoir' ? n.headM : n.elevasiM, 1),
      fmtLaporan(hasil?.nodes.get(n.id)?.demandLps ?? n.demandLps, 3),
      fmtLaporan(hasil?.nodes.get(n.id)?.tekananM, 1),
    ]),
  }
  const tabelLink: TabelLaporan = {
    judul: `Tabel link${m.hasilBasi && hasil ? ' (hasil basi)' : ''}`,
    kolom: ['ID', 'Jenis', 'Dari ke', 'Diameter (mm)', 'Panjang (m)', 'Debit (L/detik)', 'Kecepatan (m/detik)', 'Headloss (m/km)'],
    kolomRataKanan: [false, false, false, true, true, true, true, true],
    baris: model.links.map((l) => {
      const h = hasil?.pipes.get(l.id)
      return [
        l.nama ? `${l.id} (${l.nama})` : l.id,
        LABEL_LINK[l.jenis],
        `${l.dari} ke ${l.ke}`,
        l.jenis === 'pipa' ? fmtLaporan(l.diameterMm, 0) : '–',
        fmtLaporan(panjangLinkM(model, l), 0),
        fmtLaporan(h?.debitLps, 3),
        fmtLaporan(h?.kecepatanMps),
        l.jenis === 'pipa' && h?.debitLps !== null && h?.debitLps !== undefined
          ? fmtLaporan(gradienHeadlossMPerKm(l, h.debitLps), 1)
          : '–',
      ]
    }),
  }

  let teksMono: string | undefined
  if (hasil?.laporan) {
    const barisRpt = hasil.laporan.split('\n')
    teksMono =
      barisRpt.length > MAKS_BARIS_LAMPIRAN_RPT
        ? [
            ...barisRpt.slice(0, MAKS_BARIS_LAMPIRAN_RPT),
            '',
            `(Lampiran dipotong pada ${MAKS_BARIS_LAMPIRAN_RPT} baris pertama dari ${barisRpt.length} baris. Laporan EPANET penuh tersedia lewat tombol Laporan .rpt di panel.)`,
          ].join('\n')
        : hasil.laporan
  }

  return {
    id: 'hasil',
    judul: `Hasil simulasi${m.hasilBasi && hasil ? ' (basi)' : ''}`,
    status,
    peringatan,
    baris,
    tabel: [tabelNode, tabelLink],
    kpi: kpi.length > 0 ? kpi : undefined,
    teksMono,
    skema: true,
  }
}

function barisHarga(harga: HargaSatuan): string[] {
  const nilai = (v: number | null, satuan: string) =>
    v === null ? 'belum diisi' : `${formatRupiah(v)} ${satuan}`
  return [
    'Harga satuan estimasi biaya adalah asumsi contoh atau pengaturan pengguna, bukan harga resmi, bukan HSPK, dan bukan harga pasar terverifikasi.',
    ...DIAMETER_HARGA_MM.map(
      (d) => `Harga pipa ${d} mm terpasang: ${nilai(harga.pipaPerMeter[d] ?? null, 'per meter')}`,
    ),
    `Harga sisip PRV terpasang: ${nilai(harga.prvPerUnit, 'per unit')}`,
    `Harga naik head reservoir: ${nilai(harga.headReservoirPerMeter, 'per meter kenaikan per reservoir')}`,
    `Harga pompa baru terpasang: ${nilai(harga.pompaPerUnit, 'per unit')}`,
    `Belum termasuk pada semua estimasi: ${BELUM_TERMASUK_UMUM.join('; ')}.`,
  ]
}

function bagianRekomendasi(m: MasukanLaporan): BagianLaporan {
  const ambangBaris = [
    `Ambang desain: tekanan minimum ${fmtLaporan(m.ambang.tekananMinM, 0)} m, tekanan maksimum ${fmtLaporan(m.ambang.tekananMaksM, 0)} m, kecepatan maksimum ${fmtLaporan(m.ambang.kecepatanMaksMps)} m/detik, kecepatan minimum ${fmtLaporan(m.ambang.kecepatanMinMps)} m/detik, headloss maksimum ${fmtLaporan(m.ambang.headlossMaksMPerKm, 0)} m/km.`,
    'Tekanan negatif selalu kritis; tekanan di atas ambang maksimum + 40 m kritis; kecepatan dan headloss di atas dua kali ambang kritis.',
  ]
  if (!m.analisis) {
    return {
      id: 'rekomendasi',
      judul: 'Rekomendasi',
      status: m.hasilBasi
        ? 'Belum ada data segar: hasil simulasi basi, jadi temuan dan rekomendasi tidak ditampilkan di panel dan tidak dimuat di laporan ini. Jalankan ulang simulasi.'
        : 'Belum ada data: simulasi belum dijalankan, jadi belum ada temuan maupun rekomendasi.',
      baris: [...ambangBaris, ...barisHarga(m.harga)],
      tabel: [],
    }
  }

  const analisis = m.analisis
  const r = analisis.ringkasan
  const baris: string[] = [
    `Temuan: ${r.total} (kritis ${r.kritis}, peringatan ${r.peringatan}, info ${r.info}), skor pelanggaran ${fmtLaporan(analisis.skor, 0)}.`,
    ...ambangBaris,
  ]
  const tabel: TabelLaporan[] = []

  if (analisis.temuan.length === 0) {
    baris.push(
      'Tidak ada temuan: semua junction dan pipa berada dalam ambang desain pada demand simulasi ini. Ini bukan jaminan kecukupan di jam puncak atau pengembangan mendatang.',
    )
  } else {
    tabel.push({
      judul: `Temuan (${analisis.temuan.length})`,
      kolom: ['Keparahan', 'Elemen', 'Nilai (ambang)', 'Rekomendasi teruji untuk temuan ini', 'Penjelasan'],
      lencanaKolom: 0,
      baris: analisis.temuan.map((t) => {
        let rekomendasiTeks = 'Uji skenario perbaikan belum dijalankan.'
        if (m.rekomendasi) {
          const pilihan = rekomendasiUntukTemuan(t, m.rekomendasi.daftar)
          rekomendasiTeks = pilihan
            ? `${pilihan.rekomendasi.varian.tindakan.join('; ')}. Prediksi: ${
                pilihan.nilaiPrediksi === null
                  ? 'temuan ini hilang'
                  : `${fmtLaporan(t.nilai)} ${t.satuan} menjadi ${fmtLaporan(pilihan.nilaiPrediksi)} ${t.satuan}`
              }.`
            : 'Belum ada rekomendasi terbukti untuk temuan ini.'
        }
        return [
          LABEL_KEPARAHAN[t.keparahan],
          t.nama ? `${t.elemenId} (${t.nama})` : t.elemenId,
          `${fmtLaporan(t.nilai)} ${t.satuan} (ambang ${fmtLaporan(t.ambang)} ${t.satuan})`,
          rekomendasiTeks,
          t.penjelasan,
        ]
      }),
    })
  }

  const blokRekomendasi: BlokRekomendasiLaporan[] = []
  if (!m.rekomendasi) {
    baris.push('Uji skenario perbaikan: belum dijalankan, jadi belum ada rekomendasi teruji.')
  } else {
    const ringkasan = m.rekomendasi.ringkasan
    baris.push(
      ringkasan.tanpaVarian
        ? 'Uji skenario perbaikan: tidak ada varian yang bisa dibuat otomatis dari temuan ini.'
        : `Uji skenario perbaikan: ${ringkasan.selesai} dari ${ringkasan.total} varian selesai diuji, ${ringkasan.diterima} terbukti, ${ringkasan.ditolak} ditolak, ${ringkasan.gagalTeknis} gagal teknis${ringkasan.dibatalkan ? ', sisanya belum diuji karena dibatalkan' : ''}.`,
    )
    if (m.rekomendasi.daftar.length > 0) {
      for (const rek of m.rekomendasi.daftar) {
        const sesudah = rek.analisis.ringkasan
        const estimasi = estimasiBiayaVarian(m.model, rek.varian.model, m.harga)
        blokRekomendasi.push({
          judul: rek.varian.judul,
          tindakan: [...rek.varian.tindakan],
          perbaikan: `Skor membaik ${fmtLaporan(rek.penilaian.perbaikanSkor, 0)} poin. Temuan ${r.total} menjadi ${sesudah.total} (kritis ${r.kritis} menjadi ${sesudah.kritis}). Tekanan terendah ${fmtLaporan(r.tekananMinM, 1)} m menjadi ${fmtLaporan(sesudah.tekananMinM, 1)} m, tekanan tertinggi ${fmtLaporan(r.tekananMaksM, 1)} m menjadi ${fmtLaporan(sesudah.tekananMaksM, 1)} m, kecepatan tertinggi ${fmtLaporan(r.kecepatanMaksMps)} menjadi ${fmtLaporan(sesudah.kecepatanMaksMps)} m/detik.`,
          estimasi:
            estimasi.baris.length > 0
              ? `${formatRupiah(estimasi.total)}${estimasi.lengkap ? '' : ' (belum lengkap)'}${estimasi.belumTermasuk.length > 0 ? `. Belum termasuk: ${estimasi.belumTermasuk.join('; ')}` : ''}`
              : 'Tidak terhitung dari harga satuan saat ini.',
        })
      }
    }
    const rincianGagal = m.rekomendasi.rincian.filter((h) => h.keadaan !== 'diterima')
    if (rincianGagal.length > 0) {
      tabel.push({
        judul: `Varian yang tidak terbukti (${rincianGagal.length})`,
        kolom: ['Varian', 'Keadaan', 'Tindakan', 'Alasan'],
        redup: true,
        baris: rincianGagal.map((h) => [
          h.varian.judul,
          h.keadaan === 'gagalTeknis' ? 'Gagal teknis' : 'Ditolak',
          h.varian.tindakan.join('; '),
          h.keadaan === 'gagalTeknis'
            ? `EPANET gagal menjalankan varian ini.${h.galat ? ` Detail: ${h.galat}` : ''}`
            : `${h.penilaian?.alasanTolak ?? 'Tidak terbukti memperbaiki.'} Skor pelanggaran ${
                h.penilaian && h.penilaian.perbaikanSkor > 0.01
                  ? `membaik ${fmtLaporan(h.penilaian.perbaikanSkor, 0)} poin, tetapi varian tetap ditolak demi keamanan temuan kritis.`
                  : 'tidak membaik.'
              }`,
        ]),
      })
    }
    if (ringkasan.diterima === 0 && analisis.temuan.length > 0) {
      const manual = langkahManual(analisis)
      baris.push(`Langkah manual berikutnya: ${manual.judul}. Saran ini belum teruji.`)
      baris.push(...manual.langkah.map((l, i) => `Langkah manual ${i + 1}: ${l}`))
    }
  }

  return {
    id: 'rekomendasi',
    judul: 'Rekomendasi',
    baris,
    tabel,
    blokRekomendasi: blokRekomendasi.length > 0 ? blokRekomendasi : undefined,
    blokSesudahTabelKe: tabel.length > 0 && tabel[0].lencanaKolom !== undefined ? 0 : -1,
    blokJudul:
      blokRekomendasi.length > 0 ? `Rekomendasi teruji (${blokRekomendasi.length})` : undefined,
    blokIntro:
      blokRekomendasi.length > 0
        ? 'Varian berikut benar-benar dijalankan ulang di EPANET dan terbukti memperbaiki tanpa temuan kritis baru.'
        : undefined,
    barisAkhir: barisHarga(m.harga),
    barisAkhirJudul: 'Asumsi harga satuan estimasi biaya',
  }
}

const LABEL_SEGMEN_LAPORAN: Record<string, string> = { pipa: 'Pipa', pompa: 'Pompa', katup: 'Katup' }

function labelTitikProfil(t: { nodeId: string; nama?: string }): string {
  return t.nama ? `${t.nodeId} (${t.nama})` : t.nodeId
}

/**
 * Lampiran semua profil memanjang jalur utama, dibuat otomatis saat
 * laporan disusun dari model dan hasil saat ini, tanpa pengguna memilih
 * jalur satu-satu di panel. Definisi jalur utama ada di daftarProfilUtama
 * (profilJalur.ts): sumber reservoir (atau tangki bila tidak ada
 * reservoir), ujung junction daun terpasang ke sumber terdekat, fallback
 * terjauh/tekanan terendah untuk jaringan melingkar tanpa daun, urutan
 * terpanjang dulu, batas MAKS_PROFIL_UTAMA dengan keterangan jujur bila
 * ada yang tidak dimuat. Profil terpilih panel tetap dimuat pada bagian
 * Profil memanjang sebelumnya; bila sama persis dengan salah satu profil
 * lampiran, grafik dan tabelnya tidak diduplikat di sini.
 */
function bagianLampiranProfilUtama(
  m: MasukanLaporan,
  profilTerpilih: BagianLaporan['profilTerpilih'],
): BagianLaporan {
  const hasilSegar = m.hasil && !m.hasilBasi ? m.hasil : null
  const tekananPerNode = hasilSegar
    ? new Map([...hasilSegar.nodes.values()].map((n) => [n.id, n.tekananM]))
    : null
  const daftar = daftarProfilUtama(m.model, tekananPerNode, MAKS_PROFIL_UTAMA)

  const baris: string[] = [
    'Lampiran ini dibuat otomatis saat laporan diekspor: semua profil memanjang jalur utama digenerate dari model saat ini, tanpa perlu memilih jalur satu-satu di panel Profil memanjang.',
    'Definisi jalur utama: sumber adalah node reservoir, atau node tangki bila tidak ada reservoir; ujung adalah junction berderajat 1 (daun) selain sumber, dipasangkan ke sumber terdekat menurut panjang jalur topologi. Urutan profil terpanjang dulu.',
  ]
  let status: string | undefined
  let peringatan: string | undefined
  if (!m.hasil) {
    baris.push(
      'Keadaan hasil simulasi: belum dijalankan, jadi semua profil lampiran hanya menampilkan elevasi tanpa head hidrolik dan tekanan sisa.',
    )
  } else if (m.hasilBasi) {
    peringatan =
      'HASIL BASI — model berubah setelah simulasi terakhir. Profil lampiran di bawah hanya menampilkan elevasi; head hidrolik dan tekanan sisa hasil lama tidak dimuat. Jalankan ulang simulasi untuk profil dengan head terbaru.'
  } else {
    baris.push(
      'Keadaan hasil simulasi: segar, jadi grafik dan tabel profil lampiran memuat elevasi, head hidrolik, dan tekanan sisa hasil simulasi terakhir.',
    )
  }

  if (daftar.sumberJenis === null) {
    status =
      'Tidak ada sumber untuk profil otomatis: model tidak punya node reservoir maupun tangki, jadi lampiran profil jalur utama tidak dibuat. Profil yang sedang dipilih di panel tetap dimuat pada bagian Profil memanjang di atas.'
    return {
      id: 'lampiran-profil-utama',
      judul: 'Lampiran: semua profil memanjang jalur utama',
      status,
      peringatan,
      baris,
      tabel: [],
      profilUtama: [],
    }
  }

  baris.push(
    `Sumber profil: ${daftar.sumberJenis === 'reservoir' ? 'reservoir' : 'tangki (model tidak punya reservoir)'} ${daftar.sumberIds.join(', ')}.`,
  )
  if (daftar.tanpaDaun) {
    baris.push(
      `Jaringan ini tidak punya node ujung (junction berderajat 1), jadi profil lampiran dipilih sebagai junction terjauh dari tiap sumber${hasilSegar ? ' dan junction bertekanan sisa terendah' : ''}.`,
    )
  }
  if (daftar.total === 0) {
    status = daftar.tanpaDaun
      ? 'Belum ada profil lampiran: tidak ada junction yang terhubung ke sumber pada model ini.'
      : 'Belum ada profil lampiran: tidak ada junction ujung yang terhubung ke sumber pada model ini.'
  } else {
    baris.push(
      `Lampiran memuat ${daftar.profil.length} dari ${daftar.total} profil jalur utama (batas maksimum ${MAKS_PROFIL_UTAMA} profil, dipilih yang terpanjang).`,
    )
  }
  if (daftar.terpotong.length > 0) {
    baris.push(
      `Batas ${MAKS_PROFIL_UTAMA} profil tercapai: ${daftar.terpotong.length} profil jalur utama tidak dimuat pada lampiran ini, yaitu ${daftar.terpotong
        .map((t) => `Profil ${t.sumberId} -> ${t.ujungId} (${fmtLaporan(t.panjangTotalM, 0)} m)`)
        .join('; ')}. Profil tersebut tetap dapat dilihat satu-satu lewat panel Profil memanjang.`,
    )
  }
  if (daftar.ujungTidakTerhubung.length > 0) {
    baris.push(
      `Junction ujung berikut tidak terhubung ke sumber mana pun, jadi tidak dibuatkan profil: ${daftar.ujungTidakTerhubung.join(', ')}.`,
    )
  }

  const samaDenganTerpilih = (p: ProfilUtama): boolean =>
    profilTerpilih !== undefined &&
    profilTerpilih.nodeIds.length === p.profil.titik.length &&
    profilTerpilih.nodeIds.every((id, i) => id === p.profil.titik[i].nodeId) &&
    profilTerpilih.linkIds.length === p.profil.segmen.length &&
    profilTerpilih.linkIds.every((id, i) => id === p.profil.segmen[i].linkId)

  if (daftar.profil.length > 0) {
    baris.push(
      `Daftar profil lampiran: ${daftar.profil
        .map(
          (p, i) =>
            `${i + 1}. Profil ${p.sumberId} -> ${p.ujungId} (${fmtLaporan(p.profil.panjangTotalM, 0)} m)${
              samaDenganTerpilih(p) ? ' - sama dengan profil terpilih di atas' : ''
            }`,
        )
        .join('; ')}.`,
    )
  }

  const profilUtama: ProfilUtamaLaporan[] = daftar.profil.map((p) => {
    const profil = p.profil
    const judul = `Profil ${labelTitikProfil(profil.titik[0])} -> ${labelTitikProfil(profil.titik[profil.titik.length - 1])}`
    if (samaDenganTerpilih(p)) {
      return {
        judul,
        baris: [
          'Profil ini sama persis dengan profil terpilih pada bagian Profil memanjang di atas, jadi grafik dan tabelnya tidak diduplikat pada lampiran ini.',
        ],
        grafik: null,
        tabel: [],
      }
    }
    const barisProfil: string[] = []
    if (p.alasan === 'terjauh') {
      barisProfil.push('Ujung profil ini adalah junction terjauh dari sumbernya (jaringan tanpa node ujung).')
    } else if (p.alasan === 'tekananTerendah') {
      barisProfil.push(
        'Ujung profil ini adalah junction bertekanan sisa terendah pada hasil simulasi segar (jaringan tanpa node ujung).',
      )
    }
    barisProfil.push(
      `Panjang total jalur: ${fmtLaporan(profil.panjangTotalM, 0)} m (${profil.titik.length} node, ${profil.segmen.length} segmen).`,
      `Titik tertinggi: ${labelTitikProfil(profil.titikTertinggi)} dengan elevasi ${fmtLaporan(profil.titikTertinggi.elevasiM, 1)} m.`,
      profil.tekananTerendah
        ? `Tekanan sisa terendah pada jalur: ${labelTitikProfil(profil.tekananTerendah)} dengan ${fmtLaporan(profil.tekananTerendah.tekananM, 1)} m.`
        : hasilSegar
          ? 'Tekanan sisa terendah pada jalur: belum ada junction pada jalur ini dengan tekanan sisa pada hasil simulasi segar.'
          : 'Tekanan sisa terendah pada jalur: belum ada data tekanan sisa (profil hanya elevasi).',
    )
    if (hasilSegar && profil.titik.some((t) => t.tekananM === null)) {
      barisProfil.push(
        'Sebagian node pada jalur ini tidak punya tekanan pada hasil simulasi, jadi garis head grafik terputus di node tersebut dan head hidroliknya kosong pada tabel titik.',
      )
    }
    return {
      judul,
      baris: barisProfil,
      grafik: {
        titik: profil.titik.map((t) => ({
          nodeId: t.nodeId,
          jarakKumulatifM: t.jarakKumulatifM,
          elevasiM: t.elevasiM,
          headM: t.headM,
        })),
        panjangTotalM: profil.panjangTotalM,
      },
      tabel: [
        {
          judul: `Titik ${judul}`,
          kolom: ['Node', 'Jenis', 'Jarak kumulatif (m)', 'Elevasi (m)', 'Tekanan sisa (m)', 'Head hidrolik (m)'],
          kolomRataKanan: [false, false, true, true, true, true],
          baris: profil.titik.map((t) => [
            labelTitikProfil(t),
            LABEL_NODE[t.jenis],
            fmtLaporan(t.jarakKumulatifM, 0),
            fmtLaporan(t.elevasiM, 1),
            fmtLaporan(t.tekananM, 1),
            fmtLaporan(t.headM, 1),
          ]),
        },
        {
          judul: `Segmen ${judul}`,
          kolom: ['Link', 'Jenis', 'Dari -> ke', 'Panjang (m)', 'Diameter (mm)'],
          kolomRataKanan: [false, false, false, true, true],
          baris: profil.segmen.map((seg) => [
            seg.nama ? `${seg.linkId} (${seg.nama})` : seg.linkId,
            LABEL_SEGMEN_LAPORAN[seg.jenis],
            `${seg.dari} -> ${seg.ke}`,
            fmtLaporan(seg.panjangM, 0),
            fmtLaporan(seg.diameterMm, 0),
          ]),
        },
      ],
    }
  })

  return {
    id: 'lampiran-profil-utama',
    judul: 'Lampiran: semua profil memanjang jalur utama',
    status,
    peringatan,
    baris,
    tabel: [],
    profilUtama,
  }
}


export function bangunLaporanSimulasi(m: MasukanLaporan): LaporanSimulasi {
  const bagianPanelAnak = BAGIAN_PANEL_ANAK.map(({ id, judul }) => {
    const ditemukan = m.bagianPanel.find((b) => b.id === id)
    return (
      ditemukan ?? {
        id,
        judul,
        status: 'Belum ada data pada bagian panel ini saat laporan dibuat.',
        baris: [],
        tabel: [],
      }
    )
  })

  // Lampiran semua profil jalur utama tepat sesudah bagian Profil
  // memanjang (profil terpilih panel), sebelum bagian panel berikutnya.
  const profilTerpilih = bagianPanelAnak.find((b) => b.id === 'profil')?.profilTerpilih
  const indeksProfil = bagianPanelAnak.findIndex((b) => b.id === 'profil')
  const bagianPanelDenganLampiran = [
    ...bagianPanelAnak.slice(0, indeksProfil + 1),
    bagianLampiranProfilUtama(m, profilTerpilih),
    ...bagianPanelAnak.slice(indeksProfil + 1),
  ]

  const hasilSegar = m.hasil && !m.hasilBasi ? m.hasil : null
  const skema: SkemaLaporan | null =
    m.model.nodes.length === 0
      ? null
      : {
          nodes: m.model.nodes.map((n) => ({
            id: n.id,
            jenis: n.jenis,
            lat: n.lat,
            lng: n.lng,
            tekananM: hasilSegar?.nodes.get(n.id)?.tekananM ?? null,
          })),
          links: m.model.links.map((l) => ({
            id: l.id,
            coords: coordsLink(m.model, l),
            kecepatanMps: hasilSegar?.pipes.get(l.id)?.kecepatanMps ?? null,
          })),
          keterangan: !m.hasil
            ? 'Simulasi belum dijalankan: skema tanpa warna hasil.'
            : m.hasilBasi
              ? 'Hasil basi: skema digambar tanpa warna hasil supaya angka lama tidak terkesan terbaru.'
              : 'Warna link mengikuti kecepatan, warna node mengikuti tekanan.',
        }

  const keadaan: KeadaanHasilLaporan = !m.hasil ? 'belum' : m.hasilBasi ? 'basi' : 'segar'
  const ringkasSampul = ringkasanHasil(m)
  const panjangPipaSampul = m.model.links
    .filter((l) => l.jenis === 'pipa')
    .reduce((s, l) => s + panjangLinkM(m.model, l), 0)
  const kpiSampul: KpiLaporan[] = [
    { label: 'Node', nilai: `${m.model.nodes.length}` },
    { label: 'Link', nilai: `${m.model.links.length}` },
  ]
  if (m.hasil && ringkasSampul.terendah) {
    kpiSampul.push({
      label: 'Tekanan terendah',
      nilai: `${fmtLaporan(ringkasSampul.terendah.v, 1)} m`,
      keterangan: `${ringkasSampul.terendah.id}${keadaan === 'basi' ? ' · hasil basi' : ''}`,
    })
  } else {
    kpiSampul.push({ label: 'Total panjang pipa', nilai: `${fmtLaporan(panjangPipaSampul, 0)} m` })
  }
  if (keadaan === 'segar' && m.analisis) {
    kpiSampul.push({
      label: 'Temuan kritis',
      nilai: `${m.analisis.ringkasan.kritis}`,
      keterangan: `dari ${m.analisis.ringkasan.total} temuan`,
    })
  } else if (m.hasil && ringkasSampul.tertinggi) {
    kpiSampul.push({
      label: 'Tekanan tertinggi',
      nilai: `${fmtLaporan(ringkasSampul.tertinggi.v, 1)} m`,
      keterangan: `${ringkasSampul.tertinggi.id}${keadaan === 'basi' ? ' · hasil basi' : ''}`,
    })
  } else {
    kpiSampul.push({
      label: 'Demand total',
      nilai: `${fmtLaporan(
        m.model.nodes.reduce((s, n) => s + (n.jenis === 'junction' ? n.demandLps : 0), 0),
        3,
      )} L/detik`,
    })
  }

  return {
    judulModel: m.judul,
    asalLabel: m.asalLabel,
    dibuatPadaLabel: new Intl.DateTimeFormat('id-ID', {
      dateStyle: 'full',
      timeStyle: 'short',
    }).format(m.dibuatPada),
    dibuatPadaSingkatLabel: new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(m.dibuatPada),
    sampul: {
      keadaan,
      keadaanLabel:
        keadaan === 'segar'
          ? 'Hasil simulasi segar'
          : keadaan === 'basi'
            ? 'HASIL BASI'
            : 'Belum disimulasikan',
      kpi: kpiSampul,
    },
    bagian: [
      bagianUmpanBalik(m),
      bagianPropertiModel(m),
      bagianCatatan(m),
      ...bagianPanelDenganLampiran,
      bagianHasil(m),
      bagianRekomendasi(m),
    ],
    skema,
    catatan: [
      'Laporan ini mencerminkan data panel kanan halaman simulasi saat tombol Laporan PDF diklik, mengikuti urutan bagian panel.',
      `Lampiran profil jalur utama digenerate otomatis dari model saat laporan dibuat (sumber reservoir atau tangki, ujung junction daun, terpanjang dulu, batas ${MAKS_PROFIL_UTAMA} profil dengan keterangan bila ada yang tidak dimuat); jalur adalah jalur topologi terpendek menurut panjang link, bukan arah aliran hasil simulasi.`,
      'Simulasi dasar bersifat steady-state dengan satuan LPS dan headloss Hazen-Williams, sesuai model dan asumsi saat laporan dibuat.',
      'Hasil simulasi bukan jaminan kondisi lapangan, kecukupan jam puncak, atau pengembangan mendatang; elevasi dari DEM dan demand model dapat berbeda dari keadaan sebenarnya.',
      'Rekomendasi hanya yang variannya benar-benar dijalankan ulang di EPANET dan terbukti memperbaiki tanpa temuan kritis baru; estimasi biaya memakai harga satuan asumsi contoh atau pengaturan pengguna, bukan harga resmi/HSPK.',
    ],
  }
}
