// Renderer PDF keluaran tahap 6 dengan jsPDF existing: profil
// desa/sistem A4, album peta A3, dan unduhan peta A4. Peta digambar
// vektor skematik dari geometri GeoJSON (batas desa, aset non-SR,
// pipa, hidran umum, cakupan Perumdam) tanpa basemap raster; SR hanya
// jumlah agregat kecuali unduhan internal eksplisit. Keterbatasan
// tertulis di setiap dokumen.

import { jsPDF } from 'jspdf'
import type { Feature, Geometry, Position } from 'geojson'
import type { AlbumPeta, ProfilWilayah } from './keluaranApi'
import {
  LABEL_BENTUK_PENGELOLA,
  LABEL_KEBERFUNGSIAN,
  LABEL_VERIFIKASI,
  barisRingkasanProfil,
  batangSkalaKm,
  buatProyeksi,
  formatBilangan,
  formatDesimal,
  gabungFitur,
  saringFiturKeluaran,
  teksKosongProfil,
  type KotakPeta,
  type ProyeksiPeta,
} from './keluaranLogika'
import { gambarFooterDisclaimer } from '../disclaimerLaporan'

const KREM: [number, number, number] = [250, 247, 240]
const TINTA: [number, number, number] = [31, 27, 22]
const ORANYE: [number, number, number] = [184, 67, 31]
const ABU: [number, number, number] = [110, 102, 92]
const BIRU_PIPA: [number, number, number] = [29, 78, 216]
const UNGU_PERUMDAM: [number, number, number] = [109, 40, 217]
const TOSKA_HU: [number, number, number] = [13, 118, 110]

/** Font standar jsPDF (WinAnsi): buang karakter di luar jangkauannya. */
export function bersihkanTeks(teks: string): string {
  return teks.replace(/[^\x20-\x7E\xA0-\xFF]/g, '-')
}

function tanggalCetak(sekarang = new Date()): string {
  return sekarang.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

function kepalaDokumen(
  doc: jsPDF,
  judul: string,
  subjudul: string,
  lebar: number,
  margin: number,
): number {
  doc.setFillColor(...KREM)
  doc.rect(0, 0, lebar, 34, 'F')
  doc.setTextColor(...ORANYE)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('arsgis - arumanis Geographic Information System', margin, 12)
  doc.setTextColor(...TINTA)
  doc.setFontSize(18)
  doc.text(bersihkanTeks(judul), margin, 22)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(...ABU)
  doc.text(bersihkanTeks(subjudul), margin, 29)
  return 42
}

function kakiDokumen(
  doc: jsPDF,
  atribusi: string,
  tanggalData: string,
  lebar: number,
  tinggi: number,
  margin: number,
): void {
  // Footer disclaimer di setiap halaman; atribusi dan tanggal existing
  // tetap tampil sebagai label kanan di atas redaksi.
  const total = doc.getNumberOfPages()
  for (let halaman = 1; halaman <= total; halaman++) {
    doc.setPage(halaman)
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8)
    doc.setTextColor(...ABU)
    doc.text(
      bersihkanTeks(
        `${atribusi} | Tanggal data ${tanggalData} | Dicetak ${tanggalCetak()}`,
      ),
      margin,
      tinggi - 23,
    )
    gambarFooterDisclaimer(doc, {
      lebar,
      tinggi,
      margin,
      labelKanan: `Halaman ${halaman} dari ${total}`,
      warnaTeks: ABU,
    })
  }
}

function tabelBaris(
  doc: jsPDF,
  baris: [string, string][],
  x: number,
  y: number,
  lebarLabel: number,
  lebarNilai: number,
): number {
  let kursor = y
  for (const [label, nilai] of baris) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(10)
    doc.setTextColor(...ABU)
    doc.text(bersihkanTeks(label), x, kursor)
    doc.setTextColor(...TINTA)
    const potongan = doc.splitTextToSize(bersihkanTeks(nilai), lebarNilai) as string[]
    doc.text(potongan, x + lebarLabel, kursor)
    kursor += Math.max(6, potongan.length * 5)
  }
  return kursor
}

