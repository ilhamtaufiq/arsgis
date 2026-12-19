import { describe, expect, it } from 'vitest'
import {
  ATRIBUSI_ARTESIS,
  CATATAN_KONSERVASI,
  KELAS_ZONA_KONSERVASI,
  URL_ARTESIS,
  popupCat,
  popupKonservasi,
  warnaZonaKonservasi,
} from './artesis'

describe('layer ARTESIS', () => {
  it('kelas zona persis dari data, masing-masing berwarna beda', () => {
    expect(KELAS_ZONA_KONSERVASI.map((k) => k.zona)).toEqual([
      'Imbuhan',
      'Aman I',
      'Aman II',
      'Aman III',
      'Rawan',
      'Kritis',
      'Rusak',
    ])
    const warna = KELAS_ZONA_KONSERVASI.map((k) => k.warna)
    expect(new Set(warna).size).toBe(warna.length)
    expect(warnaZonaKonservasi('Rusak')).toBe('#dc2626')
    expect(warnaZonaKonservasi('kelas-asing')).toBe('#6b7280')
    expect(warnaZonaKonservasi(null)).toBe('#6b7280')
  })

  it('popup CAT menampilkan nama, luas, dan atribusi', () => {
    const isi = popupCat({ NAMOBJ: 'Cibuni', LOKASI: 'Jawa Barat', AREA: '618.247', Q1: '10', Q2: '5' })
    expect(isi).toContain('Cekungan Air Tanah Cibuni')
    expect(isi).toContain('Luas ±618,2 km²')
    expect(isi).toContain(ATRIBUSI_ARTESIS)
  })

  it('popup konservasi menampilkan kelas, CAT, dan atribusi', () => {
    const isi = popupKonservasi({ ZONA: 'Kritis', NAMA_CAT: 'Bandung-Soreang', QOPT: '25' })
    expect(isi).toContain('Zona konservasi: Kritis')
    expect(isi).toContain('Cekungan Air Tanah Bandung-Soreang')
    expect(isi).toContain(ATRIBUSI_ARTESIS)
  })

  it('atribut dari data di-escape, bukan disisipkan sebagai HTML', () => {
    expect(popupCat({ NAMOBJ: '<script>x</script>' })).not.toContain('<script>')
    expect(popupKonservasi({ ZONA: '<b>Kritis</b>' })).not.toContain('<b>Kritis</b>')
  })

  it('catatan kekosongan data konservasi Cianjur jujur', () => {
    expect(CATATAN_KONSERVASI).toContain('kosong data')
    expect(URL_ARTESIS.cat).toBe('/data/artesis-cat.geojson')
    expect(URL_ARTESIS.konservasi).toBe('/data/artesis-konservasi.geojson')
  })
})
