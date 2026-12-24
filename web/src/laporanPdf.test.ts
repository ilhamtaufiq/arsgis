import { describe, expect, it } from 'vitest'
import type { LinkEditor, ModelEditor, NodeEditor } from './editorModel'
import { HARGA_SATUAN_ASUMSI } from './estimasiBiaya'
import {
  BAGIAN_PANEL_ANAK,
  bangunLaporanSimulasi,
  type MasukanLaporan,
} from './laporanPdf'
import {
  buatPdfLaporan,
  bersihkanTeksPdf,
  kolomRataKananTabel,
  labelCaptionGambar,
  labelCaptionTabel,
  susunDaftarIsi,
} from './laporanPdfRender'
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
      'profil',
      'lampiran-profil-utama',
      ...BAGIAN_PANEL_ANAK.slice(1).map((b) => b.id),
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
    expect(rekomendasi?.barisAkhir?.join(' ')).toContain('asumsi contoh')
    expect(rekomendasi?.tabel[0].lencanaKolom).toBe(0)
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
    expect(rekomendasi?.blokJudul).toContain('Rekomendasi teruji (1)')
    expect(rekomendasi?.blokRekomendasi?.[0].judul).toBe('Naikkan diameter pipa P1')
    expect(rekomendasi?.blokRekomendasi?.[0].tindakan.join(' ')).toContain('50 mm')
    expect(rekomendasi?.blokRekomendasi?.[0].perbaikan).toContain('Skor membaik')
    expect(rekomendasi?.blokRekomendasi?.[0].estimasi).toContain('Rp')
    expect(rekomendasi?.tabel.find((t) => t.judul?.includes('tidak terbukti'))?.redup).toBe(true)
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
      expect(doc.output()).toContain(
        'Dokumen ini dihasilkan oleh Arumanis hanya untuk kepentingan',
      )
    }
  })

  it('membersihkan karakter di luar WinAnsi', () => {
    expect(bersihkanTeksPdf('32 mm → 40 mm…')).toBe('32 mm -> 40 mm...')
  })
})


describe('lampiran semua profil jalur utama', () => {
  const lampiran = (masukan: MasukanLaporan) =>
    bangunLaporanSimulasi(masukan).bagian.find((b) => b.id === 'lampiran-profil-utama')

  it('hasil segar: profil sumber ke ujung masuk dengan grafik head dan tabel', () => {
    const bagian = lampiran(masukanDasar())
    expect(bagian?.judul).toContain('semua profil memanjang jalur utama')
    expect(bagian?.baris.join(' ')).toContain('memuat 1 dari 1 profil jalur utama')
    expect(bagian?.baris.join(' ')).toContain('Daftar profil lampiran: 1. Profil R1 -> J2')
    expect(bagian?.profilUtama).toHaveLength(1)
    const profil = bagian?.profilUtama?.[0]
    expect(profil?.judul).toBe('Profil R1 -> J2')
    expect(profil?.baris.join(' ')).toContain('Panjang total jalur: 2000 m')
    expect(profil?.baris.join(' ')).toContain('Tekanan sisa terendah pada jalur: J1')
    expect(profil?.grafik?.titik.map((t) => t.nodeId)).toEqual(['R1', 'J1', 'J2'])
    expect(profil?.grafik?.titik.some((t) => t.headM !== null)).toBe(true)
    expect(profil?.tabel.map((t) => t.judul)).toEqual(['Titik Profil R1 -> J2', 'Segmen Profil R1 -> J2'])
    expect(profil?.tabel[1].baris[0]).toContain('R1 -> J1')
  })

  it('profil terpilih panel yang sama tidak diduplikat di lampiran', () => {
    const bagian = lampiran(
      masukanDasar({
        bagianPanel: [
          {
            id: 'profil',
            judul: 'Profil memanjang',
            baris: [],
            tabel: [],
            profilTerpilih: { nodeIds: ['R1', 'J1', 'J2'], linkIds: ['P1', 'P2'] },
          },
        ],
      }),
    )
    expect(bagian?.baris.join(' ')).toContain('sama dengan profil terpilih di atas')
    expect(bagian?.profilUtama?.[0].grafik).toBeNull()
    expect(bagian?.profilUtama?.[0].tabel).toEqual([])
    expect(bagian?.profilUtama?.[0].baris.join(' ')).toContain('tidak diduplikat')
  })

  it('hasil basi berlabel HASIL BASI dan profil hanya elevasi', () => {
    const bagian = lampiran(masukanDasar({ hasilBasi: true, analisis: null }))
    expect(bagian?.peringatan).toContain('HASIL BASI')
    expect(bagian?.profilUtama?.[0].grafik?.titik.every((t) => t.headM === null)).toBe(true)
    expect(bagian?.profilUtama?.[0].baris.join(' ')).toContain('hanya elevasi')
    expect(bagian?.profilUtama?.[0].tabel[0].baris[1][4]).toBe('–')
  })

  it('belum simulasi: profil hanya elevasi dengan keterangan eksplisit', () => {
    const bagian = lampiran(masukanDasar({ hasil: null, analisis: null }))
    expect(bagian?.baris.join(' ')).toContain('belum dijalankan')
    expect(bagian?.profilUtama?.[0].grafik?.titik.every((t) => t.headM === null)).toBe(true)
  })

  it('tanpa reservoir dan tangki dinyatakan tidak ada sumber', () => {
    const tanpaSumber: ModelEditor = {
      nodes: [node('J1', 'junction'), node('J2', 'junction')],
      links: [pipa('P1', 'J1', 'J2')],
    }
    const bagian = lampiran(
      masukanDasar({ model: tanpaSumber, hasil: null, analisis: null }),
    )
    expect(bagian?.status).toContain('Tidak ada sumber untuk profil otomatis')
    expect(bagian?.profilUtama).toEqual([])
  })

  it('jaringan melingkar dinyatakan memakai ujung terjauh/tekanan terendah', () => {
    const melingkar: ModelEditor = {
      nodes: [
        node('R1', 'reservoir'),
        node('J1', 'junction'),
        node('J2', 'junction'),
        node('J3', 'junction'),
      ],
      links: [pipa('P1', 'R1', 'J1'), pipa('P2', 'J1', 'J2'), pipa('P3', 'J2', 'J3'), pipa('P4', 'J3', 'R1')],
    }
    const bagian = lampiran(masukanDasar({ model: melingkar }))
    expect(bagian?.baris.join(' ')).toContain('tidak punya node ujung')
    expect(bagian?.profilUtama?.length).toBeGreaterThan(0)
  })

  it('melebihi batas 20 dinyatakan jujur beserta daftar ujung yang tidak dimuat', () => {
    const nodes: NodeEditor[] = [node('R1', 'reservoir'), node('J0', 'junction')]
    const links: LinkEditor[] = [pipa('P0', 'R1', 'J0', { panjangManualM: 10 })]
    for (let i = 1; i <= 25; i++) {
      nodes.push(node(`L${i}`, 'junction'))
      links.push(pipa(`PL${i}`, 'J0', `L${i}`, { panjangManualM: i * 10 }))
    }
    const bagian = lampiran(
      masukanDasar({ model: { nodes, links }, hasil: null, analisis: null }),
    )
    expect(bagian?.profilUtama).toHaveLength(20)
    const teks = bagian?.baris.join(' ') ?? ''
    expect(teks).toContain('memuat 20 dari 25 profil')
    expect(teks).toContain('5 profil jalur utama tidak dimuat')
    expect(teks).toContain('Profil R1 -> L1')
  })

  it('byte PDF valid dengan lampiran grafik profil', () => {
    const doc = buatPdfLaporan(bangunLaporanSimulasi(masukanDasar()))
    const bytes = new Uint8Array(doc.output('arraybuffer'))
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe('%PDF-')
    expect(doc.getNumberOfPages()).toBeGreaterThan(1)
  })
})