// ---------------------------------------------------------------------------
// Gambar peta vektor skematik ke jsPDF
// ---------------------------------------------------------------------------

function garisKePdf(
  doc: jsPDF,
  titik: Position[],
  proyeksi: ProyeksiPeta,
  tutup: boolean,
  gaya: string,
): void {
  if (titik.length < 2) return
  const awal = proyeksi.petakan(titik[0])
  const delta: [number, number][] = []
  let sebelum = awal
  for (const p of titik.slice(1)) {
    const kini = proyeksi.petakan(p)
    delta.push([kini[0] - sebelum[0], kini[1] - sebelum[1]])
    sebelum = kini
  }
  doc.lines(delta, awal[0], awal[1], [1, 1], gaya, tutup)
}

function geometriKePdf(
  doc: jsPDF,
  geometri: Geometry | null,
  proyeksi: ProyeksiPeta,
  gayaPoligon: string,
): void {
  if (!geometri) return
  switch (geometri.type) {
    case 'Point': {
      const [x, y] = proyeksi.petakan(geometri.coordinates)
      doc.circle(x, y, 1.6, 'FD')
      break
    }
    case 'MultiPoint':
      for (const p of geometri.coordinates) {
        const [x, y] = proyeksi.petakan(p)
        doc.circle(x, y, 1.6, 'FD')
      }
      break
    case 'LineString':
      garisKePdf(doc, geometri.coordinates, proyeksi, false, 'S')
      break
    case 'MultiLineString':
      for (const garis of geometri.coordinates)
        garisKePdf(doc, garis, proyeksi, false, 'S')
      break
    case 'Polygon':
      for (const cincin of geometri.coordinates)
        garisKePdf(doc, cincin, proyeksi, true, gayaPoligon)
      break
    case 'MultiPolygon':
      for (const poligon of geometri.coordinates)
        for (const cincin of poligon) garisKePdf(doc, cincin, proyeksi, true, gayaPoligon)
      break
    case 'GeometryCollection':
      for (const g of geometri.geometries) geometriKePdf(doc, g, proyeksi, gayaPoligon)
      break
  }
}

type GayaFitur = {
  gambar: [number, number, number]
  isi: [number, number, number]
  lebarGaris: number
  putusPutus?: number[]
  gayaPoligon: string
}

function gayaFitur(fitur: Feature): GayaFitur {
  const props = (fitur.properties ?? {}) as Record<string, unknown>
  const jenis = props.feature_type as string | undefined
  if (jenis === 'batas_desa') {
    return { gambar: ABU, isi: [238, 232, 220], lebarGaris: 0.5, gayaPoligon: 'FD' }
  }
  if (jenis === undefined && props.nama_wilayah !== undefined) {
    // Layer cakupan Perumdam.
    return {
      gambar: UNGU_PERUMDAM,
      isi: [237, 233, 254],
      lebarGaris: 0.7,
      putusPutus: [3, 2],
      gayaPoligon: 'FD',
    }
  }
  if (jenis === 'pipa') {
    const diameter = typeof props.diameter_mm === 'number' ? props.diameter_mm : 50
    return {
      gambar: BIRU_PIPA,
      isi: BIRU_PIPA,
      lebarGaris: Math.min(1.6, Math.max(0.4, diameter / 75)),
      gayaPoligon: 'S',
    }
  }
  if (jenis === 'hidran_umum') {
    return { gambar: TOSKA_HU, isi: TOSKA_HU, lebarGaris: 0.4, gayaPoligon: 'FD' }
  }
  if (jenis === 'sr') {
    return { gambar: [220, 38, 38], isi: [220, 38, 38], lebarGaris: 0.3, gayaPoligon: 'FD' }
  }
  return { gambar: ORANYE, isi: ORANYE, lebarGaris: 0.4, gayaPoligon: 'FD' }
}

