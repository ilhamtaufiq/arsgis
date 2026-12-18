import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import { HARGA_SATUAN_ASUMSI } from './estimasiBiaya'
import {
  BAGIAN_PANEL_ANAK,
  bangunLaporanSimulasi,
  type MasukanLaporan,
} from './laporanPdf'
import { buatPdfLaporan, bersihkanTeksPdf } from './laporanPdfRender'
import { AMBANG_DEFAULT, analisisRekomendasi, type RekomendasiTeruji } from './rekomendasi'

function node(id: string, jenis: NodeEditor['jenis'], ubah: Partial<NodeEditor> = {}): NodeEditor {
  return {
    id,
    jenis,
    lat: -6.82,
    lng: 107.14,
    elevasiM: 100,
    demandLps: jenis === 'junction' ? 1 : 0,
    headM: jenis === 'reservoir' ? 130 : 0,
    tank: jenis === 'tank' ? { levelAwalM: 2, levelMinM: 0.5, levelMaksM: 3, diameterM: 5 } : null,
    ...ubah,
  }
}

function pipa(id: string, dari: string, ke: string, ubah: Partial<LinkEditor> = {}): LinkEditor {
  return {
    id,
    jenis: 'pipa',
    dari,
    ke,
    vertices: [],
    panjangManualM: 1000,
    diameterMm: 50,
    kekasaranC: 130,
    status: 'buka',
    pompa: null,
    katup: null,
    ...ubah,
  }
}

const model: ModelEditor = {
  nodes: [
    node('R1', 'reservoir'),
    node('J1', 'junction', { lng: 107.15 }),
    node('J2', 'junction', { lng: 107.16 }),
  ],
  links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2')],
}

const hasil = {
  nodes: new Map([
    ['R1', { id: 'R1', tekananM: 30, demandLps: 0 }],
    ['J1', { id: 'J1', tekananM: 1.2, demandLps: 1 }],
    ['J2', { id: 'J2', tekananM: 25, demandLps: 1 }],
  ]),
  pipes: new Map([
    ['P1', { id: 'P1', debitLps: 2, kecepatanMps: 1.02 }],
    ['P2', { id: 'P2', debitLps: 1, kecepatanMps: 0.51 }],
  ]),
  laporan: 'EPANET report\nbaris kedua',
}

function masukanDasar(ubah: Partial<MasukanLaporan> = {}): MasukanLaporan {
  return {
    judul: 'Model Pamoyanan',
    asalLabel: 'Impor .inp',
    dibuatPada: new Date('2026-12-18T16:45:00.000Z'),
    model,
    pilihan: null,
    catatan: [],
    validasi: { kesalahan: [], peringatan: [] },
    deteksiElevasiOtomatis: true,
    asumsiTambahan: [],
    hasil,
    hasilBasi: false,
    analisis: analisisRekomendasi(model, hasil, AMBANG_DEFAULT),
    ambang: AMBANG_DEFAULT,
    rekomendasi: null,
    harga: HARGA_SATUAN_ASUMSI,
    umpanBalik: null,
    bagianPanel: [],
    ...ubah,
  }
}

