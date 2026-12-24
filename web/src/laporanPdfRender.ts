import { jsPDF } from 'jspdf'
import type {
  BagianLaporan,
  BlokRekomendasiLaporan,
  GrafikProfilLaporan,
  KpiLaporan,
  LaporanSimulasi,
  ProfilUtamaLaporan,
  TabelLaporan,
} from './laporanPdf'
import { LEGENDA_KECEPATAN, warnaKecepatan, warnaTekanan } from './simulasi'
import {
  DISCLAIMER_LAPORAN,
  TINGGI_FOOTER_DISCLAIMER_MM,
  gambarFooterDisclaimer,
} from './disclaimerLaporan'

/**
 * Rendering laporan simulasi menjadi PDF A4 profesional dengan jsPDF.
 *
 * Modul ini hanya dimuat lewat dynamic import saat tombol Laporan PDF
 * diklik, supaya jsPDF tidak masuk bundle awal halaman. Data laporan
 * disusun murni oleh laporanPdf.ts; di sini hanya penyajian: halaman
 * sampul, daftar isi bernomor halaman, header/footer halaman isi,
 * hierarki judul, kotak KPI, tabel ber-caption dengan header berulang,
 * lencana keparahan, blok rekomendasi teruji, skema jaringan, grafik
 * profil lampiran, dan lampiran laporan EPANET.
 *
 * Isi laporan tidak diubah renderer ini: semua data panel kanan tetap
 * masuk, status bagian belum ada data tetap eksplisit, dan label hasil
 * basi tetap mencolok. Palet mengikuti identitas aplikasi (krem, ink,
 * oranye bakar). Font helvetica bawaan jsPDF dipakai supaya chunk PDF
 * tidak membengkak oleh font tertanam.
 */

const LEBAR = 210
const TINGGI = 297
const MARGIN = 16
const LEBAR_ISI = LEBAR - MARGIN * 2
const ATAS = 24
const BAWAH = TINGGI - TINGGI_FOOTER_DISCLAIMER_MM - 6

type Rgb = [number, number, number]
const INK: Rgb = [28, 25, 23]
const REDUP: Rgb = [107, 98, 88]
const AKSEN: Rgb = [184, 67, 31]
const AKSEN_GELAP: Rgb = [146, 50, 20]
const GARIS: Rgb = [216, 208, 194]
const KREM: Rgb = [250, 247, 241]
const ZEBRA: Rgb = [248, 245, 238]
const PUTIH: Rgb = [255, 255, 255]
const PERINGATAN_LATAR: Rgb = [255, 251, 235]
const PERINGATAN_TEKS: Rgb = [146, 64, 14]

const LENCANA: Record<string, { latar: Rgb; teks: Rgb; titik: Rgb }> = {
  Kritis: { latar: [254, 226, 226], teks: [153, 27, 27], titik: [185, 28, 28] },
  Peringatan: { latar: [254, 243, 199], teks: [146, 64, 14], titik: [217, 119, 6] },
  Info: { latar: [219, 234, 254], teks: [30, 64, 175], titik: [37, 99, 235] },
}

const LENCANA_KEADAAN: Record<string, { latar: Rgb; teks: Rgb }> = {
  segar: { latar: [220, 252, 231], teks: [22, 101, 52] },
  basi: { latar: [254, 243, 199], teks: [146, 64, 14] },
  belum: { latar: [231, 229, 228], teks: [68, 64, 60] },
}

/** Bagian besar yang selalu mulai di halaman baru. */
const BAGIAN_HALAMAN_BARU = new Set(['lampiran-profil-utama', 'hasil', 'rekomendasi'])

/** Font standar jsPDF (WinAnsi) tidak punya panah dan sejenisnya. */
export function bersihkanTeksPdf(teks: string): string {
  return teks
    .replaceAll('→', '->')
    .replaceAll('…', '...')
    .replaceAll('✓', 'v')
    .replaceAll('×', 'x')
}

/** Caption tabel bernomor; awalan "Tabel " pada judul data tidak diduplikat. */
export function labelCaptionTabel(nomor: number, judul: string): string {
  const bersih = judul.replace(/^Tabel\s+/i, '')
  return `Tabel ${nomor}. ${bersih.charAt(0).toUpperCase()}${bersih.slice(1)}`
}

export function labelCaptionGambar(nomor: number, judul: string): string {
  return `Gambar ${nomor}. ${judul}`
}

/** Kolom angka diratakan kanan; kolom eksplisit pada data mengalahkan deteksi. */
export function kolomRataKananTabel(tabel: TabelLaporan): boolean[] {
  if (tabel.kolomRataKanan) return tabel.kolom.map((_, i) => tabel.kolomRataKanan?.[i] ?? false)
  return tabel.kolom.map((_, i) => {
    const sel = tabel.baris.map((b) => b[i] ?? '').filter((s) => s !== '' && s !== '–')
    if (sel.length === 0) return false
    const angka = sel.filter((s) => /^-?[\d.,]+$/.test(s.trim())).length
    return angka / sel.length >= 0.8
  })
}

export type EntriDaftarIsi = { label: string; halaman: number }

/** Daftar isi dari halaman mulai tiap bagian, untuk diuji murni. */
export function susunDaftarIsi(
  laporan: LaporanSimulasi,
  halamanBagian: readonly number[],
  halamanCatatan: number,
): EntriDaftarIsi[] {
  return [
    ...laporan.bagian.map((b, i) => ({
      label: `${i + 1}. ${b.judul}`,
      halaman: halamanBagian[i] ?? 0,
    })),
    { label: `${laporan.bagian.length + 1}. Catatan batasan`, halaman: halamanCatatan },
  ]
}

function hexKeRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

type OpsiTeks = {
  ukuran?: number
  tebal?: boolean
  warna?: Rgb
  jarakSesudah?: number
  indent?: number
  lebar?: number
}

class Penyusun {
  doc: jsPDF
  y = ATAS
  laporan: LaporanSimulasi
  nomorTabel = 0
  nomorGambar = 0
  halamanBagian: number[] = []
  halamanCatatan = 0

  constructor(laporan: LaporanSimulasi) {
    this.laporan = laporan
    this.doc = new jsPDF({ unit: 'mm', format: 'a4' })
    this.doc.setProperties({
      title: `Laporan Simulasi EPANET - ${bersihkanTeksPdf(laporan.judulModel)}`,
      subject: 'Laporan data panel kanan simulasi EPANET arsgis',
      author: 'arsgis',
      creator: 'arsgis',
      keywords: 'arsgis, EPANET, simulasi, SPAM, profil memanjang, rekomendasi',
    })
  }

  halamanBaru() {
    this.doc.addPage()
    this.y = ATAS
  }

  /** Pindah halaman bila ruang tersisa tidak cukup untuk tinggi yang diminta. */
  pastikanRuang(tinggi: number) {
    if (this.y + tinggi > BAWAH) this.halamanBaru()
  }

  private lebarSpasi(ukuran: number, tebal: boolean): number {
    this.doc.setFont('helvetica', tebal ? 'bold' : 'normal')
    this.doc.setFontSize(ukuran)
    return Math.max(this.doc.getTextWidth('n n') - 2 * this.doc.getTextWidth('n'), ukuran * 0.09)
  }