/** Urutan gambar: poligon wilayah dulu, pipa, lalu titik di atas. */
function urutanGambar(fitur: Feature): number {
  const jenis = (fitur.properties as { feature_type?: string } | null)?.feature_type
  if (jenis === 'batas_desa') return 0
  if (jenis === undefined) return 1
  if (jenis === 'pipa') return 2
  return 3
}

export function gambarPetaPdf(
  doc: jsPDF,
  fiturMentah: Feature[],
  kotak: KotakPeta,
  sertakanSr = false,
): { srDibuang: number; kosong: boolean } {
  const { fitur, srDibuang } = saringFiturKeluaran(fiturMentah, sertakanSr)
  doc.setFillColor(...KREM)
  doc.setDrawColor(...ABU)
  doc.setLineWidth(0.4)
  doc.rect(kotak.x, kotak.y, kotak.lebar, kotak.tinggi, 'FD')
  const proyeksi = buatProyeksi(fitur, {
    x: kotak.x + 6,
    y: kotak.y + 6,
    lebar: kotak.lebar - 12,
    tinggi: kotak.tinggi - 12,
  })
  if (proyeksi.kosong) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.setTextColor(...ABU)
    doc.text(
      'Belum ada geometri terverifikasi untuk wilayah ini.',
      kotak.x + kotak.lebar / 2,
      kotak.y + kotak.tinggi / 2,
      { align: 'center' },
    )
    return { srDibuang, kosong: true }
  }
  const terurut = [...fitur].sort((a, b) => urutanGambar(a) - urutanGambar(b))
  for (const f of terurut) {
    const gaya = gayaFitur(f)
    doc.setDrawColor(...gaya.gambar)
    doc.setFillColor(...gaya.isi)
    doc.setLineWidth(gaya.lebarGaris)
    doc.setLineDashPattern(gaya.putusPutus ?? [], 0)
    geometriKePdf(doc, f.geometry, proyeksi, gaya.gayaPoligon)
  }
  doc.setLineDashPattern([], 0)
  // Panah utara dan batang skala pendekatan.
  const utaraX = kotak.x + kotak.lebar - 10
  const utaraY = kotak.y + 8
  doc.setDrawColor(...TINTA)
  doc.setFillColor(...TINTA)
  doc.setLineWidth(0.5)
  doc.line(utaraX, utaraY + 8, utaraX, utaraY)
  doc.triangle(utaraX - 2, utaraY + 3, utaraX + 2, utaraY + 3, utaraX, utaraY - 2, 'FD')
  doc.setFontSize(9)
  doc.setTextColor(...TINTA)
  doc.text('U', utaraX, utaraY + 13, { align: 'center' })
  const skalaKm = batangSkalaKm(proyeksi.lebarKm)
  const lebarKotakDalam = kotak.lebar - 12
  const panjangSkala =
    proyeksi.lebarKm > 0 ? (skalaKm / proyeksi.lebarKm) * lebarKotakDalam : 0
  if (panjangSkala > 4) {
    const skalaX = kotak.x + 8
    const skalaY = kotak.y + kotak.tinggi - 8
    doc.setFillColor(...TINTA)
    doc.rect(skalaX, skalaY, panjangSkala / 2, 1.6, 'F')
    doc.setDrawColor(...TINTA)
    doc.rect(skalaX + panjangSkala / 2, skalaY, panjangSkala / 2, 1.6, 'S')
    doc.setFontSize(8)
    doc.text(
      `0        ${formatDesimal(skalaKm, skalaKm < 1 ? 1 : 0)} km (pendekatan)`,
      skalaX,
      skalaY - 2,
    )
  }
  return { srDibuang, kosong: false }
}

const LEGENDA: [string, [number, number, number]][] = [
  ['Batas desa', ABU],
  ['Cakupan Perumdam', UNGU_PERUMDAM],
  ['Pipa', BIRU_PIPA],
  ['Hidran umum', TOSKA_HU],
  ['Aset non-SR lain', ORANYE],
]

