import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const indexHtml = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const robots = readFileSync(new URL('../public/robots.txt', import.meta.url), 'utf8')
const sitemap = readFileSync(new URL('../public/sitemap.xml', import.meta.url), 'utf8')

const RUTE_PRIVAT = ['/dashboard', '/peta', '/simulasi', '/pelanggan', '/impor', '/om', '/admin', '/masuk']

describe('SEO landing', () => {
  it('index.html memuat canonical, Open Graph, Twitter card, dan favicon', () => {
    expect(indexHtml).toContain('<link rel="canonical" href="https://arsgis.cianjur.space/" />')
    expect(indexHtml).toContain('property="og:image" content="https://arsgis.cianjur.space/og-arsgis.png"')
    expect(indexHtml).toContain('property="og:locale" content="id_ID"')
    expect(indexHtml).toContain('name="twitter:card" content="summary_large_image"')
    expect(indexHtml).toContain('<link rel="icon" type="image/svg+xml" href="/favicon.svg" />')
    expect(indexHtml).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />')
    expect(indexHtml).toContain('"@type": "WebApplication"')
  })

  it('identitas arsgis adalah arumanis Geographic Information System', () => {
    expect(indexHtml).toContain('<title>arsgis — arumanis Geographic Information System</title>')
    expect(indexHtml).toContain('property="og:title" content="arsgis — arumanis Geographic Information System"')
    expect(indexHtml).toContain('"alternateName": "arumanis Geographic Information System"')
    expect(indexHtml).not.toContain('WebGIS Perpipaan SPAM Kabupaten Cianjur</title>')
  })

  it('robots.txt melarang rute aplikasi privat dan mencantumkan sitemap', () => {
    for (const rute of RUTE_PRIVAT) {
      expect(robots).toContain(`Disallow: ${rute}`)
    }
    expect(robots).toContain('Sitemap: https://arsgis.cianjur.space/sitemap.xml')
  })

  it('sitemap hanya memuat landing publik', () => {
    expect(sitemap).toContain('<loc>https://arsgis.cianjur.space/</loc>')
    for (const rute of RUTE_PRIVAT) {
      expect(sitemap).not.toContain(`arsgis.cianjur.space${rute}`)
    }
  })
})
