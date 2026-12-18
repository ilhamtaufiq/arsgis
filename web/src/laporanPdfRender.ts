import { jsPDF } from 'jspdf'
import type {
  BagianLaporan,
  GrafikProfilLaporan,
  LaporanSimulasi,
  ProfilUtamaLaporan,
  TabelLaporan,
} from './laporanPdf'
import { LEGENDA_KECEPATAN, warnaKecepatan, warnaTekanan } from './simulasi'

/**
 * Rendering laporan simulasi menjadi PDF A4 dengan jsPDF.
 *
 * Modul ini hanya dimuat lewat dynamic import saat tombol Laporan PDF
 * diklik, supaya jsPDF tidak masuk bundle awal halaman. Data laporan
 * disusun murni oleh laporanPdf.ts; di sini hanya tata letak: judul,
 * daftar isi mengikuti urutan panel kanan, tiap bagian dengan status
 * eksplisit bila belum ada data, tabel dengan header berulang saat
 * terpotong halaman, skema jaringan vektor, lampiran laporan EPANET,
 * dan footer nomor halaman + tanggal pembuatan.
 */

const LEBAR = 210
const TINGGI = 297
const MARGIN = 15
const LEBAR_ISI = LEBAR - MARGIN * 2
const BAWAH = TINGGI - 16

const INK: [number, number, number] = [28, 25, 23]
const REDUP: [number, number, number] = [100, 92, 82]
const AKSEN: [number, number, number] = [184, 67, 31]
const GARIS: [number, number, number] = [214, 208, 196]
const LATAR: [number, number, number] = [250, 247, 241]
const PERINGATAN_LATAR: [number, number, number] = [255, 251, 235]
const PERINGATAN_TEKS: [number, number, number] = [146, 64, 14]

/** Font standar jsPDF (WinAnsi) tidak punya panah dan sejenisnya. */
export function bersihkanTeksPdf(teks: string): string {
  return teks
    .replaceAll('→', '->')
    .replaceAll('…', '...')
    .replaceAll('✓', 'v')
    .replaceAll('×', 'x')
}

