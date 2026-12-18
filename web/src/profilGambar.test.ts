import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import { buatSvgProfilGambar, keteranganKeadaanGambar } from './profilGambar'
import { buatProfilJalur } from './profilJalur'

function node(id: string, ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis: 'junction',
    lat: -6.82,
    lng: 107.14,
    elevasiM: 700,
    demandLps: 1,
    headM: 0,
    tank: null,
    ...ubah,
  }
}

function pipa(id: string, dari: string, ke: string, panjangManualM: number): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM,
    diameterMm: 100,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
  }
}

const model: ModelEditor = {
  nodes: [
    node('R1', { jenis: 'reservoir', demandLps: 0, headM: 720, nama: 'Sumber & <utama>' }),
    node('J1', { elevasiM: 705 }),
    node('J2', { elevasiM: 695 }),
  ],
  links: [pipa('P1', 'R1', 'J1', 400), pipa('P2', 'J1', 'J2', 600)],
}

const TEKANAN = new Map<string, number | null>([
  ['R1', 0],
  ['J1', 10],
  ['J2', 20],
])

describe('buatSvgProfilGambar', () => {
  it('hasil segar: judul, legenda head, label sumbu dan node, keterangan segar', () => {
    const profil = buatProfilJalur(model, 'R1', 'J2', TEKANAN)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    const svg = buatSvgProfilGambar(profil, {
      keadaan: 'segar',
      dibuatPadaLabel: '18 Des 2026, 23.59',
    })
    expect(svg).toContain('<svg')
    expect(svg).toContain('Profil memanjang R1 (Sumber &amp; &lt;utama&gt;) -&gt; J2')
    expect(svg).toContain('Elevasi node')
    expect(svg).toContain('Head hidrolik (elevasi + tekanan)')
    expect(svg).toContain('Tekanan sisa')
    expect(svg).toContain('Elevasi / head (m)')
    expect(svg).toContain('Jarak kumulatif dari node awal')
    expect(svg).toContain('>J1<')
    expect(svg).toContain('P1 - Ø100')
    expect(svg).toContain('stroke-dasharray')
    expect(svg).toContain(keteranganKeadaanGambar('segar'))
    expect(svg).toContain('18 Des 2026, 23.59')
    // Latar krem tidak transparan dan tanpa CSS variable/class panel.
    expect(svg).toContain('fill="#fbfaf8"')
    expect(svg).not.toContain('var(--')
    expect(svg).not.toContain('class=')
  })

  it('hasil basi: hanya elevasi, tanpa legenda/garis head, keterangan tertulis', () => {
    const profil = buatProfilJalur(model, 'R1', 'J2', null)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    const svg = buatSvgProfilGambar(profil, { keadaan: 'basi' })
    expect(svg).toContain('HASIL BASI')
    expect(svg).toContain('hanya elevasi')
    expect(svg).not.toContain('Head hidrolik (elevasi + tekanan)')
    expect(svg).not.toContain('stroke-dasharray="11 7"')
    expect(svg).toContain('Elevasi node')
  })

  it('belum simulasi: hanya elevasi dengan keterangan belum dijalankan', () => {
    const profil = buatProfilJalur(model, 'R1', 'J2', null)
    if (profil.keadaan !== 'ok') throw new Error('profil harus ok')
    const svg = buatSvgProfilGambar(profil, { keadaan: 'belum' })
    expect(svg).toContain('Simulasi belum dijalankan')
    expect(svg).not.toContain('Head hidrolik (elevasi + tekanan)')
  })
})
