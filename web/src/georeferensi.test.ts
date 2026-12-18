import { describe, expect, it } from 'vitest'
import {
  deteksiJenisKoordinat,
  pengaturanBawaan,
  terapkanGeoreferensi,
  transformasiTitik,
  ukuranGambarPikselLayar,
  validasiGambarLatar,
  validasiPengaturan,
} from './georeferensi'
import { jarakM, parseInp } from './simulasi'

function modelDenganKoordinat(koordinat: string, vertices = ''): ReturnType<typeof parseInp> {
  return parseInp(
    [
      '[TITLE]',
      'Uji',
      '[JUNCTIONS]',
      'J1 100 0.5',
      'J2 99 0.5',
      '[RESERVOIRS]',
      'R1 120',
      '[PIPES]',
      'P1 R1 J1 100 100 130 0 Open',
      'P2 J1 J2 100 100 130 0 Open',
      '[COORDINATES]',
      koordinat,
      ...(vertices ? ['[VERTICES]', vertices] : []),
      '[END]',
    ].join('\n'),
  )
}

describe('deteksi jenis koordinat impor', () => {
  it('bujur/lintang terdeteksi geografis', () => {
    const m = modelDenganKoordinat('R1 107.140 -6.820\nJ1 107.141 -6.821\nJ2 107.142 -6.822')
    expect(deteksiJenisKoordinat(m)).toBe('geografis')
  })

  it('easting/northing besar terdeteksi UTM', () => {
    const m = modelDenganKoordinat('R1 736731 9245956\nJ1 736800 9245900\nJ2 736900 9245800')
    expect(deteksiJenisKoordinat(m)).toBe('utm')
  })

  it('kanvas kecil di luar rentang lintang terdeteksi lokal', () => {
    const m = modelDenganKoordinat('R1 0 0\nJ1 100 50\nJ2 200 120')
    expect(deteksiJenisKoordinat(m)).toBe('lokal')
  })

  it('titik belok ikut menentukan deteksi', () => {
    // Node geografis tetapi titik belok UTM: campuran bukan geografis murni.
    const m = modelDenganKoordinat(
      'R1 107.140 -6.820\nJ1 107.141 -6.821\nJ2 107.142 -6.822',
      'P1 736750 9245930',
    )
    expect(deteksiJenisKoordinat(m)).toBe('lokal')
  })

  it('tanpa koordinat menghasilkan null', () => {
    const m = modelDenganKoordinat('')
    expect(deteksiJenisKoordinat(m)).toBeNull()
  })
})

describe('transformasi UTM', () => {
  it('nilai acuan Cianjur zona 48S', () => {
    // -6.817, 107.142 dalam UTM 48S adalah 736731, 9245956 (dibulatkan).
    const [lng, lat] = transformasiTitik([736731, 9245956], pengaturanBawaan('utm'), [0, 0])
    expect(lat).toBeCloseTo(-6.817, 4)
    expect(lng).toBeCloseTo(107.142, 4)
  })

  it('zona dan belahan bisa diganti: khatulistiwa zona 31N', () => {
    const p = { ...pengaturanBawaan('utm'), zonaUtm: 31, belahanUtm: 'utara' as const }
    const [lng, lat] = transformasiTitik([500000, 0], p, [0, 0])
    expect(lat).toBeCloseTo(0, 6)
    expect(lng).toBeCloseTo(3, 6)
  })

  it('node dan titik belok sama-sama dikonversi, model asal tidak berubah', () => {
    const m = modelDenganKoordinat(
      'R1 736731 9245956\nJ1 736800 9245900\nJ2 736900 9245800',
      'P1 736750 9245930',
    )
    const hasil = terapkanGeoreferensi(m, pengaturanBawaan('utm'))
    expect(hasil.koordinatGeografis).toBe(true)
    expect(hasil.nodes[2].koordinat?.[0]).toBeCloseTo(107.142, 4)
    expect(hasil.links[0].vertices).toHaveLength(1)
    expect(hasil.links[0].vertices[0][1]).toBeCloseTo(-6.817, 3)
    // Model asal tetap mentah.
    expect(m.nodes[2].koordinat).toEqual([736731, 9245956])
    // Peringatan bukan-bujur/lintang diganti catatan transformasi.
    expect(hasil.peringatan.some((w) => w.startsWith('Koordinat pada berkas bukan'))).toBe(false)
    expect(hasil.peringatan.some((w) => w.includes('UTM zona 48S'))).toBe(true)
  })
})

