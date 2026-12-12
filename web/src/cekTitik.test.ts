import { describe, expect, it } from 'vitest'
import { formatKoordinat, labelStatusCek } from './cekTitik'

describe('labelStatusCek', () => {
  it('tidak mengklaim terlayani dari jarak saja', () => {
    for (const status of ['dekat_jaringan', 'jauh_dari_jaringan', 'belum_ada_jaringan_desa', 'di_luar_wilayah'] as const) {
      const { judul, keterangan } = labelStatusCek(status)
      expect(judul.toLowerCase()).not.toContain('terlayani')
      expect(keterangan.toLowerCase()).not.toContain('terlayani')
    }
  })

  it('membedakan belum terpetakan dari jauh', () => {
    expect(labelStatusCek('belum_ada_jaringan_desa').judul).toContain('Belum ada jaringan terpetakan')
    expect(labelStatusCek('jauh_dari_jaringan').judul).toContain('Jauh')
  })
})

describe('formatKoordinat', () => {
  it('enam desimal lat, lng', () => {
    expect(formatKoordinat(-6.8201234, 107.1409876)).toBe('-6.820123, 107.140988')
  })
})