function legendaPdf(doc: jsPDF, x: number, y: number, sertakanSr = false): void {
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10)
  doc.setTextColor(...TINTA)
  doc.text('Legenda', x, y)
  let kursor = y + 7
  const daftar = sertakanSr
    ? [...LEGENDA, ['Titik SR (data pribadi)', [220, 38, 38]] as [string, [number, number, number]]]
    : LEGENDA
  for (const [label, warna] of daftar) {
    doc.setFillColor(...warna)
    doc.setDrawColor(...warna)
    doc.rect(x, kursor - 3, 8, 3, 'FD')
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(9)
    doc.setTextColor(...TINTA)
    doc.text(label, x + 11, kursor)
    kursor += 6
  }
}

// ---------------------------------------------------------------------------
// Profil desa/sistem A4
// ---------------------------------------------------------------------------

export function buatPdfProfil(profil: ProfilWilayah): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const lebar = 210
  const tinggi = 297
  const margin = 16
  let y = kepalaDokumen(
    doc,
    profil.judul,
    profil.publik
      ? 'Profil publik dari data terverifikasi; tanpa titik SR dan data pelanggan perorangan'
      : 'Profil internal; status verifikasi tertulis per sistem, tanpa data pelanggan perorangan',
    lebar,
    margin,
  )
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(12)
  doc.setTextColor(...TINTA)
  doc.text('Ringkasan', margin, y)
  y = tabelBaris(doc, barisRingkasanProfil(profil), margin, y + 8, 62, 110)

  const kosong = teksKosongProfil(profil)
  if (kosong) {
    y += 6
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(11)
    doc.setTextColor(...ABU)
    doc.text(doc.splitTextToSize(bersihkanTeks(kosong), lebar - margin * 2), margin, y)
  }

  for (const sistem of profil.sistem) {
    if (y > tinggi - 88) {
      doc.addPage()
      y = 20
    }
    y += 8
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(...ORANYE)
    doc.text(bersihkanTeks(sistem.nama_sistem), margin, y)
    const kinerja =
      sistem.kinerja_tahun !== null
        ? `Triwulan ${sistem.kinerja_triwulan} tahun ${sistem.kinerja_tahun}`
        : 'belum diisi'
    const neraca =
      sistem.neraca_status === null
        ? 'belum dihitung'
        : sistem.neraca_alasan.length > 0
          ? `belum cukup data: ${sistem.neraca_alasan.join('; ')}`
          : `sisa ${formatDesimal(sistem.neraca_sisa_lps)} liter/detik, potensi tambah ${formatBilangan(sistem.neraca_potensi_tambah_sr)} SR`
    y = tabelBaris(
      doc,
      [
        ['Desa / kecamatan', `${sistem.desa ?? 'belum tercatat'} / ${sistem.kecamatan ?? 'belum tercatat'}`],
        ['Kode SIMSPAM', sistem.kode_simspam ?? 'belum diisi'],
        [
          'Bentuk pengelola',
          sistem.bentuk_pengelola
            ? (LABEL_BENTUK_PENGELOLA[sistem.bentuk_pengelola] ?? sistem.bentuk_pengelola)
            : 'belum diisi',
        ],
        ['Status keaktifan', sistem.status_keaktifan ?? 'belum diisi'],
        [
          'Status verifikasi',
          LABEL_VERIFIKASI[sistem.status_verifikasi] ?? sistem.status_verifikasi,
        ],
        ['Kinerja terakhir', kinerja],
        [
          'SR mengalir / terpasang',
          `${formatBilangan(sistem.sr_mengalir)} / ${formatBilangan(sistem.sr_terpasang)}`,
        ],
        [
          'HU mengalir / terpasang',
          `${formatBilangan(sistem.hu_mengalir)} / ${formatBilangan(sistem.hu_terpasang)}`,
        ],
        ['Jiwa terlayani tercatat', formatBilangan(sistem.jiwa_terlayani)],
        [
          'Kontinuitas',
          sistem.kontinuitas_jam_per_hari === null
            ? 'belum diisi'
            : `${formatDesimal(sistem.kontinuitas_jam_per_hari, 1)} jam/hari`,
        ],
        [
          'Keberfungsian',
          `${LABEL_KEBERFUNGSIAN[sistem.status_keberfungsian] ?? sistem.status_keberfungsian}${
            sistem.persen_keberfungsian === null
              ? ''
              : ` (${formatDesimal(sistem.persen_keberfungsian, 1)}%)`
          }`,
        ],
        ['Kualitas air terakhir', sistem.kualitas_hasil ?? 'belum diuji/dicatat'],
        [
          'Debit sumber musim kemarau',
          sistem.debit_kemarau_total_lps === null
            ? 'belum diisi'
            : `${formatDesimal(sistem.debit_kemarau_total_lps)} liter/detik`,
        ],
        ['Neraca air ringkas', neraca],
      ],
      margin,
      y + 8,
      62,
      110,
    )
  }

  kakiDokumen(doc, profil.atribusi, profil.tanggal_data, lebar, tinggi, margin)
  return doc
}

