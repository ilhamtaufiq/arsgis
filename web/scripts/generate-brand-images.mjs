// Hasilkan PNG merek dari SVG sumber sebelum build: apple-touch-icon dari
// favicon.svg dan gambar Open Graph dari og-arsgis.svg. PNG hasil generate
// tidak disimpan di repo (lihat .gitignore), cukup SVG sumbernya.
import { readFileSync, writeFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

function render(svgPath, pngPath, width) {
  const svg = readFileSync(new URL(svgPath, import.meta.url), 'utf8')
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: width } }).render().asPng()
  writeFileSync(new URL(pngPath, import.meta.url), png)
}

render('../public/favicon.svg', '../public/apple-touch-icon.png', 180)
render('../public/og-arsgis.svg', '../public/og-arsgis.png', 1200)
