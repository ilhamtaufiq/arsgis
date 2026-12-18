import type { ProfilJalur } from './profilJalur'

/**
 * Ekspor gambar profil memanjang panel simulasi sebagai PNG.
 *
 * SVG ekspor disusun ulang sebagai string murni dengan atribut presentasi
 * (warna token peta ditulis langsung, bukan CSS variable dan bukan class
 * panel), supaya gambar berdiri sendiri terbaca di luar aplikasi: judul,
 * legenda, label sumbu, label node/segmen, dan keterangan keadaan hasil
 * ikut di dalam gambar. Elemen interaktif panel (sasaran hover/klik)
 * tidak ikut. Konversi ke PNG memakai Canvas + Blob bawaan browser,
 * tanpa dependensi baru, pada skala 2x dari ukuran SVG.
 */

export type KeadaanHasilGambar = 'segar' | 'basi' | 'belum'

export const LEBAR_GAMBAR_PROFIL = 1080
export const TINGGI_GAMBAR_PROFIL = 640
export const SKALA_PNG_PROFIL = 2

const WARNA = {
  latar: '#fbfaf8',
  teks: '#1f2937',
  redup: '#5b6470',
  garis: '#ddd6cb',
  aksen: '#df5e3a',
  aksenKuat: '#b8431f',
  bahaya: '#b91c1c',
}