describe('bangunLaporanSimulasi', () => {
  it('memuat semua bagian panel mengikuti urutan panel kanan', () => {
    const laporan = bangunLaporanSimulasi(masukanDasar())
    expect(laporan.bagian.map((b) => b.id)).toEqual([
      'umpan-balik',
      'properti-model',
      'catatan-pemuatan',
      ...BAGIAN_PANEL_ANAK.map((b) => b.id),
      'hasil',
      'rekomendasi',
    ])
    // Bagian panel anak yang tidak menyerahkan data berstatus eksplisit.
    for (const { id } of BAGIAN_PANEL_ANAK) {
      const bagian = laporan.bagian.find((b) => b.id === id)
      expect(bagian?.status).toContain('Belum ada data')
    }
    expect(laporan.bagian.find((b) => b.id === 'catatan-pemuatan')?.status).toContain(
      'Tidak ada catatan',
    )
    expect(laporan.bagian.find((b) => b.id === 'umpan-balik')?.status).toContain('Tidak ada')
  })

  it('memakai data bagian panel anak yang diserahkan', () => {
    const laporan = bangunLaporanSimulasi(
      masukanDasar({
        bagianPanel: [
          {
            id: 'skenario',
            judul: 'Skenario',
            status: 'Belum dijalankan: skenario belum dijalankan pada sesi ini.',
            baris: ['Preset: Jam puncak'],
            tabel: [],
          },
        ],
      }),
    )
    const skenario = laporan.bagian.find((b) => b.id === 'skenario')
    expect(skenario?.status).toContain('Belum dijalankan')
    expect(skenario?.baris).toContain('Preset: Jam puncak')
  })

  it('hasil segar: stat, tabel node/link, temuan, dan lampiran rpt masuk', () => {
    const laporan = bangunLaporanSimulasi(masukanDasar({ pilihan: { kind: 'node', id: 'J1' } }))
    const hasilBagian = laporan.bagian.find((b) => b.id === 'hasil')
    expect(hasilBagian?.peringatan).toBeUndefined()
    expect(hasilBagian?.baris.join(' ')).toContain('Tekanan terendah: 1,2 m (J1)')
    expect(hasilBagian?.tabel.map((t) => t.judul)).toEqual(['Tabel node', 'Tabel link'])
    expect(hasilBagian?.tabel[0].baris).toHaveLength(3)
    expect(hasilBagian?.tabel[1].baris[0]).toContain('50')
    expect(hasilBagian?.teksMono).toContain('EPANET report')
    expect(hasilBagian?.skema).toBe(true)
    expect(laporan.skema?.nodes.find((n) => n.id === 'J1')?.tekananM).toBe(1.2)

    const properti = laporan.bagian.find((b) => b.id === 'properti-model')
    expect(properti?.baris.join(' ')).toContain('Elemen terpilih: Junction J1')

    const rekomendasi = laporan.bagian.find((b) => b.id === 'rekomendasi')
    expect(rekomendasi?.tabel[0].judul).toContain('Temuan')
    expect(rekomendasi?.tabel[0].baris[0].join(' ')).toContain('P1')
    expect(rekomendasi?.baris.join(' ')).toContain('belum dijalankan')
    expect(rekomendasi?.baris.join(' ')).toContain('asumsi contoh')
  })

  it('hasil basi berlabel mencolok dan rekomendasi tidak dimuat', () => {
    const laporan = bangunLaporanSimulasi(
      masukanDasar({ hasilBasi: true, analisis: null, rekomendasi: null }),
    )
    const hasilBagian = laporan.bagian.find((b) => b.id === 'hasil')
    expect(hasilBagian?.judul).toContain('(basi)')
    expect(hasilBagian?.peringatan).toContain('HASIL BASI')
    expect(hasilBagian?.baris.join(' ')).toContain('(basi)')
    expect(hasilBagian?.tabel[0].judul).toContain('basi')
    // Skema tanpa warna hasil lama.
    expect(laporan.skema?.nodes.every((n) => n.tekananM === null)).toBe(true)
    const rekomendasi = laporan.bagian.find((b) => b.id === 'rekomendasi')
    expect(rekomendasi?.status).toContain('basi')
    expect(rekomendasi?.tabel).toHaveLength(0)
  })

  it('belum simulasi: hasil dan rekomendasi berstatus belum, tabel model tetap ada', () => {
    const laporan = bangunLaporanSimulasi(
      masukanDasar({ hasil: null, analisis: null, rekomendasi: null }),
    )
    const hasilBagian = laporan.bagian.find((b) => b.id === 'hasil')
    expect(hasilBagian?.status).toContain('Belum dijalankan')
    expect(hasilBagian?.tabel[0].baris).toHaveLength(3)
    expect(hasilBagian?.teksMono).toBeUndefined()
    expect(laporan.bagian.find((b) => b.id === 'rekomendasi')?.status).toContain('Belum ada data')
  })

  it('rekomendasi teruji dan varian ditolak masuk beserta estimasi', () => {
    const analisis = analisisRekomendasi(model, hasil, AMBANG_DEFAULT)
    const modelVarian: ModelEditor = {
      nodes: model.nodes,
      links: model.links.map((l) => (l.id === 'P1' ? { ...l, diameterMm: 63 } : l)),
    }
    const hasilVarian = {
      nodes: new Map([
        ['R1', { id: 'R1', tekananM: 30, demandLps: 0 }],
        ['J1', { id: 'J1', tekananM: 12, demandLps: 1 }],
        ['J2', { id: 'J2', tekananM: 26, demandLps: 1 }],
      ]),
      pipes: hasil.pipes,
    }
    const teruji: RekomendasiTeruji = {
      varian: {
        id: 'naik-P1',
        judul: 'Naikkan diameter pipa P1',
        tindakan: ['Pipa P1: diameter 50 mm → 63 mm'],
        model: modelVarian,
      },
      analisis: analisisRekomendasi(modelVarian, hasilVarian, AMBANG_DEFAULT),
      penilaian: { diterima: true, perbaikanSkor: 10, alasanTolak: null, kritisBaru: [] },
    }
    const laporan = bangunLaporanSimulasi(
      masukanDasar({
        rekomendasi: {
          daftar: [teruji],
          rincian: [
            { varian: teruji.varian, keadaan: 'diterima', analisis: teruji.analisis, penilaian: teruji.penilaian, galat: null },
            {
              varian: { id: 'head-plus-5', judul: 'Naikkan head reservoir 5 m', tindakan: ['Reservoir R1: head 130 m → 135 m'], model },
              keadaan: 'ditolak',
              analisis,
              penilaian: { diterima: false, perbaikanSkor: 0, alasanTolak: 'Skor pelanggaran tidak membaik', kritisBaru: [] },
              galat: null,
            },
          ],
          ringkasan: { total: 2, selesai: 2, diterima: 1, ditolak: 1, gagalTeknis: 0, dibatalkan: false, tanpaVarian: false },
        },
      }),
    )
    const rekomendasi = laporan.bagian.find((b) => b.id === 'rekomendasi')
    const teks = JSON.stringify(rekomendasi)
    expect(teks).toContain('Naikkan diameter pipa P1')
    expect(teks).toContain('Rp')
    expect(teks).toContain('Varian yang tidak terbukti')
    expect(teks).toContain('Skor pelanggaran tidak membaik')
    // Kolom rekomendasi pada tabel temuan terisi prediksi.
    expect(rekomendasi?.tabel[0].baris[0].join(' ')).toContain('temuan ini hilang')
  })
})

describe('buatPdfLaporan', () => {
  it('menghasilkan byte PDF valid untuk laporan lengkap dan basi', () => {
    for (const masukan of [masukanDasar(), masukanDasar({ hasilBasi: true, analisis: null })]) {
      const doc = buatPdfLaporan(bangunLaporanSimulasi(masukan))
      const bytes = new Uint8Array(doc.output('arraybuffer'))
      expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
      expect(doc.getNumberOfPages()).toBeGreaterThan(1)
    }
  })

  it('membersihkan karakter di luar WinAnsi', () => {
    expect(bersihkanTeksPdf('32 mm → 40 mm…')).toBe('32 mm -> 40 mm...')
  })
})
