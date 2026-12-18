import { jsPDF } from 'jspdf'
import type { BagianLaporan, LaporanSimulasi, TabelLaporan } from './laporanPdf'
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

  bagian(bagian: BagianLaporan, nomor: number) {
    this.pastikanRuang(16)
    this.teks(`${nomor}. ${bagian.judul}`, { ukuran: 13, tebal: true, warna: AKSEN, jarakSesudah: 1 })
    this.garis()
    if (bagian.peringatan) this.kotakPeringatan(bagian.peringatan)
    if (bagian.status) this.teks(bagian.status, { tebal: true, warna: REDUP })
    for (const baris of bagian.baris) this.teks(baris)
    if (bagian.skema) this.skema()
    for (const tabel of bagian.tabel) this.tabel(tabel)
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