function lolosXml(teks: string): string {
  return teks
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function fmt(n: number | null | undefined, desimal = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

function fmtJarak(m: number): string {
  return `${Math.round(m).toLocaleString('id-ID')} m`
}

export function keteranganKeadaanGambar(keadaan: KeadaanHasilGambar): string {
  if (keadaan === 'segar') {
    return 'Hasil simulasi segar: garis elevasi, head hidrolik, dan tekanan sisa mengikuti hasil simulasi terakhir.'
  }
  if (keadaan === 'basi') {
    return 'HASIL BASI - model berubah setelah simulasi terakhir; gambar ini hanya elevasi, tanpa head dan tekanan sisa.'
  }
  return 'Simulasi belum dijalankan; gambar ini hanya elevasi, tanpa head hidrolik dan tekanan sisa.'
}

/**
 * Susun SVG ekspor profil. Garis head hanya digambar untuk titik yang
 * benar-benar punya head (hasil segar); pada keadaan basi/belum pemanggil
 * menyerahkan profil tanpa tekanan, jadi tidak ada garis head yang
 * dikarang dan keterangannya tertulis di gambar.
 */
export function buatSvgProfilGambar(
  profil: Extract<ProfilJalur, { keadaan: 'ok' }>,
  opsi: { keadaan: KeadaanHasilGambar; dibuatPadaLabel?: string },
): string {
  const { titik, segmen, panjangTotalM } = profil
  const awal = titik[0]
  const akhir = titik[titik.length - 1]
  const labelNode = (t: (typeof titik)[number]) => (t.nama ? `${t.nodeId} (${t.nama})` : t.nodeId)
  const judul = `Profil memanjang ${labelNode(awal)} -> ${labelNode(akhir)}`
  const adaHead = titik.some((t) => t.headM !== null)

  const margin = { kiri: 96, kanan: 44, atas: 168, bawah: 96 }
  const lebarPlot = LEBAR_GAMBAR_PROFIL - margin.kiri - margin.kanan
  const tinggiPlot = TINGGI_GAMBAR_PROFIL - margin.atas - margin.bawah
  const nilaiY = titik.flatMap((t) => (t.headM === null ? [t.elevasiM] : [t.elevasiM, t.headM]))
  const yMinMentah = Math.min(...nilaiY)
  const yMaksMentah = Math.max(...nilaiY)
  const rentang = Math.max(yMaksMentah - yMinMentah, 1)
  const bantalan = Math.max(rentang * 0.12, 1)
  const yMin = yMinMentah - bantalan
  const yMaks = yMaksMentah + bantalan
  const x = (jarakM: number) =>
    margin.kiri + (panjangTotalM > 0 ? jarakM / panjangTotalM : 0) * lebarPlot
  const y = (nilaiM: number) =>
    margin.atas + (1 - (nilaiM - yMin) / (yMaks - yMin)) * tinggiPlot
  const n = (v: number) => v.toFixed(1)

  const garisDari = (ambil: (t: (typeof titik)[number]) => number | null) => {
    let d = ''
    let menyambung = false
    for (const t of titik) {
      const v = ambil(t)
      if (v === null) {
        menyambung = false
        continue
      }
      d += `${menyambung ? 'L' : 'M'}${n(x(t.jarakKumulatifM))},${n(y(v))} `
      menyambung = true
    }
    return d.trim()
  }

  const ticksY = [0, 1, 2, 3, 4].map((i) => yMin + ((yMaks - yMin) * i) / 4)
  const ticksX = [0, 1, 2, 3, 4].map((i) => (panjangTotalM * i) / 4)
  const jangkarTepi = (jarakM: number) =>
    jarakM <= panjangTotalM * 0.12 ? 'start' : jarakM >= panjangTotalM * 0.88 ? 'end' : 'middle'

  const bagian: string[] = []
  bagian.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LEBAR_GAMBAR_PROFIL}" height="${TINGGI_GAMBAR_PROFIL}" viewBox="0 0 ${LEBAR_GAMBAR_PROFIL} ${TINGGI_GAMBAR_PROFIL}" font-family="Inter, Arial, Helvetica, sans-serif">`,
    `<rect x="0" y="0" width="${LEBAR_GAMBAR_PROFIL}" height="${TINGGI_GAMBAR_PROFIL}" fill="${WARNA.latar}"/>`,
    `<text x="44" y="52" font-size="30" font-weight="700" fill="${WARNA.teks}">${lolosXml(judul)}</text>`,
    `<text x="44" y="84" font-size="19" fill="${WARNA.redup}">Panjang jalur ${fmtJarak(panjangTotalM)} - ${titik.length} node, ${segmen.length} segmen - titik tertinggi ${lolosXml(profil.titikTertinggi.nodeId)} ${fmt(profil.titikTertinggi.elevasiM)} m${
      profil.tekananTerendah
        ? ` - tekanan sisa terendah ${lolosXml(profil.tekananTerendah.nodeId)} ${fmt(profil.tekananTerendah.tekananM)} m`
        : ''
    }</text>`,
  )

  // Legenda garis, hanya untuk garis yang benar-benar digambar.
  let lx = 44
  const legenda: { label: string; gambar: string; lebar: number }[] = [
    {
      label: 'Elevasi node',
      gambar: `<line x1="${lx}" y1="112" x2="${lx + 44}" y2="112" stroke="${WARNA.teks}" stroke-width="4" stroke-linecap="round"/>`,
      lebar: 44 + 10 + 128,
    },
  ]
  if (adaHead) {
    legenda.push(
      {
        label: 'Head hidrolik (elevasi + tekanan)',
        gambar: '',
        lebar: 44 + 10 + 360,
      },
      { label: 'Tekanan sisa', gambar: '', lebar: 30 + 10 + 128 },
    )
  }
  legenda.forEach((item, i) => {
    if (i === 0) {
      bagian.push(item.gambar)
    } else if (item.label.startsWith('Head')) {
      bagian.push(
        `<line x1="${lx}" y1="112" x2="${lx + 44}" y2="112" stroke="${WARNA.aksenKuat}" stroke-width="4" stroke-dasharray="10 6" stroke-linecap="round"/>`,
      )
    } else {
      bagian.push(
        `<rect x="${lx}" y="103" width="30" height="18" fill="${WARNA.aksen}" opacity="0.35"/>`,
      )
    }
    bagian.push(
      `<text x="${lx + (item.label === 'Tekanan sisa' ? 40 : 54)}" y="119" font-size="19" fill="${WARNA.teks}">${lolosXml(item.label)}</text>`,
    )
    lx += item.lebar + 28
  })

  // Kisi dan label sumbu.
  for (const v of ticksY) {
    bagian.push(
      `<line x1="${margin.kiri}" x2="${LEBAR_GAMBAR_PROFIL - margin.kanan}" y1="${n(y(v))}" y2="${n(y(v))}" stroke="${WARNA.garis}" stroke-width="1.5"/>`,
      `<text x="${margin.kiri - 12}" y="${n(y(v) + 6)}" text-anchor="end" font-size="18" fill="${WARNA.redup}">${fmt(v, 0)}</text>`,
    )
  }
  for (const v of ticksX) {
    bagian.push(
      `<text x="${n(x(v))}" y="${TINGGI_GAMBAR_PROFIL - margin.bawah + 34}" text-anchor="middle" font-size="18" fill="${WARNA.redup}">${fmtJarak(v)}</text>`,
    )
  }
  bagian.push(
    `<text x="${margin.kiri}" y="${margin.atas - 18}" font-size="18" font-weight="600" fill="${WARNA.redup}">Elevasi / head (m)</text>`,
    `<text x="${LEBAR_GAMBAR_PROFIL - margin.kanan}" y="${TINGGI_GAMBAR_PROFIL - margin.bawah + 66}" text-anchor="end" font-size="18" font-weight="600" fill="${WARNA.redup}">Jarak kumulatif dari node awal</text>`,
  )

  // Tekanan sisa: jarak tegak antara elevasi dan head di tiap node.
  for (const t of titik) {
    if (t.headM === null) continue
    bagian.push(
      `<line x1="${n(x(t.jarakKumulatifM))}" x2="${n(x(t.jarakKumulatifM))}" y1="${n(y(t.elevasiM))}" y2="${n(y(t.headM))}" stroke="${WARNA.aksen}" stroke-width="8" opacity="0.35"/>`,
    )
  }

  // Label segmen di tengah tiap segmen.
  segmen.forEach((s, i) => {
    const a = titik[i]
    const b = titik[i + 1]
    const label =
      s.diameterMm !== null ? `${s.linkId} - Ø${fmt(s.diameterMm, 0)}` : `${s.linkId} - ${s.jenis}`
    bagian.push(
      `<text x="${n(x((s.jarakAwalM + s.jarakAkhirM) / 2))}" y="${n(Math.min(y(a.elevasiM), y(b.elevasiM)) + (i % 2 === 0 ? 30 : 54))}" text-anchor="middle" font-size="17" fill="${WARNA.redup}">${lolosXml(label)}</text>`,
    )
  })

  bagian.push(
    `<path d="${garisDari((t) => t.elevasiM)}" fill="none" stroke="${WARNA.teks}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>`,
  )
  if (adaHead) {
    bagian.push(
      `<path d="${garisDari((t) => t.headM)}" fill="none" stroke="${WARNA.aksenKuat}" stroke-width="4" stroke-dasharray="11 7" stroke-linejoin="round" stroke-linecap="round"/>`,
    )
  }

  titik.forEach((t, i) => {
    const tertinggi = profil.titikTertinggi.nodeId === t.nodeId
    const terendah = profil.tekananTerendah?.nodeId === t.nodeId
    if (tertinggi || terendah) {
      bagian.push(
        `<circle cx="${n(x(t.jarakKumulatifM))}" cy="${n(y(t.elevasiM))}" r="16" fill="none" stroke="${terendah ? WARNA.bahaya : WARNA.teks}" stroke-width="2.5" ${terendah ? '' : 'stroke-dasharray="5 5"'}/>`,
      )
    }
    if (t.headM !== null) {
      bagian.push(
        `<circle cx="${n(x(t.jarakKumulatifM))}" cy="${n(y(t.headM))}" r="6" fill="${WARNA.aksenKuat}"/>`,
      )
    }
    bagian.push(
      `<circle cx="${n(x(t.jarakKumulatifM))}" cy="${n(y(t.elevasiM))}" r="7.5" fill="${WARNA.latar}" stroke="${WARNA.teks}" stroke-width="4"/>`,
      `<text x="${n(x(t.jarakKumulatifM))}" y="${n(y(t.elevasiM) - (i % 2 === 0 ? 20 : 42))}" text-anchor="${jangkarTepi(t.jarakKumulatifM)}" font-size="19" font-weight="700" fill="${WARNA.teks}" stroke="${WARNA.latar}" stroke-width="5" paint-order="stroke">${lolosXml(t.nodeId)}</text>`,
    )
    if (tertinggi) {
      bagian.push(
        `<text x="${n(x(t.jarakKumulatifM))}" y="${n(y(t.elevasiM) - 66)}" text-anchor="${jangkarTepi(t.jarakKumulatifM)}" font-size="17" font-weight="700" fill="${WARNA.teks}">Tertinggi ${fmt(t.elevasiM)} m</text>`,
      )
    }
    if (terendah) {
      bagian.push(
        `<text x="${n(x(t.jarakKumulatifM))}" y="${n(y(t.elevasiM) + 78)}" text-anchor="${jangkarTepi(t.jarakKumulatifM)}" font-size="17" font-weight="700" fill="${WARNA.bahaya}">Tekanan terendah ${fmt(t.tekananM)} m</text>`,
      )
    }
  })

  bagian.push(
    `<text x="44" y="${TINGGI_GAMBAR_PROFIL - 24}" font-size="17" fill="${opsi.keadaan === 'segar' ? WARNA.redup : WARNA.aksenKuat}" ${opsi.keadaan === 'segar' ? '' : 'font-weight="700"'}>${lolosXml(keteranganKeadaanGambar(opsi.keadaan))}</text>`,
  )
  if (opsi.dibuatPadaLabel) {
    bagian.push(
      `<text x="${LEBAR_GAMBAR_PROFIL - 44}" y="52" text-anchor="end" font-size="16" fill="${WARNA.redup}">${lolosXml(opsi.dibuatPadaLabel)}</text>`,
    )
  }
  bagian.push('</svg>')
  return bagian.join('\n')
}