// ---------------------------------------------------------------------------
// Album peta A3 dan unduhan peta
// ---------------------------------------------------------------------------

export function buatPdfAlbum(album: AlbumPeta): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a3', orientation: 'landscape' })
  const lebar = 420
  const tinggi = 297
  const margin = 14
  const y = kepalaDokumen(
    doc,
    album.judul,
    'Album peta dari data terverifikasi; titik SR hanya jumlah agregat, tanpa nama pelanggan',
    lebar,
    margin,
  )
  const kotak: KotakPeta = { x: margin, y, lebar: 300, tinggi: tinggi - y - 27 }
  gambarPetaPdf(doc, gabungFitur(album.fitur, album.perumdam), kotak, false)
  const panelX = margin + 308
  legendaPdf(doc, panelX, y + 4)
  let panelY = y + 48
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(...TINTA)
  doc.text('Ringkasan', panelX, panelY)
  panelY = tabelBaris(
    doc,
    [
      ['Sistem terverifikasi', formatBilangan(album.jumlah_sistem_terverifikasi)],
      ['Fitur tergambar', formatBilangan(album.jumlah_fitur)],
      ['Pipa', formatBilangan(album.jumlah_pipa)],
      ['Panjang pipa tercatat', `${formatDesimal(album.panjang_pipa_m / 1000)} km`],
      ['Hidran umum', formatBilangan(album.jumlah_hidran_umum)],
      ['Aset non-SR lain', formatBilangan(album.jumlah_aset_lain)],
      [
        'SR mengalir / terpasang (agregat)',
        `${formatBilangan(album.sr_mengalir)} / ${formatBilangan(album.sr_terpasang)}`,
      ],
      [
        'Wilayah Perumdam tergambar',
        formatBilangan(album.perumdam.features.length),
      ],
    ],
    panelX,
    panelY + 8,
    52,
    34,
  )
  panelY += 6
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('Keterbatasan', panelX, panelY)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...ABU)
  const catatan = [
    album.keterbatasan,
    album.terpotong
      ? 'Fitur dipotong batas album; persempit cakupan untuk rincian penuh.'
      : '',
    album.jumlah_sistem_terverifikasi === 0
      ? 'Belum ada sistem terverifikasi pada cakupan ini; peta tidak memuat data contoh.'
      : '',
  ]
    .filter(Boolean)
    .join(' ')
  doc.text(doc.splitTextToSize(bersihkanTeks(catatan), 86), panelX, panelY + 6)
  kakiDokumen(doc, album.atribusi, album.tanggal_data, lebar, tinggi, margin)
  return doc
}

export type PilihanUnduhPeta = {
  judul: string
  fitur: Feature[]
  sertakanSr: boolean
  keterangan: string
}