  private aturFont(ukuran: number, tebal: boolean, warna: Rgb) {
    this.doc.setFont('helvetica', tebal ? 'bold' : 'normal')
    this.doc.setFontSize(ukuran)
    this.doc.setTextColor(...warna)
  }

  /** Bungkus teks; label sebelum titik dua pertama ditebalkan. */
  private bungkusBaris(isi: string, lebar: number, ukuran: number): { teks: string; tebal: boolean }[][] {
    const bersih = bersihkanTeksPdf(isi)
    const pisah = bersih.indexOf(': ')
    const label = pisah > 0 && pisah <= 42 && !bersih.slice(0, pisah).includes('.') ? bersih.slice(0, pisah + 1) : ''
    const sisa = label ? bersih.slice(pisah + 2) : bersih
    const kata: { teks: string; tebal: boolean }[] = [
      ...(label ? label.split(' ').map((t) => ({ teks: t, tebal: true })) : []),
      ...sisa.split(' ').filter(Boolean).map((t) => ({ teks: t, tebal: false })),
    ]
    const baris: { teks: string; tebal: boolean }[][] = []
    let kini: { teks: string; tebal: boolean }[] = []
    let lebarKini = 0
    for (const k of kata) {
      this.doc.setFont('helvetica', k.tebal ? 'bold' : 'normal')
      this.doc.setFontSize(ukuran)
      const lebarKata = this.doc.getTextWidth(k.teks)
      const tambah = kini.length === 0 ? lebarKata : lebarKini + this.lebarSpasi(ukuran, k.tebal) + lebarKata
      if (kini.length > 0 && tambah > lebar) {
        baris.push(kini)
        kini = [k]
        lebarKini = lebarKata
      } else {
        kini.push(k)
        lebarKini = tambah
      }
    }
    if (kini.length > 0) baris.push(kini)
    return baris.length > 0 ? baris : [[{ teks: '', tebal: false }]]
  }

  teks(isi: string, opsi: OpsiTeks = {}) {
    const ukuran = opsi.ukuran ?? 9.5
    const indent = opsi.indent ?? 0
    const lebar = (opsi.lebar ?? LEBAR_ISI) - indent
    const baris = this.bungkusBaris(isi, lebar, ukuran)
    const tinggiBaris = ukuran * 0.46
    // Paragraf pendek tidak dipecah antarhalaman; yang panjang mengalir.
    if (baris.length * tinggiBaris <= BAWAH - ATAS) this.pastikanRuang(baris.length * tinggiBaris)
    for (const b of baris) {
      this.pastikanRuang(tinggiBaris)
      let x = MARGIN + indent
      for (const kata of b) {
        this.aturFont(ukuran, opsi.tebal === true || kata.tebal, opsi.warna ?? INK)
        this.doc.text(kata.teks, x, this.y)
        x += this.doc.getTextWidth(kata.teks) + this.lebarSpasi(ukuran, opsi.tebal === true || kata.tebal)
      }
      this.y += tinggiBaris
    }
    this.y += opsi.jarakSesudah ?? 1.6
  }

  /** Teks satu baris terpotong rapi dengan elipsis bila melebihi lebar. */
  private potongSatuBaris(teks: string, lebar: number): string {
    let hasil = bersihkanTeksPdf(teks)
    if (this.doc.getTextWidth(hasil) <= lebar) return hasil
    while (hasil.length > 4 && this.doc.getTextWidth(`${hasil}...`) > lebar) {
      hasil = hasil.slice(0, -1)
    }
    return `${hasil.trimEnd()}...`
  }