/**
 * Unduh SVG profil sebagai PNG skala 2x dengan latar krem tidak
 * transparan. Melempar Error berbahasa Indonesia bila konversi gagal,
 * supaya pemanggil menampilkan pesan jujur dan tidak mengunduh berkas
 * rusak.
 */
export async function unduhPngProfilGambar(svg: string, namaBerkas: string): Promise<void> {
  const urlSvg = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const gambar = new Image()
    await new Promise<void>((selesai, gagal) => {
      gambar.onload = () => selesai()
      gambar.onerror = () => gagal(new Error('Gambar profil gagal disusun dari grafik.'))
      gambar.src = urlSvg
    })
    const kanvas = document.createElement('canvas')
    kanvas.width = LEBAR_GAMBAR_PROFIL * SKALA_PNG_PROFIL
    kanvas.height = TINGGI_GAMBAR_PROFIL * SKALA_PNG_PROFIL
    const konteks = kanvas.getContext('2d')
    if (!konteks) throw new Error('Canvas tidak tersedia di browser ini.')
    konteks.fillStyle = WARNA.latar
    konteks.fillRect(0, 0, kanvas.width, kanvas.height)
    konteks.drawImage(gambar, 0, 0, kanvas.width, kanvas.height)
    const blob = await new Promise<Blob | null>((selesai) => kanvas.toBlob(selesai, 'image/png'))
    if (!blob) throw new Error('Konversi gambar profil ke PNG gagal.')
    const urlPng = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = urlPng
      a.download = namaBerkas
      a.click()
    } finally {
      URL.revokeObjectURL(urlPng)
    }
  } finally {
    URL.revokeObjectURL(urlSvg)
  }
}