function hexKeRgb(hex: string): [number, number, number] {
  const n = Number.parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

class Penyusun {
  doc: jsPDF
  y = MARGIN
  laporan: LaporanSimulasi

  constructor(laporan: LaporanSimulasi) {
    this.laporan = laporan
    this.doc = new jsPDF({ unit: 'mm', format: 'a4' })
    this.doc.setProperties({
      title: `Laporan simulasi EPANET - ${bersihkanTeksPdf(laporan.judulModel)}`,
      subject: 'Laporan data panel simulasi EPANET arsgis',
    })
  }

  pastikanRuang(tinggi: number) {
    if (this.y + tinggi > BAWAH) {
      this.doc.addPage()
      this.y = MARGIN + 6
    }
  }

  teks(
    isi: string,
    opsi: { ukuran?: number; tebal?: boolean; warna?: [number, number, number]; jarakSesudah?: number } = {},
  ) {
    const ukuran = opsi.ukuran ?? 9.5
    this.doc.setFont('helvetica', opsi.tebal ? 'bold' : 'normal')
    this.doc.setFontSize(ukuran)
    this.doc.setTextColor(...(opsi.warna ?? INK))
    const baris = this.doc.splitTextToSize(bersihkanTeksPdf(isi), LEBAR_ISI) as string[]
    const tinggiBaris = ukuran * 0.42
    for (const b of baris) {
      this.pastikanRuang(tinggiBaris)
      this.doc.text(b, MARGIN, this.y)
      this.y += tinggiBaris
    }
    this.y += opsi.jarakSesudah ?? 1.2
  }

  garis() {
    this.pastikanRuang(3)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.25)
    this.doc.line(MARGIN, this.y, MARGIN + LEBAR_ISI, this.y)
    this.y += 3.5
  }

  kotakPeringatan(isi: string) {
    this.doc.setFont('helvetica', 'bold')
    this.doc.setFontSize(9.5)
    const baris = this.doc.splitTextToSize(bersihkanTeksPdf(isi), LEBAR_ISI - 8) as string[]
    const tinggi = baris.length * 4.2 + 5
    this.pastikanRuang(tinggi + 2)
    this.doc.setFillColor(...PERINGATAN_LATAR)
    this.doc.setDrawColor(...AKSEN)
    this.doc.setLineWidth(0.4)
    this.doc.roundedRect(MARGIN, this.y - 3.5, LEBAR_ISI, tinggi, 1.5, 1.5, 'FD')
    this.doc.setTextColor(...PERINGATAN_TEKS)
    let yy = this.y + 1
    for (const b of baris) {
      this.doc.text(b, MARGIN + 4, yy)
      yy += 4.2
    }
    this.y += tinggi + 1.5
  }

  tabel(tabel: TabelLaporan) {
    if (tabel.judul) this.teks(tabel.judul, { ukuran: 10, tebal: true, jarakSesudah: 1.5 })
    const jumlahKolom = tabel.kolom.length
    // Kolom pertama dan kolom teks panjang mendapat jatah lebih besar.
    const bobot = tabel.kolom.map((_, i) => (i === 0 ? 1.15 : 1))
    const totalBobot = bobot.reduce((s, b) => s + b, 0)
    const lebarKolom = bobot.map((b) => (LEBAR_ISI * b) / totalBobot)
    const ukuran = jumlahKolom > 6 ? 7.5 : 8.5
    const tinggiBarisTeks = ukuran * 0.4

    const gambarBaris = (sel: string[], kepala: boolean) => {
      this.doc.setFont('helvetica', kepala ? 'bold' : 'normal')
      this.doc.setFontSize(ukuran)
      const terpotong = sel.map(
        (s, i) => this.doc.splitTextToSize(bersihkanTeksPdf(s), lebarKolom[i] - 3) as string[],
      )
      const tinggi = Math.max(...terpotong.map((t) => t.length)) * tinggiBarisTeks + 2.4
      if (this.y + tinggi > BAWAH) {
        this.doc.addPage()
        this.y = MARGIN + 6
        if (!kepala) gambarBaris(tabel.kolom, true)
      }
      if (kepala) {
        this.doc.setFillColor(...LATAR)
        this.doc.rect(MARGIN, this.y - 3.2, LEBAR_ISI, tinggi, 'F')
      }
      this.doc.setDrawColor(...GARIS)
      this.doc.setLineWidth(0.2)
      this.doc.line(MARGIN, this.y - 3.2, MARGIN + LEBAR_ISI, this.y - 3.2)
      this.doc.setTextColor(...(kepala ? REDUP : INK))
      let x = MARGIN
      terpotong.forEach((barisSel, i) => {
        barisSel.forEach((b, j) => {
          this.doc.text(b, x + 1.5, this.y + j * tinggiBarisTeks)
        })
        x += lebarKolom[i]
      })
      this.y += tinggi
    }

    gambarBaris(tabel.kolom, true)
    if (tabel.baris.length === 0) {
      gambarBaris(tabel.kolom.map((_, i) => (i === 0 ? 'Tidak ada baris data.' : '–')), false)
    }
    for (const baris of tabel.baris) gambarBaris(baris, false)
    this.garis()
  }

  skema() {
    const skema = this.laporan.skema
    this.teks('Skema jaringan', { ukuran: 10, tebal: true, jarakSesudah: 1.5 })
    if (!skema || skema.nodes.length === 0) {
      this.teks('Belum ada data: model belum punya node untuk digambar.', { warna: REDUP })
      return
    }
    const tinggiKotak = 82
    this.pastikanRuang(tinggiKotak + 14)
    const x0 = MARGIN
    const y0 = this.y
    this.doc.setFillColor(...LATAR)
    this.doc.setDrawColor(...GARIS)
    this.doc.roundedRect(x0, y0, LEBAR_ISI, tinggiKotak, 1.5, 1.5, 'FD')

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
    const bantalan = 10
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
      this.doc.setLineWidth(0.7)
      for (let i = 1; i < link.coords.length; i++) {
        this.doc.line(
          px(link.coords[i - 1][0]),
          py(link.coords[i - 1][1]),
          px(link.coords[i][0]),
          py(link.coords[i][1]),
        )
      }
    }
    const tampilLabel = skema.nodes.length <= 60
    for (const node of skema.nodes) {
      const x = px(node.lng)
      const y = py(node.lat)
      this.doc.setFillColor(...hexKeRgb(warnaTekanan(node.tekananM)))
      this.doc.setDrawColor(255, 255, 255)
      this.doc.setLineWidth(0.3)
      if (node.jenis === 'junction') {
        this.doc.circle(x, y, 1.7, 'FD')
      } else {
        this.doc.rect(x - 1.7, y - 1.7, 3.4, 3.4, 'FD')
      }
      if (tampilLabel) {
        this.doc.setFont('helvetica', 'normal')
        this.doc.setFontSize(6)
        this.doc.setTextColor(...INK)
        this.doc.text(bersihkanTeksPdf(node.id), x + 2.2, y - 1.6)
      }
    }
    this.y = y0 + tinggiKotak + 4
    this.teks(skema.keterangan, { ukuran: 8.5, warna: REDUP, jarakSesudah: 1 })
    // Legenda kecepatan sebagai kotak warna + label.
    let lx = MARGIN
    this.pastikanRuang(6)
    this.doc.setFont('helvetica', 'normal')
    this.doc.setFontSize(7.5)
    for (const item of LEGENDA_KECEPATAN) {
      this.doc.setFillColor(...hexKeRgb(item.warna))
      this.doc.rect(lx, this.y - 2.6, 5, 2.2, 'F')
      this.doc.setTextColor(...REDUP)
      const label = bersihkanTeksPdf(item.label)
      this.doc.text(label, lx + 6, this.y)
      lx += 8 + this.doc.getTextWidth(label) + 5
    }
    this.y += 5
    this.teks('Tekanan node: < 0 m merah, 0-10 m oranye, 10-20 m kuning, 20-40 m hijau, > 40 m ungu. Kotak adalah reservoir/tangki.', {
      ukuran: 8.5,
      warna: REDUP,
    })
  }

  /**
   * Grafik vektor profil memanjang lampiran: elevasi dan head hidrolik
   * terhadap jarak kumulatif, sumbu berlabel nilai min/maks, legenda
   * garis, dan titik node ditandai. Garis head hanya untuk titik yang
   * punya head; tanpa hasil segar grafik hanya elevasi.
   */
  grafikProfil(grafik: GrafikProfilLaporan) {
    const { titik, panjangTotalM } = grafik
    const adaHead = titik.some((t) => t.headM !== null)
    const tinggiKotak = 64
    this.pastikanRuang(tinggiKotak + 8)
    const x0 = MARGIN
    const y0 = this.y
    this.doc.setFillColor(...LATAR)
    this.doc.setDrawColor(...GARIS)
    this.doc.setLineWidth(0.25)
    this.doc.roundedRect(x0, y0, LEBAR_ISI, tinggiKotak, 1.5, 1.5, 'FD')

    const plot = { kiri: x0 + 16, kanan: x0 + LEBAR_ISI - 6, atas: y0 + 13, bawah: y0 + tinggiKotak - 11 }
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

    // Judul sumbu dan legenda di dalam kotak grafik.
    this.doc.setFont('helvetica', 'bold')
    this.doc.setFontSize(7.5)
    this.doc.setTextColor(...REDUP)
    this.doc.text('Elevasi / head (m)', plot.kiri, y0 + 6)
    let lx = plot.kiri + 34
    const legenda: { label: string; warna: [number, number, number]; putus: boolean }[] = [
      { label: 'Elevasi node', warna: INK, putus: false },
    ]
    if (adaHead) {
      legenda.push(
        { label: 'Head hidrolik', warna: AKSEN, putus: true },
        { label: 'Tekanan sisa', warna: [223, 94, 58], putus: false },
      )
    }
    this.doc.setFont('helvetica', 'normal')
    for (const item of legenda) {
      this.doc.setDrawColor(...item.warna)
      this.doc.setLineWidth(item.label === 'Tekanan sisa' ? 2.2 : 0.7)
      if (item.putus) this.doc.setLineDashPattern([2.2, 1.4], 0)
      this.doc.line(lx, y0 + 5, lx + 9, y0 + 5)
      this.doc.setLineDashPattern([], 0)
      this.doc.setTextColor(...INK)
      const label = bersihkanTeksPdf(item.label)
      this.doc.text(label, lx + 11, y0 + 6)
      lx += 11 + this.doc.getTextWidth(label) + 7
    }

    // Kisi dan label nilai sumbu tegak (min sampai maks) dan mendatar.
    this.doc.setFontSize(7)
    this.doc.setTextColor(...REDUP)
    for (let i = 0; i <= 4; i++) {
      const v = yMin + ((yMaks - yMin) * i) / 4
      this.doc.setDrawColor(...GARIS)
      this.doc.setLineWidth(0.2)
      this.doc.line(plot.kiri, py(v), plot.kanan, py(v))
      const label = fmtNilai(v)
      this.doc.text(label, plot.kiri - 1.5 - this.doc.getTextWidth(label), py(v) + 1)
    }
    for (let i = 0; i <= 4; i++) {
      const v = (panjangTotalM * i) / 4
      const label = `${fmtNilai(v)} m`
      const tx = Math.min(Math.max(px(v) - this.doc.getTextWidth(label) / 2, plot.kiri), plot.kanan - this.doc.getTextWidth(label))
      this.doc.text(label, tx, plot.bawah + 5)
    }
    const judulX = 'Jarak kumulatif'
    this.doc.setFont('helvetica', 'bold')
    this.doc.setFontSize(7.5)
    this.doc.text(judulX, plot.kanan - this.doc.getTextWidth(judulX), plot.bawah + 9.5)
    this.doc.setFont('helvetica', 'normal')

    // Tekanan sisa: jarak tegak elevasi ke head di tiap node.
    for (const t of titik) {
      if (t.headM === null) continue
      this.doc.setDrawColor(223, 94, 58)
      this.doc.setLineWidth(1.4)
      this.doc.line(px(t.jarakKumulatifM), py(t.elevasiM), px(t.jarakKumulatifM), py(t.headM))
    }
    // Garis elevasi dan head (terputus di titik tanpa head).
    const gambarGaris = (
      ambil: (t: GrafikProfilLaporan['titik'][number]) => number | null,
      warna: [number, number, number],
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

    // Titik node ditandai; label node bila jumlahnya terbaca.
    const tampilLabel = titik.length <= 24
    titik.forEach((t, i) => {
      if (t.headM !== null) {
        this.doc.setFillColor(...AKSEN)
        this.doc.circle(px(t.jarakKumulatifM), py(t.headM), 0.9, 'F')
      }
      this.doc.setFillColor(...LATAR)
      this.doc.setDrawColor(...INK)
      this.doc.setLineWidth(0.45)
      this.doc.circle(px(t.jarakKumulatifM), py(t.elevasiM), 1.25, 'FD')
      if (tampilLabel || i === 0 || i === titik.length - 1) {
        this.doc.setFont('helvetica', 'bold')
        this.doc.setFontSize(6.5)
        this.doc.setTextColor(...INK)
        const label = bersihkanTeksPdf(t.nodeId)
        const tx = Math.min(
          Math.max(px(t.jarakKumulatifM) - this.doc.getTextWidth(label) / 2, plot.kiri),
          plot.kanan - this.doc.getTextWidth(label),
        )
        const ty = py(t.elevasiM) - (i % 2 === 0 ? 2.6 : 5.2)
        // Latar di belakang label supaya terbaca menimpa garis tekanan.
        this.doc.setFillColor(...LATAR)
        this.doc.rect(tx - 0.6, ty - 2.4, this.doc.getTextWidth(label) + 1.2, 3, 'F')
        this.doc.setTextColor(...INK)
        this.doc.text(label, tx, ty)
      }
    })
    this.y = y0 + tinggiKotak + 3
  }

  profilUtamaLampiran(profil: ProfilUtamaLaporan) {
    this.pastikanRuang(14)
    this.teks(profil.judul, { ukuran: 11, tebal: true, jarakSesudah: 1.5 })
    for (const baris of profil.baris) this.teks(baris)
    if (profil.grafik) this.grafikProfil(profil.grafik)
    for (const tabel of profil.tabel) this.tabel(tabel)
    this.y += 2
  }


  bagian(bagian: BagianLaporan, nomor: number) {
    this.pastikanRuang(16)
    this.teks(`${nomor}. ${bagian.judul}`, { ukuran: 13, tebal: true, warna: AKSEN, jarakSesudah: 1 })
    this.garis()
    if (bagian.peringatan) this.kotakPeringatan(bagian.peringatan)
    if (bagian.status) this.teks(bagian.status, { tebal: true, warna: REDUP })
    for (const baris of bagian.baris) this.teks(baris)
    if (bagian.skema) this.skema()
    for (const tabel of bagian.tabel) this.tabel(tabel)
    for (const profil of bagian.profilUtama ?? []) this.profilUtamaLampiran(profil)
    if (bagian.teksMono) {
      this.teks('Lampiran laporan EPANET (.rpt)', { ukuran: 10, tebal: true, jarakSesudah: 1.5 })
      this.doc.setFont('courier', 'normal')
      this.doc.setFontSize(6.5)
      this.doc.setTextColor(...INK)
      for (const barisMentah of bagian.teksMono.split('\n')) {
        const potongan = this.doc.splitTextToSize(bersihkanTeksPdf(barisMentah) || ' ', LEBAR_ISI) as string[]
        for (const b of potongan) {
          this.pastikanRuang(3)
          this.doc.setFont('courier', 'normal')
          this.doc.setFontSize(6.5)
          this.doc.text(b, MARGIN, this.y)
          this.y += 2.9
        }
      }
      this.y += 3
    }
    this.y += 4
  }

  selesai(): jsPDF {
    const total = this.doc.getNumberOfPages()
    for (let halaman = 1; halaman <= total; halaman++) {
      this.doc.setPage(halaman)
      this.doc.setFont('helvetica', 'normal')
      this.doc.setFontSize(7.5)
      this.doc.setTextColor(...REDUP)
      this.doc.text(
        bersihkanTeksPdf(`Laporan simulasi EPANET - ${this.laporan.judulModel}`),
        MARGIN,
        10,
      )
      this.doc.text(
        bersihkanTeksPdf(
          `Dibuat ${this.laporan.dibuatPadaLabel} - Halaman ${halaman} dari ${total}`,
        ),
        MARGIN,
        TINGGI - 9,
      )
    }
    return this.doc
  }
}