  garisAksen() {
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(MARGIN, this.y, 14, 0.9, 'F')
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.25)
    this.doc.line(MARGIN + 14, this.y + 0.45, MARGIN + LEBAR_ISI, this.y + 0.45)
    this.y += 5
  }

  judulBagian(nomor: number, judul: string) {
    this.pastikanRuang(42)
    this.aturFont(8, true, AKSEN)
    this.doc.text(`BAGIAN ${nomor}`, MARGIN, this.y)
    this.y += 6
    this.teks(judul, { ukuran: 15, tebal: true, jarakSesudah: 2 })
    this.garisAksen()
  }

  subjudul(judul: string) {
    this.pastikanRuang(14)
    this.y += 2
    this.teks(judul, { ukuran: 11, tebal: true, warna: AKSEN_GELAP, jarakSesudah: 2 })
  }

  kotakPeringatan(isi: string) {
    const baris = this.doc.splitTextToSize(bersihkanTeksPdf(isi), LEBAR_ISI - 12) as string[]
    const tinggi = baris.length * 4.4 + 7
    this.pastikanRuang(tinggi + 3)
    this.doc.setFillColor(...PERINGATAN_LATAR)
    this.doc.setDrawColor(...AKSEN)
    this.doc.setLineWidth(0.35)
    this.doc.roundedRect(MARGIN, this.y - 4, LEBAR_ISI, tinggi, 1.6, 1.6, 'FD')
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(MARGIN, this.y - 4, 1.6, tinggi, 'F')
    this.aturFont(9.5, true, PERINGATAN_TEKS)
    let yy = this.y + 1.2
    for (const b of baris) {
      this.doc.text(b, MARGIN + 6, yy)
      yy += 4.4
    }
    this.y += tinggi + 1
  }

  kotakStatus(isi: string) {
    const baris = this.doc.splitTextToSize(bersihkanTeksPdf(isi), LEBAR_ISI - 12) as string[]
    const tinggi = baris.length * 4.4 + 7
    this.pastikanRuang(tinggi + 3)
    this.doc.setFillColor(...KREM)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.roundedRect(MARGIN, this.y - 4, LEBAR_ISI, tinggi, 1.6, 1.6, 'FD')
    this.doc.setFillColor(...REDUP)
    this.doc.rect(MARGIN, this.y - 4, 1.6, tinggi, 'F')
    this.aturFont(9.5, true, REDUP)
    let yy = this.y + 1.2
    for (const b of baris) {
      this.doc.text(b, MARGIN + 6, yy)
      yy += 4.4
    }
    this.y += tinggi + 1
  }

  /** Kotak angka kunci berjajar; label kecil, nilai besar, keterangan redup. */
  kotakKpi(kpi: KpiLaporan[], xAwal = MARGIN, lebarTotal = LEBAR_ISI) {
    if (kpi.length === 0) return
    const kolom = Math.min(kpi.length, 4)
    const celah = 3
    const lebarKotak = (lebarTotal - celah * (kolom - 1)) / kolom
    const tinggiKotak = 21
    for (let awal = 0; awal < kpi.length; awal += kolom) {
      this.pastikanRuang(tinggiKotak + 3)
      const y0 = this.y
      kpi.slice(awal, awal + kolom).forEach((item, i) => {
        const x = xAwal + i * (lebarKotak + celah)
        this.doc.setFillColor(...KREM)
        this.doc.setDrawColor(...GARIS)
        this.doc.setLineWidth(0.3)
        this.doc.roundedRect(x, y0, lebarKotak, tinggiKotak, 1.6, 1.6, 'FD')
        this.doc.setFillColor(...AKSEN)
        this.doc.rect(x, y0, lebarKotak, 1.1, 'F')
        this.aturFont(7, true, REDUP)
        this.doc.text(this.potongSatuBaris(item.label.toUpperCase(), lebarKotak - 6), x + 3, y0 + 6)
        this.aturFont(13, true, INK)
        this.doc.text(this.potongSatuBaris(item.nilai, lebarKotak - 6), x + 3, y0 + 13.5)
        if (item.keterangan) {
          this.aturFont(7.5, false, REDUP)
          const ket = this.doc.splitTextToSize(bersihkanTeksPdf(item.keterangan), lebarKotak - 6) as string[]
          this.doc.text(ket.slice(0, 2), x + 3, y0 + 17.5)
        }
      })
      this.y = y0 + tinggiKotak + 3
    }
    this.y += 1
  }

  private lebarKolomTabel(tabel: TabelLaporan): number[] {
    const rataKanan = kolomRataKananTabel(tabel)
    const bobot = tabel.kolom.map((judul, i) => {
      if (tabel.lencanaKolom === i) return 0
      const isiTerpanjang = Math.max(
        judul.length,
        ...tabel.baris.map((b) => Math.min((b[i] ?? '').length, 42)),
      )
      const dasar = Math.max(isiTerpanjang, 7)
      return rataKanan[i] ? Math.min(dasar, 17) : Math.min(dasar, 34)
    })
    const lebarLencana = tabel.lencanaKolom !== undefined ? 26 : 0
    // Lebar minimum per kolom supaya judul kolom pendek seperti "Elemen"
    // dan "Keadaan" tidak terpotong menjadi beberapa baris.
    const minimum = tabel.kolom.map((judul, i) => {
      if (tabel.lencanaKolom === i) return lebarLencana
      const kataTerpanjang = Math.max(...judul.split(' ').map((k) => k.length))
      return Math.min(Math.max(14, kataTerpanjang * 2.1 + 4), 30)
    })
    const totalMinimum = minimum.reduce((a, b) => a + b, 0)
    if (totalMinimum >= LEBAR_ISI) {
      return minimum.map((m) => (m / totalMinimum) * LEBAR_ISI)
    }
    const totalBobot = bobot.reduce((a, b) => a + b, 0) || 1
    const bebas = LEBAR_ISI - totalMinimum
    return tabel.kolom.map((_, i) =>
      tabel.lencanaKolom === i ? lebarLencana : minimum[i] + (bebas * bobot[i]) / totalBobot,
    )
  }

  tabel(tabel: TabelLaporan) {
    this.nomorTabel += 1
    const caption = tabel.judul ? labelCaptionTabel(this.nomorTabel, tabel.judul) : `Tabel ${this.nomorTabel}`
    const lebarKolom = this.lebarKolomTabel(tabel)
    const rataKanan = kolomRataKananTabel(tabel)
    const ukuran = tabel.kolom.length > 6 ? 7.5 : 8.5
    const tinggiBarisTeks = ukuran * 0.42
    const warnaKepala: Rgb = tabel.redup ? [120, 110, 98] : INK
    const warnaIsi: Rgb = tabel.redup ? REDUP : INK

    const potongSel = (sel: string[], kepala: boolean) => {
      this.doc.setFont('helvetica', kepala ? 'bold' : 'normal')
      this.doc.setFontSize(ukuran)
      return sel.map((s, i) =>
        tabel.lencanaKolom === i && !kepala
          ? [bersihkanTeksPdf(s)]
          : (this.doc.splitTextToSize(bersihkanTeksPdf(s), lebarKolom[i] - 4) as string[]),
      )
    }
    const tinggiBaris = (sel: string[], kepala: boolean) =>
      Math.max(...potongSel(sel, kepala).map((t) => t.length)) * tinggiBarisTeks + 3

    // Caption tidak yatim: caption + header + baris pertama satu paket.
    const barisPertama = tabel.baris[0] ?? tabel.kolom.map(() => '–')
    this.pastikanRuang(6 + tinggiBaris(tabel.kolom, true) + tinggiBaris(barisPertama, false))
    this.aturFont(8.5, true, AKSEN_GELAP)
    this.doc.text(bersihkanTeksPdf(caption), MARGIN, this.y)
    this.y += 2.2

    const gambarBaris = (sel: string[], kepala: boolean, indeks: number) => {
      const terpotong = potongSel(sel, kepala)
      const tinggi = Math.max(...terpotong.map((t) => t.length)) * tinggiBarisTeks + 3
      if (this.y + tinggi > BAWAH) {
        this.halamanBaru()
        if (!kepala) gambarBaris(tabel.kolom, true, -1)
      }
      const yAtas = this.y
      if (kepala) {
        this.doc.setFillColor(...warnaKepala)
        this.doc.rect(MARGIN, yAtas, LEBAR_ISI, tinggi, 'F')
      } else if (indeks % 2 === 1) {
        this.doc.setFillColor(...ZEBRA)
        this.doc.rect(MARGIN, yAtas, LEBAR_ISI, tinggi, 'F')
      }
      this.doc.setDrawColor(...GARIS)
      this.doc.setLineWidth(0.2)
      this.doc.line(MARGIN, yAtas + tinggi, MARGIN + LEBAR_ISI, yAtas + tinggi)
      let x = MARGIN
      terpotong.forEach((barisSel, i) => {
        if (tabel.lencanaKolom === i && !kepala) {
          const nilai = barisSel[0]
          const gaya = LENCANA[nilai]
          if (gaya) {
            this.aturFont(ukuran, true, gaya.teks)
            const lebarPill = Math.min(this.doc.getTextWidth(nilai) + 9, lebarKolom[i] - 3)
            this.doc.setFillColor(...gaya.latar)
            this.doc.roundedRect(x + 1.5, yAtas + 1.4, lebarPill, 5.2, 2.6, 2.6, 'F')
            this.doc.setFillColor(...gaya.titik)
            this.doc.circle(x + 4.6, yAtas + 4, 1.1, 'F')
            this.doc.text(nilai, x + 7.2, yAtas + 5.2)
          } else {
            this.aturFont(ukuran, false, warnaIsi)
            this.doc.text(nilai, x + 2, yAtas + 5.2)
          }
        } else {
          this.aturFont(ukuran, kepala, kepala ? PUTIH : warnaIsi)
          barisSel.forEach((b, j) => {
            const tx = rataKanan[i] && !kepala
              ? x + lebarKolom[i] - 2 - this.doc.getTextWidth(b)
              : rataKanan[i] && kepala
                ? x + lebarKolom[i] - 2 - this.doc.getTextWidth(b)
                : x + 2
            this.doc.text(b, tx, yAtas + 4.2 + j * tinggiBarisTeks)
          })
        }
        x += lebarKolom[i]
      })
      // Garis tegak luar tabel per potongan halaman.
      this.doc.setDrawColor(...GARIS)
      this.doc.line(MARGIN, yAtas, MARGIN, yAtas + tinggi)
      this.doc.line(MARGIN + LEBAR_ISI, yAtas, MARGIN + LEBAR_ISI, yAtas + tinggi)
      this.y += tinggi
    }

    gambarBaris(tabel.kolom, true, -1)
    if (tabel.baris.length === 0) {
      gambarBaris(tabel.kolom.map((_, i) => (i === 0 ? 'Tidak ada baris data.' : '–')), false, 0)
    }
    tabel.baris.forEach((baris, i) => gambarBaris(baris, false, i))
    this.y += 4
  }

  blokRekomendasi(bagian: BagianLaporan) {
    const blok = bagian.blokRekomendasi ?? []
    if (blok.length === 0) return
    if (bagian.blokJudul) this.subjudul(bagian.blokJudul)
    if (bagian.blokIntro) this.teks(bagian.blokIntro, { warna: REDUP })
    blok.forEach((b, indeks) => this.satuBlokRekomendasi(b, indeks + 1))
  }

  private satuBlokRekomendasi(blok: BlokRekomendasiLaporan, nomor: number) {
    const lebarIsi = LEBAR_ISI - 12
    const barisTindakan = blok.tindakan.flatMap(
      (t) => this.doc.splitTextToSize(bersihkanTeksPdf(t), lebarIsi - 5) as string[],
    )
    this.doc.setFont('helvetica', 'normal')
    this.doc.setFontSize(9)
    const barisPerbaikan = this.doc.splitTextToSize(bersihkanTeksPdf(blok.perbaikan), lebarIsi) as string[]
    const barisEstimasi = this.doc.splitTextToSize(
      bersihkanTeksPdf(`Estimasi biaya (asumsi): ${blok.estimasi}`),
      lebarIsi,
    ) as string[]
    const tinggi =
      9 +
      barisTindakan.length * 4.1 +
      2 +
      barisPerbaikan.length * 4.1 +
      1.5 +
      barisEstimasi.length * 4.1 +
      5
    this.pastikanRuang(Math.min(tinggi + 3, BAWAH - ATAS))
    const y0 = this.y
    this.doc.setFillColor(...PUTIH)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.roundedRect(MARGIN, y0, LEBAR_ISI, tinggi, 1.8, 1.8, 'FD')
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(MARGIN, y0, 1.8, tinggi, 'F')
    // Lencana nomor rekomendasi.
    this.doc.setFillColor(...AKSEN)
    this.doc.circle(MARGIN + 7, y0 + 6.5, 3.4, 'F')
    this.aturFont(9, true, PUTIH)
    const labelNomor = `${nomor}`
    this.doc.text(labelNomor, MARGIN + 7 - this.doc.getTextWidth(labelNomor) / 2, y0 + 7.8)
    this.aturFont(10.5, true, INK)
    this.doc.text(
      this.potongSatuBaris(blok.judul, LEBAR_ISI - 20),
      MARGIN + 13,
      y0 + 7.8,
    )
    let yy = y0 + 14
    this.aturFont(9, false, INK)
    for (const t of blok.tindakan) {
      const potongan = this.doc.splitTextToSize(bersihkanTeksPdf(t), lebarIsi - 5) as string[]
      potongan.forEach((p, i) => {
        if (i === 0) {
          this.doc.setFillColor(...AKSEN)
          this.doc.circle(MARGIN + 8, yy - 1.1, 0.9, 'F')
        }
        this.aturFont(9, false, INK)
        this.doc.text(p, MARGIN + 11, yy)
        yy += 4.1
      })
    }
    yy += 1
    this.aturFont(8, true, REDUP)
    this.doc.text('PERBAIKAN TERBUKTI', MARGIN + 6, yy)
    yy += 4.2
    this.aturFont(9, false, INK)
    for (const p of barisPerbaikan) {
      this.doc.text(p, MARGIN + 6, yy)
      yy += 4.1
    }
    yy += 1
    this.aturFont(9, true, AKSEN_GELAP)
    for (const p of barisEstimasi) {
      this.doc.text(p, MARGIN + 6, yy)
      yy += 4.1
    }
    this.y = y0 + tinggi + 3.5
  }

  captionGambar(judul: string) {
    this.nomorGambar += 1
    this.aturFont(8.5, true, AKSEN_GELAP)
    const caption = labelCaptionGambar(this.nomorGambar, judul)
    const baris = this.doc.splitTextToSize(bersihkanTeksPdf(caption), LEBAR_ISI) as string[]
    for (const b of baris) {
      this.pastikanRuang(4.5)
      this.doc.text(b, MARGIN, this.y)
      this.y += 4.2
    }
    this.y += 1.5
  }

  skema() {
    const skema = this.laporan.skema
    this.subjudul('Skema jaringan')
    if (!skema || skema.nodes.length === 0) {
      this.kotakStatus('Belum ada data: model belum punya node untuk digambar.')
      return
    }
    const tinggiKotak = 84
    this.pastikanRuang(tinggiKotak + 22)
    const x0 = MARGIN
    const y0 = this.y
    this.doc.setFillColor(...PUTIH)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.roundedRect(x0, y0, LEBAR_ISI, tinggiKotak, 1.8, 1.8, 'FD')
    // Gridline tipis latar skema.
    this.doc.setDrawColor(238, 233, 222)
    this.doc.setLineWidth(0.15)
    for (let gx = x0 + 12; gx < x0 + LEBAR_ISI - 4; gx += 12) this.doc.line(gx, y0 + 3, gx, y0 + tinggiKotak - 3)
    for (let gy = y0 + 12; gy < y0 + tinggiKotak - 4; gy += 12) this.doc.line(x0 + 3, gy, x0 + LEBAR_ISI - 3, gy)

    const lngs = skema.nodes.map((n) => n.lng)
    const lats = skema.nodes.map((n) => n.lat)
    const latTengah = (Math.min(...lats) + Math.max(...lats)) / 2
    const skalaLng = Math.cos((latTengah * Math.PI) / 180)
    const xs = lngs.map((v) => v * skalaLng)
    const minX = Math.min(...xs)
    const maksX = Math.max(...xs)
    const minY = Math.min(...lats)
    const maksY = Math.max(...lats)
    const rentangX = Math.max(maksX - minX, 1e-9)
    const rentangY = Math.max(maksY - minY, 1e-9)
    const bantalan = 11
    const skala = Math.min((LEBAR_ISI - bantalan * 2) / rentangX, (tinggiKotak - bantalan * 2) / rentangY)
    const lebarGambar = rentangX * skala
    const tinggiGambar = rentangY * skala
    const geserX = x0 + (LEBAR_ISI - lebarGambar) / 2
    const geserY = y0 + (tinggiKotak - tinggiGambar) / 2
    const px = (lng: number) => geserX + (lng * skalaLng - minX) * skala
    const py = (lat: number) => geserY + (maksY - lat) * skala

    for (const link of skema.links) {
      if (link.coords.length < 2) continue
      this.doc.setDrawColor(...hexKeRgb(warnaKecepatan(link.kecepatanMps)))
      this.doc.setLineWidth(0.8)
      for (let i = 1; i < link.coords.length; i++) {
        this.doc.line(px(link.coords[i - 1][0]), py(link.coords[i - 1][1]), px(link.coords[i][0]), py(link.coords[i][1]))
      }
    }
    const tampilLabel = skema.nodes.length <= 60
    for (const node of skema.nodes) {
      const x = px(node.lng)
      const y = py(node.lat)
      this.doc.setFillColor(...hexKeRgb(warnaTekanan(node.tekananM)))
      this.doc.setDrawColor(255, 255, 255)
      this.doc.setLineWidth(0.35)
      if (node.jenis === 'junction') this.doc.circle(x, y, 1.8, 'FD')
      else this.doc.rect(x - 1.8, y - 1.8, 3.6, 3.6, 'FD')
      if (tampilLabel) {
        this.aturFont(6.5, true, INK)
        const label = bersihkanTeksPdf(node.id)
        this.doc.setFillColor(255, 255, 255)
        this.doc.rect(x + 2.1, y - 4.2, this.doc.getTextWidth(label) + 1.2, 3.4, 'F')
        this.aturFont(6.5, true, INK)
        this.doc.text(label, x + 2.7, y - 1.7)
      }
    }
    // Penunjuk utara: skema mengikuti koordinat, utara tetap ke atas.
    const ux = x0 + LEBAR_ISI - 9
    const uy = y0 + 10
    this.doc.setFillColor(...INK)
    this.doc.triangle(ux, uy - 5, ux - 2.2, uy + 2, ux + 2.2, uy + 2, 'F')
    this.aturFont(7.5, true, INK)
    this.doc.text('U', ux - this.doc.getTextWidth('U') / 2, uy + 6)
    this.y = y0 + tinggiKotak + 4
    this.captionGambar(
      'Skema jaringan dari koordinat model. Skema ini bukan peta berskala; warna link mengikuti kecepatan dan warna node mengikuti tekanan dengan legenda panel.',
    )
    this.teks(skema.keterangan, { ukuran: 8.5, warna: REDUP, jarakSesudah: 1 })
    // Legenda kecepatan dan tekanan sebagai swatch + label.
    const legendaBaris = (items: { label: string; warna: Rgb; bulat?: boolean }[], judul: string) => {
      this.pastikanRuang(6)
      this.aturFont(7.5, true, REDUP)
      this.doc.text(judul, MARGIN, this.y)
      let lx = MARGIN + this.doc.getTextWidth(judul) + 4
      this.aturFont(7.5, false, REDUP)
      for (const item of items) {
        const label = bersihkanTeksPdf(item.label)
        const lebarItem = 8 + this.doc.getTextWidth(label) + 4
        if (lx + lebarItem > MARGIN + LEBAR_ISI) {
          this.y += 5
          lx = MARGIN + this.doc.getTextWidth(judul) + 4
        }
        this.doc.setFillColor(...item.warna)
        if (item.bulat) this.doc.circle(lx + 2, this.y - 1.1, 1.7, 'F')
        else this.doc.rect(lx, this.y - 2.6, 5, 2.4, 'F')
        this.aturFont(7.5, false, REDUP)
        this.doc.text(label, lx + 7, this.y)
        lx += lebarItem
      }
      this.y += 5.5
    }
    legendaBaris(LEGENDA_KECEPATAN.map((l) => ({ label: l.label, warna: hexKeRgb(l.warna) })), 'Kecepatan:')
    legendaBaris(
      [
        { label: '< 0 m', warna: hexKeRgb(warnaTekanan(-1)), bulat: true },
        { label: '0-10 m', warna: hexKeRgb(warnaTekanan(5)), bulat: true },
        { label: '10-20 m', warna: hexKeRgb(warnaTekanan(15)), bulat: true },
        { label: '20-40 m', warna: hexKeRgb(warnaTekanan(30)), bulat: true },
        { label: '> 40 m', warna: hexKeRgb(warnaTekanan(50)), bulat: true },
      ],
      'Tekanan:',
    )
    this.teks('Kotak adalah reservoir/tangki, lingkaran adalah junction.', {
      ukuran: 8.5,
      warna: REDUP,
    })
  }

  /**
   * Grafik vektor profil memanjang lampiran: elevasi dan head hidrolik
   * terhadap jarak kumulatif, sumbu berlabel, gridline, legenda, dan
   * titik node ditandai. Garis head hanya untuk titik yang punya head.
   */
  grafikProfil(grafik: GrafikProfilLaporan, judulProfil: string) {
    const { titik, panjangTotalM } = grafik
    const adaHead = titik.some((t) => t.headM !== null)
    const tinggiKotak = 66
    this.pastikanRuang(tinggiKotak + 14)
    const x0 = MARGIN
    const y0 = this.y
    this.doc.setFillColor(...PUTIH)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.roundedRect(x0, y0, LEBAR_ISI, tinggiKotak, 1.8, 1.8, 'FD')

    const plot = { kiri: x0 + 17, kanan: x0 + LEBAR_ISI - 7, atas: y0 + 14, bawah: y0 + tinggiKotak - 12 }
    const nilaiY = titik.flatMap((t) => (t.headM === null ? [t.elevasiM] : [t.elevasiM, t.headM]))
    const yMinMentah = Math.min(...nilaiY)
    const yMaksMentah = Math.max(...nilaiY)
    const bantalan = Math.max(Math.max(yMaksMentah - yMinMentah, 1) * 0.12, 1)
    const yMin = yMinMentah - bantalan
    const yMaks = yMaksMentah + bantalan
    const px = (jarakM: number) =>
      plot.kiri + (panjangTotalM > 0 ? jarakM / panjangTotalM : 0) * (plot.kanan - plot.kiri)
    const py = (nilaiM: number) =>
      plot.atas + (1 - (nilaiM - yMin) / (yMaks - yMin)) * (plot.bawah - plot.atas)
    const fmtNilai = (v: number, desimal = 0) => v.toFixed(desimal).replace('.', ',')

    this.aturFont(7.5, true, REDUP)
    this.doc.text('Elevasi / head (m)', plot.kiri, y0 + 6.5)
    let lx = plot.kiri + 36
    const legenda: { label: string; warna: Rgb; putus: boolean; tebal?: number }[] = [
      { label: 'Elevasi node', warna: INK, putus: false },
    ]
    if (adaHead) {
      legenda.push(
        { label: 'Head hidrolik', warna: AKSEN, putus: true },
        { label: 'Tekanan sisa', warna: [223, 94, 58], putus: false, tebal: 2.2 },
      )
    }
    for (const item of legenda) {
      this.doc.setDrawColor(...item.warna)
      this.doc.setLineWidth(item.tebal ?? 0.7)
      if (item.putus) this.doc.setLineDashPattern([2.2, 1.4], 0)
      this.doc.line(lx, y0 + 5.4, lx + 9, y0 + 5.4)
      this.doc.setLineDashPattern([], 0)
      this.aturFont(7.5, false, INK)
      const label = bersihkanTeksPdf(item.label)
      this.doc.text(label, lx + 11, y0 + 6.5)
      lx += 11 + this.doc.getTextWidth(label) + 7
    }

    this.aturFont(7, false, REDUP)
    for (let i = 0; i <= 4; i++) {
      const v = yMin + ((yMaks - yMin) * i) / 4
      this.doc.setDrawColor(238, 233, 222)
      this.doc.setLineWidth(0.18)
      this.doc.line(plot.kiri, py(v), plot.kanan, py(v))
      const label = fmtNilai(v)
      this.aturFont(7, false, REDUP)
      this.doc.text(label, plot.kiri - 1.5 - this.doc.getTextWidth(label), py(v) + 1)
    }
    // Sumbu plot.
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.line(plot.kiri, plot.atas, plot.kiri, plot.bawah)
    this.doc.line(plot.kiri, plot.bawah, plot.kanan, plot.bawah)
    for (let i = 0; i <= 4; i++) {
      const v = (panjangTotalM * i) / 4
      const label = `${fmtNilai(v)} m`
      this.aturFont(7, false, REDUP)
      const tx = Math.min(
        Math.max(px(v) - this.doc.getTextWidth(label) / 2, plot.kiri),
        plot.kanan - this.doc.getTextWidth(label),
      )
      this.doc.text(label, tx, plot.bawah + 5)
      this.doc.setDrawColor(238, 233, 222)
      this.doc.line(px(v), plot.atas, px(v), plot.bawah)
    }
    const judulX = 'Jarak kumulatif'
    this.aturFont(7.5, true, REDUP)
    this.doc.text(judulX, plot.kanan - this.doc.getTextWidth(judulX), plot.bawah + 10)

    for (const t of titik) {
      if (t.headM === null) continue
      this.doc.setDrawColor(223, 94, 58)
      this.doc.setLineWidth(1.4)
      this.doc.line(px(t.jarakKumulatifM), py(t.elevasiM), px(t.jarakKumulatifM), py(t.headM))
    }
    const gambarGaris = (
      ambil: (t: GrafikProfilLaporan['titik'][number]) => number | null,
      warna: Rgb,
      putus: boolean,
    ) => {
      this.doc.setDrawColor(...warna)
      this.doc.setLineWidth(0.65)
      if (putus) this.doc.setLineDashPattern([2.4, 1.5], 0)
      let sebelum: { x: number; y: number } | null = null
      for (const t of titik) {
        const v = ambil(t)
        if (v === null) {
          sebelum = null
          continue
        }
        const kini = { x: px(t.jarakKumulatifM), y: py(v) }
        if (sebelum) this.doc.line(sebelum.x, sebelum.y, kini.x, kini.y)
        sebelum = kini
      }
      this.doc.setLineDashPattern([], 0)
    }
    gambarGaris((t) => t.elevasiM, INK, false)
    if (adaHead) gambarGaris((t) => t.headM, AKSEN, true)

    const tampilLabel = titik.length <= 24
    titik.forEach((t, i) => {
      if (t.headM !== null) {
        this.doc.setFillColor(...AKSEN)
        this.doc.circle(px(t.jarakKumulatifM), py(t.headM), 0.95, 'F')
      }
      this.doc.setFillColor(...PUTIH)
      this.doc.setDrawColor(...INK)
      this.doc.setLineWidth(0.45)
      this.doc.circle(px(t.jarakKumulatifM), py(t.elevasiM), 1.3, 'FD')
      if (tampilLabel || i === 0 || i === titik.length - 1) {
        this.aturFont(6.5, true, INK)
        const label = bersihkanTeksPdf(t.nodeId)
        const tx = Math.min(
          Math.max(px(t.jarakKumulatifM) - this.doc.getTextWidth(label) / 2, plot.kiri),
          plot.kanan - this.doc.getTextWidth(label),
        )
        const ty = Math.max(py(t.elevasiM) - (i % 2 === 0 ? 2.8 : 5.6), plot.atas + 3)
        this.doc.setFillColor(...PUTIH)
        this.doc.rect(tx - 0.6, ty - 2.5, this.doc.getTextWidth(label) + 1.2, 3.2, 'F')
        this.aturFont(6.5, true, INK)
        this.doc.text(label, tx, ty)
      }
    })
    this.y = y0 + tinggiKotak + 4
    this.captionGambar(
      `Profil memanjang ${judulProfil.replace(/^Profil\s+/i, '')}: elevasi node${adaHead ? ', head hidrolik, dan tekanan sisa' : ' (tanpa head hidrolik)'} terhadap jarak kumulatif.`,
    )
  }

  profilUtamaLampiran(profil: ProfilUtamaLaporan, indeks: number) {
    // Profil mulai halaman baru hanya bila judul + grafiknya tidak muat
    // pada sisa halaman, supaya tidak ada halaman nyaris kosong.
    if (profil.grafik && this.y > BAWAH - 112) this.halamanBaru()
    this.pastikanRuang(16)
    this.aturFont(8, true, AKSEN)
    this.doc.text(`LAMPIRAN A.${indeks + 1}`, MARGIN, this.y)
    this.y += 5.5
    this.teks(profil.judul, { ukuran: 12.5, tebal: true, jarakSesudah: 1 })
    this.garisAksen()
    for (const baris of profil.baris) this.teks(baris)
    if (profil.grafik) this.grafikProfil(profil.grafik, profil.judul)
    for (const tabel of profil.tabel) this.tabel(tabel)
    this.y += 2
  }

  bagian(bagian: BagianLaporan, nomor: number) {
    if (BAGIAN_HALAMAN_BARU.has(bagian.id) && this.y > ATAS + 2) this.halamanBaru()
    this.pastikanRuang(42)
    this.halamanBagian[nomor - 1] = this.doc.getNumberOfPages()
    this.judulBagian(nomor, bagian.judul)
    if (bagian.peringatan) this.kotakPeringatan(bagian.peringatan)
    if (bagian.status) this.kotakStatus(bagian.status)
    for (const baris of bagian.baris) this.teks(baris)
    if (bagian.kpi) this.kotakKpi(bagian.kpi)
    if (bagian.skema) this.skema()
    const sesudah = bagian.blokSesudahTabelKe ?? Number.POSITIVE_INFINITY
    if (sesudah < 0) this.blokRekomendasi(bagian)
    bagian.tabel.forEach((tabel, i) => {
      this.tabel(tabel)
      if (i === sesudah) this.blokRekomendasi(bagian)
    })
    if (sesudah >= bagian.tabel.length) this.blokRekomendasi(bagian)
    ;(bagian.profilUtama ?? []).forEach((profil, i) => this.profilUtamaLampiran(profil, i))
    if (bagian.teksMono) {
      this.subjudul('Lampiran laporan EPANET (.rpt)')
      this.doc.setFont('courier', 'normal')
      this.doc.setFontSize(6.5)
      for (const barisMentah of bagian.teksMono.split('\n')) {
        const potongan = this.doc.splitTextToSize(bersihkanTeksPdf(barisMentah) || ' ', LEBAR_ISI - 4) as string[]
        for (const b of potongan) {
          this.pastikanRuang(3.2)
          this.doc.setFillColor(...KREM)
          this.doc.rect(MARGIN, this.y - 2.6, LEBAR_ISI, 3.1, 'F')
          this.doc.setFont('courier', 'normal')
          this.doc.setFontSize(6.5)
          this.doc.setTextColor(...INK)
          this.doc.text(b, MARGIN + 2, this.y)
          this.y += 3.1
        }
      }
      this.y += 3
    }
    if (bagian.barisAkhir && bagian.barisAkhir.length > 0) {
      if (bagian.barisAkhirJudul) this.subjudul(bagian.barisAkhirJudul)
      if (bagian.barisAkhir.length >= 8) {
        // Daftar panjang seperti harga satuan tampil dua kolom ringkas.
        const lebarSel = (LEBAR_ISI - 6) / 2
        for (let i = 0; i < bagian.barisAkhir.length; i += 2) {
          const sel = bagian.barisAkhir.slice(i, i + 2).map(
            (b) => this.doc.splitTextToSize(bersihkanTeksPdf(b), lebarSel - 4) as string[],
          )
          const tinggi = Math.max(...sel.map((x) => x.length)) * 3.9 + 2.5
          this.pastikanRuang(tinggi)
          sel.forEach((barisSel, j) => {
            const x = MARGIN + j * (lebarSel + 6)
            this.doc.setFillColor(...KREM)
            this.doc.roundedRect(x, this.y - 3.4, lebarSel, tinggi, 1.2, 1.2, 'F')
            this.aturFont(8, false, INK)
            barisSel.forEach((b, k) => this.doc.text(b, x + 2.5, this.y + k * 3.9))
          })
          this.y += tinggi + 1.5
        }
      } else {
        for (const baris of bagian.barisAkhir) this.teks(baris, { ukuran: 9 })
      }
    }
    this.y += 5
  }

  sampul() {
    const { laporan } = this
    // Latar krem penuh dan pita aksen atas.
    this.doc.setFillColor(...KREM)
    this.doc.rect(0, 0, LEBAR, TINGGI, 'F')
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(0, 0, LEBAR, 12, 'F')
    this.doc.setFillColor(...INK)
    this.doc.rect(0, TINGGI - 10, LEBAR, 10, 'F')

    let y = 34
    this.aturFont(22, true, INK)
    this.doc.text('arsgis', MARGIN, y)
    const lebarArsgis = this.doc.getTextWidth('arsgis')
    this.doc.setFillColor(...AKSEN)
    this.doc.circle(MARGIN + lebarArsgis + 3.2, y - 1.4, 1.7, 'F')
    this.aturFont(9, false, REDUP)
    this.doc.text('arumanis Geographic Information System', MARGIN, y + 7)

    y = 78
    this.aturFont(9, true, AKSEN)
    this.doc.text('LAPORAN SIMULASI HIDROLIK', MARGIN, y)
    y += 13
    this.aturFont(30, true, INK)
    const judulBaris = this.doc.splitTextToSize('Laporan Simulasi EPANET', LEBAR_ISI) as string[]
    for (const b of judulBaris) {
      this.doc.text(b, MARGIN, y)
      y += 13
    }
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(MARGIN, y - 6, 22, 1.4, 'F')
    y += 8
    this.aturFont(16, true, AKSEN_GELAP)
    const modelBaris = this.doc.splitTextToSize(bersihkanTeksPdf(laporan.judulModel), LEBAR_ISI) as string[]
    for (const b of modelBaris.slice(0, 3)) {
      this.doc.text(b, MARGIN, y)
      y += 8
    }
    y += 4
    this.aturFont(10, false, REDUP)
    this.doc.text(bersihkanTeksPdf(`Asal model: ${laporan.asalLabel}`), MARGIN, y)
    y += 6
    this.doc.text(bersihkanTeksPdf(`Dibuat: ${laporan.dibuatPadaLabel}`), MARGIN, y)
    y += 12

    // Lencana keadaan hasil.
    const gaya = LENCANA_KEADAAN[laporan.sampul.keadaan]
    this.aturFont(10, true, gaya.teks)
    const labelKeadaan = bersihkanTeksPdf(laporan.sampul.keadaanLabel)
    const lebarLencana = this.doc.getTextWidth(labelKeadaan) + 14
    this.doc.setFillColor(...gaya.latar)
    this.doc.roundedRect(MARGIN, y - 6, lebarLencana, 10, 5, 5, 'F')
    this.doc.setFillColor(...gaya.teks)
    this.doc.circle(MARGIN + 6, y - 1, 1.8, 'F')
    this.aturFont(10, true, gaya.teks)
    this.doc.text(labelKeadaan, MARGIN + 10.5, y + 0.4)
    y += 18

    this.y = y
    this.kotakKpi(laporan.sampul.kpi)
    y = this.y + 6
    this.aturFont(9.5, false, REDUP)
    const ringkas = this.doc.splitTextToSize(
      'Laporan ini memuat data seluruh panel kanan halaman simulasi saat tombol Laporan PDF diklik, mengikuti urutan bagian panel, termasuk lampiran semua profil memanjang jalur utama. Bagian yang belum ada datanya dinyatakan statusnya secara eksplisit.',
      LEBAR_ISI,
    ) as string[]
    for (const b of ringkas) {
      this.doc.text(b, MARGIN, y)
      y += 4.8
    }
    // Skema jaringan model sebagai elemen visual sampul (bukan peta berskala).
    const skemaSampul = laporan.skema
    if (skemaSampul && skemaSampul.nodes.length > 1 && y < 205) {
      const yAtasSkema = Math.max(y + 7, 196)
      const tinggiSkema = 42
      this.aturFont(7.5, true, REDUP)
      this.doc.text('SKEMA JARINGAN MODEL (BUKAN PETA BERSKALA)', MARGIN, yAtasSkema)
      const lngs = skemaSampul.nodes.map((n) => n.lng)
      const lats = skemaSampul.nodes.map((n) => n.lat)
      const latTengah = (Math.min(...lats) + Math.max(...lats)) / 2
      const skalaLng = Math.cos((latTengah * Math.PI) / 180)
      const xs = lngs.map((v) => v * skalaLng)
      const minX = Math.min(...xs)
      const maksX = Math.max(...xs)
      const minY = Math.min(...lats)
      const maksY = Math.max(...lats)
      const rentangX = Math.max(maksX - minX, 1e-9)
      const rentangY = Math.max(maksY - minY, 1e-9)
      const skala = Math.min((LEBAR_ISI - 24) / rentangX, tinggiSkema / rentangY)
      const geserX = MARGIN + (LEBAR_ISI - rentangX * skala) / 2
      const geserY = yAtasSkema + 6 + (tinggiSkema - rentangY * skala) / 2
      const px = (lng: number) => geserX + (lng * skalaLng - minX) * skala
      const py = (lat: number) => geserY + (maksY - lat) * skala
      this.doc.setDrawColor(216, 178, 152)
      this.doc.setLineWidth(0.7)
      for (const link of skemaSampul.links) {
        for (let i = 1; i < link.coords.length; i++) {
          this.doc.line(px(link.coords[i - 1][0]), py(link.coords[i - 1][1]), px(link.coords[i][0]), py(link.coords[i][1]))
        }
      }
      for (const node of skemaSampul.nodes) {
        this.doc.setFillColor(...(node.jenis === 'junction' ? INK : AKSEN))
        this.doc.circle(px(node.lng), py(node.lat), node.jenis === 'junction' ? 1.5 : 2.1, 'F')
      }
    }
    this.aturFont(6.5, false, REDUP)
    const barisDisclaimer = this.doc.splitTextToSize(
      DISCLAIMER_LAPORAN,
      LEBAR_ISI,
    ) as string[]
    barisDisclaimer.slice(0, 3).forEach((b, i) => {
      this.doc.text(b, MARGIN, TINGGI - 24 + i * 3.4)
    })
    this.aturFont(8.5, true, PUTIH)
    this.doc.text('arsgis - Laporan Simulasi EPANET', MARGIN, TINGGI - 3.8)
  }

  /** Daftar isi digambar belakangan pada halaman 2 dengan nomor halaman benar. */
  daftarIsi() {
    this.doc.setPage(2)
    let y = ATAS
    this.aturFont(8, true, AKSEN)
    this.doc.text('DAFTAR ISI', MARGIN, y)
    y += 8
    this.aturFont(16, true, INK)
    this.doc.text('Isi laporan', MARGIN, y)
    y += 4
    this.y = y
    this.garisAksen()
    y = this.y + 2
    const entri = susunDaftarIsi(this.laporan, this.halamanBagian, this.halamanCatatan)
    for (const e of entri) {
      const label = bersihkanTeksPdf(e.label)
      const halaman = `${e.halaman}`
      this.aturFont(10, false, INK)
      this.doc.text(this.potongSatuBaris(label, LEBAR_ISI - 18), MARGIN, y)
      this.aturFont(10, true, AKSEN_GELAP)
      this.doc.text(halaman, MARGIN + LEBAR_ISI - this.doc.getTextWidth(halaman), y)
      // Titik penghubung.
      this.aturFont(10, false, GARIS)
      const xMulai = MARGIN + Math.min(this.doc.getTextWidth(label), LEBAR_ISI - 18) + 3
      const xAkhir = MARGIN + LEBAR_ISI - this.doc.getTextWidth(halaman) - 3
      let titik = ''
      while (xMulai + this.doc.getTextWidth(`${titik}.`) < xAkhir) titik += '.'
      if (titik) this.doc.text(titik, xMulai, y)
      y += 7.5
    }
    y += 6
    this.aturFont(11, true, AKSEN_GELAP)
    this.doc.text('Cara membaca laporan ini', MARGIN, y)
    y += 6
    this.aturFont(9.5, false, INK)
    const panduan = [
      'Urutan bagian mengikuti panel kanan halaman simulasi. Bagian yang belum dijalankan atau belum ada datanya tetap ditulis dengan status eksplisit, bukan dihilangkan.',
      'Angka hasil yang basi selalu berlabel HASIL BASI dan tidak dipakai sebagai rekomendasi. Rekomendasi teruji adalah varian yang benar-benar dijalankan ulang di EPANET.',
      'Lampiran profil memanjang jalur utama digenerate otomatis dari sumber ke tiap node ujung jaringan saat laporan diekspor.',
    ]
    for (const p of panduan) {
      const baris = this.doc.splitTextToSize(bersihkanTeksPdf(p), LEBAR_ISI - 6) as string[]
      this.doc.setFillColor(...AKSEN)
      this.doc.circle(MARGIN + 1.6, y - 1.2, 1.1, 'F')
      for (const b of baris) {
        this.doc.text(b, MARGIN + 6, y)
        y += 4.6
      }
      y += 2
    }
    y += 8
    this.doc.setFillColor(...KREM)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.3)
    this.doc.roundedRect(MARGIN, y, LEBAR_ISI, 30, 1.8, 1.8, 'FD')
    this.doc.setFillColor(...AKSEN)
    this.doc.rect(MARGIN, y, LEBAR_ISI, 1.1, 'F')
    this.aturFont(8, true, REDUP)
    this.doc.text('INFORMASI DOKUMEN', MARGIN + 5, y + 8)
    this.aturFont(9.5, false, INK)
    const info = [
      `Model: ${this.laporan.judulModel}`,
      `Asal model: ${this.laporan.asalLabel} · Keadaan hasil: ${this.laporan.sampul.keadaanLabel}`,
      `Dibuat: ${this.laporan.dibuatPadaLabel}`,
    ]
    info.forEach((baris, i) => {
      this.doc.text(this.potongSatuBaris(baris, LEBAR_ISI - 10), MARGIN + 5, y + 15 + i * 5.5)
    })
  }

  selesai(): jsPDF {
    this.daftarIsi()
    const total = this.doc.getNumberOfPages()
    for (let halaman = 2; halaman <= total; halaman++) {
      this.doc.setPage(halaman)
      // Header halaman isi (sampul halaman 1 tanpa header/footer).
      this.aturFont(7.5, true, REDUP)
      this.doc.text('LAPORAN SIMULASI EPANET', MARGIN, 13)
      this.aturFont(7.5, false, REDUP)
      const model = this.potongSatuBaris(this.laporan.judulModel, 78)
      this.doc.text(model, MARGIN + LEBAR_ISI - this.doc.getTextWidth(model), 13)
      this.doc.setDrawColor(...GARIS)
      this.doc.setLineWidth(0.25)
      this.doc.line(MARGIN, 16, MARGIN + LEBAR_ISI, 16)
      this.doc.setFillColor(...AKSEN)
      this.doc.rect(MARGIN, 15.7, 12, 0.6, 'F')
      // Footer disclaimer; tanggal dan nomor halaman tetap di kanan.
      gambarFooterDisclaimer(this.doc, {
        lebar: LEBAR,
        tinggi: TINGGI,
        margin: MARGIN,
        labelKanan: bersihkanTeksPdf(
          `${this.laporan.dibuatPadaSingkatLabel} - Halaman ${halaman} dari ${total}`,
        ),
        warnaGaris: GARIS,
        warnaTeks: REDUP,
      })
    }
    return this.doc
  }
}

export function buatPdfLaporan(laporan: LaporanSimulasi): jsPDF {
  const p = new Penyusun(laporan)
  p.sampul()
  // Halaman 2 dicadangkan untuk daftar isi; isinya digambar di selesai()
  // sesudah halaman mulai tiap bagian diketahui.
  p.halamanBaru()
  p.halamanBaru()
  laporan.bagian.forEach((b, i) => p.bagian(b, i + 1))

  p.pastikanRuang(42)
  p.halamanCatatan = p.doc.getNumberOfPages()
  p.judulBagian(laporan.bagian.length + 1, 'Catatan batasan')
  for (const catatan of laporan.catatan) p.teks(catatan)

  return p.selesai()
}

export function unduhLaporanPdf(laporan: LaporanSimulasi, namaBerkas: string): void {
  buatPdfLaporan(laporan).save(namaBerkas)
}
