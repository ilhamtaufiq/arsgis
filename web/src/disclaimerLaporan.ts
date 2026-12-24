import type { jsPDF } from 'jspdf'

/**
 * Redaksi disclaimer tunggal untuk semua laporan PDF yang dihasilkan
 * arsgis/Arumanis. Pakai konstanta ini di setiap generator agar
 * redaksinya tidak drift antarfitur. Untuk Excel server-side, redaksi
 * yang sama hidup sebagai konstanta DISCLAIMER_LAPORAN di pipa-core.
 */
export const DISCLAIMER_LAPORAN =
  'Dokumen ini dihasilkan oleh Arumanis hanya untuk kepentingan kedinasan dan tidak diperkenankan digunakan untuk tujuan lain. Arumanis bukan kanal resmi Pemerintah Kabupaten Cianjur; data yang ditampilkan mengacu pada instansi terkait dan hanya dapat digunakan sesuai kewenangan, izin, serta tujuan instansi tersebut.'

/** Tinggi area footer disclaimer PDF (mm), termasuk garis pemisah. */
export const TINGGI_FOOTER_DISCLAIMER_MM = 19

/**
 * Gambar footer disclaimer di halaman aktif: garis, redaksi terbungkus
 * 2-3 baris di kiri, label kanan opsional (tanggal/nomor halaman).
 * Pemanggil wajib menyediakan margin bawah minimal
 * TINGGI_FOOTER_DISCLAIMER_MM agar footer tidak menimpa isi.
 */
export function gambarFooterDisclaimer(
  doc: jsPDF,
  opsi: {
    lebar: number
    tinggi: number
    margin: number
    labelKanan?: string
    warnaGaris?: [number, number, number]
    warnaTeks?: [number, number, number]
  },
): void {
  const garis = opsi.warnaGaris ?? [216, 208, 194]
  const teks = opsi.warnaTeks ?? [107, 98, 88]
  const kiri = opsi.margin
  const kanan = opsi.lebar - opsi.margin
  const yGaris = opsi.tinggi - TINGGI_FOOTER_DISCLAIMER_MM + 2

  doc.setDrawColor(...garis)
  doc.setLineWidth(0.25)
  doc.line(kiri, yGaris, kanan, yGaris)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(6.5)
  doc.setTextColor(...teks)

  const lebarLabel = opsi.labelKanan ? 46 : 0
  const baris = doc.splitTextToSize(
    DISCLAIMER_LAPORAN,
    kanan - kiri - lebarLabel,
  ) as string[]
  baris.slice(0, 3).forEach((b, i) => {
    doc.text(b, kiri, yGaris + 4 + i * 3.4)
  })

  if (opsi.labelKanan) {
    doc.text(opsi.labelKanan, kanan, yGaris + 4, { align: 'right' })
  }
}