export function buatPdfLaporan(laporan: LaporanSimulasi): jsPDF {
  const p = new Penyusun(laporan)
  p.y = MARGIN + 8
  p.teks('Laporan simulasi EPANET', { ukuran: 20, tebal: true, jarakSesudah: 2 })
  p.teks(laporan.judulModel, { ukuran: 13, tebal: true, warna: AKSEN, jarakSesudah: 2 })
  p.teks(`Asal model: ${laporan.asalLabel}`)
  p.teks(`Dibuat: ${laporan.dibuatPadaLabel}`)
  p.teks(
    'Laporan ini memuat data seluruh panel kanan halaman simulasi saat tombol Laporan PDF diklik. Bagian yang belum ada datanya dinyatakan statusnya secara eksplisit.',
    { warna: REDUP },
  )
  p.garis()
  p.teks('Daftar isi', { ukuran: 12, tebal: true, jarakSesudah: 2 })
  laporan.bagian.forEach((b, i) => {
    p.teks(`${i + 1}. ${b.judul}${b.status ? ` - ${b.status}` : ''}`, { ukuran: 9.5, jarakSesudah: 0.6 })
  })
  p.teks(`${laporan.bagian.length + 1}. Catatan batasan`, { ukuran: 9.5, jarakSesudah: 0.6 })
  p.y += 5

  laporan.bagian.forEach((b, i) => p.bagian(b, i + 1))

  p.pastikanRuang(16)
  p.teks(`${laporan.bagian.length + 1}. Catatan batasan`, {
    ukuran: 13,
    tebal: true,
    warna: AKSEN,
    jarakSesudah: 1,
  })
  p.garis()
  for (const catatan of laporan.catatan) p.teks(catatan)

  return p.selesai()
}

export function unduhLaporanPdf(laporan: LaporanSimulasi, namaBerkas: string): void {
  buatPdfLaporan(laporan).save(namaBerkas)
}