export function buatPdfPeta(pilihan: PilihanUnduhPeta): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' })
  const lebar = 297
  const tinggi = 210
  const margin = 12
  const y = kepalaDokumen(doc, pilihan.judul, pilihan.keterangan, lebar, margin)
  const kotak: KotakPeta = { x: margin, y, lebar: 205, tinggi: tinggi - y - 27 }
  const { srDibuang } = gambarPetaPdf(doc, pilihan.fitur, kotak, pilihan.sertakanSr)
  legendaPdf(doc, margin + 213, y + 4, pilihan.sertakanSr)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9)
  doc.setTextColor(...ABU)
  const catatan = pilihan.sertakanSr
    ? 'Unduhan internal memuat titik SR atas pilihan eksplisit pengunduh. Berkas ini memuat data pribadi pelanggan; jangan disebar ke publik.'
    : `Titik SR tidak digambar (${srDibuang} titik dibuang dari tampilan). Peta vektor skematik tanpa basemap raster.`
  doc.text(doc.splitTextToSize(bersihkanTeks(catatan), 60), margin + 213, y + 52)
  kakiDokumen(
    doc,
    'arumanis - arumanis Geographic Information System (arsgis)',
    tanggalCetak(),
    lebar,
    tinggi,
    margin,
  )
  return doc
}

// ---------------------------------------------------------------------------
// PNG peta skematik (kanvas peramban)
// ---------------------------------------------------------------------------

