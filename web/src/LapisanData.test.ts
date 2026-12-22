import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { LAPISAN_DATA_AWAL, LapisanData } from './LapisanData'

describe('panel Layer data', () => {
  it('tertutup secara bawaan agar tidak menghalangi peta', () => {
    const html = renderToStaticMarkup(
      createElement(LapisanData, { aktif: LAPISAN_DATA_AWAL, onUbah: () => {} }),
    )
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('Layer data')
    expect(html).not.toContain('Hillshade DEMNAS')
    expect(html).not.toContain('id="lapisan-data-isi"')
    expect(html).not.toContain('terbuka')
  })

  it('lencana jumlah aktif tetap tampil saat panel tertutup', () => {
    const html = renderToStaticMarkup(
      createElement(LapisanData, {
        aktif: { ...LAPISAN_DATA_AWAL, hillshade: true, cat: true },
        onUbah: () => {},
      }),
    )
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('2 aktif')
  })
})