describe('sampul, KPI, dan penyajian profesional', () => {
  it('sampul segar memuat keadaan dan angka kunci', () => {
    const laporan = bangunLaporanSimulasi(masukanDasar())
    expect(laporan.sampul.keadaan).toBe('segar')
    expect(laporan.sampul.keadaanLabel).toContain('segar')
    expect(laporan.sampul.kpi.map((k) => k.label)).toEqual([
      'Node',
      'Link',
      'Tekanan terendah',
      'Temuan kritis',
    ])
    expect(laporan.sampul.kpi[2].nilai).toContain('1,2 m')
    const hasilBagian = laporan.bagian.find((b) => b.id === 'hasil')
    expect(hasilBagian?.kpi?.map((k) => k.label)).toEqual([
      'Tekanan terendah',
      'Tekanan tertinggi',
      'Kecepatan tertinggi',
      'Temuan',
    ])
    expect(hasilBagian?.tabel[0].kolomRataKanan).toEqual([false, false, true, true, true])
  })

  it('sampul basi dan belum simulasi berlabel keadaan yang benar', () => {
    const basi = bangunLaporanSimulasi(masukanDasar({ hasilBasi: true, analisis: null }))
    expect(basi.sampul.keadaan).toBe('basi')
    expect(basi.sampul.keadaanLabel).toBe('HASIL BASI')
    expect(basi.sampul.kpi[2].keterangan).toContain('hasil basi')
    const belum = bangunLaporanSimulasi(masukanDasar({ hasil: null, analisis: null }))
    expect(belum.sampul.keadaan).toBe('belum')
    expect(belum.sampul.kpi.map((k) => k.label)).toContain('Total panjang pipa')
  })

  it('daftar isi dan caption bernomor konsisten', () => {
    const laporan = bangunLaporanSimulasi(masukanDasar())
    const halaman = laporan.bagian.map((_, i) => i + 3)
    const entri = susunDaftarIsi(laporan, halaman, 99)
    expect(entri).toHaveLength(laporan.bagian.length + 1)
    expect(entri[0]).toEqual({ label: '1. Umpan balik Terapkan terakhir', halaman: 3 })
    expect(entri[entri.length - 1].label).toContain('Catatan batasan')
    expect(entri[entri.length - 1].halaman).toBe(99)
    expect(labelCaptionTabel(3, 'Tabel node')).toBe('Tabel 3. Node')
    expect(labelCaptionTabel(4, 'Temuan (2)')).toBe('Tabel 4. Temuan (2)')
    expect(labelCaptionGambar(2, 'Skema jaringan')).toBe('Gambar 2. Skema jaringan')
    expect(
      kolomRataKananTabel({ kolom: ['Nama', 'Nilai'], baris: [['a', '1,5'], ['b', '2,5']] }),
    ).toEqual([false, true])
  })

  it('metadata PDF terisi identitas arsgis', () => {
    const doc = buatPdfLaporan(bangunLaporanSimulasi(masukanDasar()))
    const teksPdf = new TextDecoder('latin1').decode(new Uint8Array(doc.output('arraybuffer')))
    expect(teksPdf).toContain('Laporan Simulasi EPANET')
    expect(teksPdf).toContain('/Author (arsgis)')
    expect(teksPdf).toContain('/Creator (arsgis)')
    expect(teksPdf).toContain('EPANET')
    // Sampul + daftar isi + isi: minimal tiga halaman.
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(3)
  })
})