function jalurKanvas(
  ctx: CanvasRenderingContext2D,
  titik: Position[],
  proyeksi: ProyeksiPeta,
  tutup: boolean,
): void {
  if (titik.length < 2) return
  ctx.beginPath()
  titik.forEach((p, i) => {
    const [x, y] = proyeksi.petakan(p)
    if (i === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  })
  if (tutup) ctx.closePath()
}

function geometriKanvas(
  ctx: CanvasRenderingContext2D,
  geometri: Geometry | null,
  proyeksi: ProyeksiPeta,
  isiPoligon: boolean,
): void {
  if (!geometri) return
  switch (geometri.type) {
    case 'Point': {
      const [x, y] = proyeksi.petakan(geometri.coordinates)
      ctx.beginPath()
      ctx.arc(x, y, 5, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
      break
    }
    case 'MultiPoint':
      for (const p of geometri.coordinates)
        geometriKanvas(ctx, { type: 'Point', coordinates: p }, proyeksi, isiPoligon)
      break
    case 'LineString':
      jalurKanvas(ctx, geometri.coordinates, proyeksi, false)
      ctx.stroke()
      break
    case 'MultiLineString':
      for (const garis of geometri.coordinates) {
        jalurKanvas(ctx, garis, proyeksi, false)
        ctx.stroke()
      }
      break
    case 'Polygon':
      for (const cincin of geometri.coordinates) {
        jalurKanvas(ctx, cincin, proyeksi, true)
        if (isiPoligon) ctx.fill()
        ctx.stroke()
      }
      break
    case 'MultiPolygon':
      for (const poligon of geometri.coordinates)
        for (const cincin of poligon) {
          jalurKanvas(ctx, cincin, proyeksi, true)
          if (isiPoligon) ctx.fill()
          ctx.stroke()
        }
      break
    case 'GeometryCollection':
      for (const g of geometri.geometries) geometriKanvas(ctx, g, proyeksi, isiPoligon)
      break
  }
}

const WARNA_CSS = (rgb: [number, number, number]) =>
  `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`

/** Gambar peta skematik ke kanvas 1600x1100 dan kembalikan Blob PNG. */
export function buatPngPeta(pilihan: PilihanUnduhPeta): Promise<Blob> {
  const kanvas = document.createElement('canvas')
  kanvas.width = 1600
  kanvas.height = 1100
  const ctx = kanvas.getContext('2d')
  if (!ctx) return Promise.reject(new Error('Kanvas tidak tersedia di peramban ini'))
  ctx.fillStyle = WARNA_CSS(KREM)
  ctx.fillRect(0, 0, kanvas.width, kanvas.height)
  ctx.fillStyle = WARNA_CSS(ORANYE)
  ctx.font = 'bold 26px sans-serif'
  ctx.fillText('arsgis - Peta Vektor Skematik', 48, 52)
  ctx.fillStyle = WARNA_CSS(TINTA)
  ctx.font = 'bold 44px sans-serif'
  ctx.fillText(pilihan.judul, 48, 104)
  ctx.fillStyle = WARNA_CSS(ABU)
  ctx.font = '26px sans-serif'
  ctx.fillText(pilihan.keterangan, 48, 142)

  const { fitur } = saringFiturKeluaran(pilihan.fitur, pilihan.sertakanSr)
  const kotak: KotakPeta = { x: 48, y: 170, lebar: 1180, tinggi: 840 }
  ctx.strokeStyle = WARNA_CSS(ABU)
  ctx.lineWidth = 2
  ctx.strokeRect(kotak.x, kotak.y, kotak.lebar, kotak.tinggi)
  const proyeksi = buatProyeksi(fitur, {
    x: kotak.x + 24,
    y: kotak.y + 24,
    lebar: kotak.lebar - 48,
    tinggi: kotak.tinggi - 48,
  })
  if (proyeksi.kosong) {
    ctx.fillStyle = WARNA_CSS(ABU)
    ctx.font = '30px sans-serif'
    ctx.fillText('Belum ada geometri untuk ditampilkan.', kotak.x + 40, kotak.y + 80)
  } else {
    const terurut = [...fitur].sort((a, b) => urutanGambar(a) - urutanGambar(b))
    for (const f of terurut) {
      const gaya = gayaFitur(f)
      ctx.strokeStyle = WARNA_CSS(gaya.gambar)
      ctx.fillStyle = WARNA_CSS(gaya.isi)
      ctx.lineWidth = Math.max(2, gaya.lebarGaris * 3)
      ctx.setLineDash(gaya.putusPutus ? gaya.putusPutus.map((n) => n * 3) : [])
      geometriKanvas(ctx, f.geometry, proyeksi, gaya.gayaPoligon.includes('F'))
    }
    ctx.setLineDash([])
  }
  // Legenda dan catatan keterbatasan.
  let legendaY = 220
  ctx.fillStyle = WARNA_CSS(TINTA)
  ctx.font = 'bold 28px sans-serif'
  ctx.fillText('Legenda', 1270, legendaY)
  legendaY += 24
  const daftar = pilihan.sertakanSr
    ? [...LEGENDA, ['Titik SR (data pribadi)', [220, 38, 38]] as [string, [number, number, number]]]
    : LEGENDA
  for (const [label, warna] of daftar) {
    legendaY += 36
    ctx.fillStyle = WARNA_CSS(warna)
    ctx.fillRect(1270, legendaY - 20, 34, 14)
    ctx.fillStyle = WARNA_CSS(TINTA)
    ctx.font = '24px sans-serif'
    ctx.fillText(label, 1316, legendaY)
  }
  ctx.fillStyle = WARNA_CSS(ABU)
  ctx.font = '22px sans-serif'
  const catatan = pilihan.sertakanSr
    ? 'Memuat titik SR atas pilihan eksplisit; data pribadi, jangan disebar.'
    : 'Tanpa titik SR dan tanpa basemap raster.'
  ctx.fillText(catatan, 48, 1052)
  ctx.fillText(`Dicetak ${tanggalCetak()} - arsgis`, 48, 1082)

  return new Promise((selesai, gagal) => {
    kanvas.toBlob(
      (blob) => (blob ? selesai(blob) : gagal(new Error('PNG gagal dibuat'))),
      'image/png',
    )
  })
}

/** Unduh Blob sebagai berkas di peramban. */
export function unduhBlob(blob: Blob, namaBerkas: string): void {
  const url = URL.createObjectURL(blob)
  const tautan = document.createElement('a')
  tautan.href = url
  tautan.download = namaBerkas
  tautan.click()
  URL.revokeObjectURL(url)
}