describe('transformasi lokal', () => {
  it('pusat layout ditempel persis ke titik acuan', () => {
    const m = modelDenganKoordinat('R1 0 0\nJ1 100 0\nJ2 50 100')
    const hasil = terapkanGeoreferensi(m, pengaturanBawaan('lokal'))
    // Pusat kotak pembatas (50, 50) bukan node; node J2 (50, 100) tepat
    // 50 satuan di utara pusat, skala 1 m/satuan.
    const j2 = hasil.nodes.find((n) => n.id === 'J2')?.koordinat as [number, number]
    expect(j2[0]).toBeCloseTo(107.14, 9)
    expect(jarakM([107.14, -6.82], j2)).toBeCloseTo(50, 4)
  })

  it('bentuk dipertahankan: jarak antar node mengikuti skala', () => {
    const m = modelDenganKoordinat('R1 0 0\nJ1 300 400\nJ2 300 0')
    const p = { ...pengaturanBawaan('lokal'), skalaMeterPerSatuan: 2 }
    const hasil = terapkanGeoreferensi(m, p)
    const k = new Map(hasil.nodes.map((n) => [n.id, n.koordinat as [number, number]]))
    // Jarak mentah R1-J1 = 500 satuan, skala 2 menjadi 1000 m.
    expect(jarakM(k.get('R1')!, k.get('J1')!)).toBeCloseTo(1000, 2)
    // Sudut siku di J2 dipertahankan (Pythagoras).
    const a = jarakM(k.get('R1')!, k.get('J2')!)
    const b = jarakM(k.get('J2')!, k.get('J1')!)
    const c = jarakM(k.get('R1')!, k.get('J1')!)
    expect(a ** 2 + b ** 2).toBeCloseTo(c ** 2, -2)
  })

  it('putaran 90 derajat searah jarum jam mengubah utara menjadi timur', () => {
    const p = { ...pengaturanBawaan('lokal'), putaranDerajat: 90 }
    const [lng, lat] = transformasiTitik([0, 100], p, [0, 0])
    expect(lat).toBeCloseTo(-6.82, 9)
    expect(lng).toBeGreaterThan(107.14)
    expect(jarakM([107.14, -6.82], [lng, lat])).toBeCloseTo(100, 4)
  })

  it('titik belok ikut transformasi lokal', () => {
    const m = modelDenganKoordinat('R1 0 0\nJ1 100 0\nJ2 200 0', 'P1 50 40')
    const hasil = terapkanGeoreferensi(m, pengaturanBawaan('lokal'))
    const v = hasil.links[0].vertices[0]
    const r1 = hasil.nodes.find((n) => n.id === 'R1')?.koordinat as [number, number]
    // Titik belok (50, 40) relatif R1 (0, 0): jarak mentah sqrt(50^2+40^2).
    expect(jarakM(r1, v)).toBeCloseTo(Math.hypot(50, 40), 3)
  })
})

describe('geografis tidak diubah', () => {
  it('koordinat dan titik belok persis sama sesudah diterapkan', () => {
    const m = modelDenganKoordinat(
      'R1 107.140123 -6.820456\nJ1 107.141 -6.821\nJ2 107.142 -6.822',
      'P1 107.1405 -6.8207',
    )
    const hasil = terapkanGeoreferensi(m, pengaturanBawaan('geografis'))
    expect(hasil.nodes.map((n) => n.koordinat)).toEqual(m.nodes.map((n) => n.koordinat))
    expect(hasil.links[0].vertices).toEqual(m.links[0].vertices)
    expect(hasil.koordinatGeografis).toBe(true)
  })

  it('peringatan presisi kasar 3 desimal tetap ada', () => {
    const m = modelDenganKoordinat('R1 107.140 -6.820\nJ1 107.141 -6.821\nJ2 107.142 -6.822')
    expect(m.peringatan.some((w) => w.includes('3 angka desimal'))).toBe(true)
    const hasil = terapkanGeoreferensi(m, pengaturanBawaan('geografis'))
    expect(hasil.peringatan.some((w) => w.includes('3 angka desimal'))).toBe(true)
  })
})

describe('validasi pengaturan', () => {
  it('geografis menolak koordinat di luar rentang', () => {
    const m = modelDenganKoordinat('R1 736731 9245956\nJ1 736800 9245900\nJ2 736900 9245800')
    expect(validasiPengaturan(m, pengaturanBawaan('geografis'))).toContain('di luar rentang')
  })

  it('UTM menolak zona di luar 1-60 dan easting di luar rentang', () => {
    const m = modelDenganKoordinat('R1 736731 9245956\nJ1 736800 9245900\nJ2 736900 9245800')
    expect(validasiPengaturan(m, { ...pengaturanBawaan('utm'), zonaUtm: 61 })).toContain('Zona UTM')
    const lokal = modelDenganKoordinat('R1 0 0\nJ1 100 50\nJ2 200 120')
    expect(validasiPengaturan(lokal, pengaturanBawaan('utm'))).toContain('di luar rentang UTM')
  })

  it('lokal menolak skala nol dan acuan di luar rentang', () => {
    const m = modelDenganKoordinat('R1 0 0\nJ1 100 50\nJ2 200 120')
    expect(
      validasiPengaturan(m, { ...pengaturanBawaan('lokal'), skalaMeterPerSatuan: 0 }),
    ).toContain('Skala')
    expect(validasiPengaturan(m, { ...pengaturanBawaan('lokal'), acuanLat: 91 })).toContain(
      'Lintang titik acuan',
    )
  })
})

describe('validasi gambar latar', () => {
  it('PNG/JPG dalam batas diterima', () => {
    expect(validasiGambarLatar('denah.png', 'image/png', 2_000_000, 3000, 2000)).toBeNull()
    expect(validasiGambarLatar('denah.jpg', 'image/jpeg', 2_000_000, 3000, 2000)).toBeNull()
  })

  it('format lain ditolak', () => {
    expect(validasiGambarLatar('denah.gif', 'image/gif', 1000, 100, 100)).toContain('PNG atau JPG')
  })

  it('berkas terlalu besar ditolak dengan pesan batas', () => {
    expect(validasiGambarLatar('denah.png', 'image/png', 11 * 1024 * 1024, 100, 100)).toContain(
      'batas 10 MB',
    )
  })

  it('dimensi terlalu besar ditolak dengan pesan batas', () => {
    expect(validasiGambarLatar('denah.png', 'image/png', 1000, 9000, 100)).toContain('8000')
  })

  it('ukuran layar mengikuti zoom dan rasio aspek', () => {
    const g = { lebarM: 1000, lebarPiksel: 2000, tinggiPiksel: 1000, pusatLat: 0 }
    const z15 = ukuranGambarPikselLayar(g, 15)
    const z16 = ukuranGambarPikselLayar(g, 16)
    expect(z16.lebar).toBeCloseTo(z15.lebar * 2, 6)
    expect(z15.tinggi).toBeCloseTo(z15.lebar / 2, 6)
  })
})
