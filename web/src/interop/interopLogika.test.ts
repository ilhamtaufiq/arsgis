import { describe, expect, it } from 'vitest'
import { urlEksporSimamad, URL_EKSPOR_GEOPACKAGE, type MetadataLayer } from './interopApi'
import {
  isianDariMetadata,
  labelPublik,
  TAUTAN_LAYANAN_PUBLIK,
  validasiMetadata,
} from './interopLogika'

const metadata = (publik: boolean): MetadataLayer => ({
  kode: 'pipa',
  judul: 'Jaringan pipa SPAM',
  keterangan: null,
  sumber: 'Data terverifikasi arsgis',
  penanggung_jawab: 'Bidang AMS',
  lisensi: 'Mengikuti kewenangan instansi terkait',
  atribusi: 'arumanis',
  publik,
  diperbarui_oleh: 'admin',
  diperbarui_pada: '2026-12-22 11:32',
})

describe('url ekspor interoperabilitas', () => {
  it('ekspor SIMAMAD resmi dan internal berbeda parameternya', () => {
    expect(urlEksporSimamad('csv', true)).toBe('/api/v1/interop/ekspor-simamad?format=csv&resmi=1')
    expect(urlEksporSimamad('xlsx', false)).toBe('/api/v1/interop/ekspor-simamad?format=xlsx')
    expect(URL_EKSPOR_GEOPACKAGE).toBe('/api/v1/interop/ekspor-geopackage')
  })

  it('tautan layanan publik tidak menunjuk layer SR', () => {
    for (const tautan of TAUTAN_LAYANAN_PUBLIK) {
      expect(tautan.href).not.toContain('typeName=arsgis:sr')
      expect(tautan.href).not.toContain('/collections/sr')
    }
    expect(TAUTAN_LAYANAN_PUBLIK.map((t) => t.href)).toContain('/api/v1/publik/agregat')
    expect(TAUTAN_LAYANAN_PUBLIK.map((t) => t.href)).toContain('/api/v1/ogc')
  })
})

describe('metadata layer', () => {
  it('label publik dan internal', () => {
    expect(labelPublik(metadata(true))).toBe('Publik (tanpa login)')
    expect(labelPublik(metadata(false))).toBe('Internal (login)')
  })

  it('validasi mewajibkan judul, sumber, penanggung jawab, lisensi, atribusi', () => {
    const lengkap = isianDariMetadata(metadata(true))
    expect(validasiMetadata(lengkap)).toBeNull()
    expect(validasiMetadata({ ...lengkap, sumber: '  ' })).toContain('Sumber')
    expect(validasiMetadata({ ...lengkap, lisensi: null })).toContain('Lisensi')
    // Keterangan boleh kosong.
    expect(validasiMetadata({ ...lengkap, keterangan: null })).toBeNull()
  })
})
