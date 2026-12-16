import { describe, expect, it } from 'vitest'
import {
  CacheCariAlamat,
  JEDA_CARI_ALAMAT_MS,
  layakCariAlamat,
  parseKoordinat,
  petakanHasilAlamat,
  urlCariAlamat,
  utm48sKeLatLng,
} from './cariLokasi'

function koordinat(teks: string) {
  const hasil = parseKoordinat(teks)
  if (hasil?.jenis !== 'koordinat') throw new Error(`bukan koordinat: ${teks} -> ${JSON.stringify(hasil)}`)
  return hasil
}

describe('parser koordinat desimal', () => {
  it('membaca lat, lng dan lat lng', () => {
    expect(koordinat('-6.817, 107.142')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('-6.817 107.142')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('lat: -6.817, lng: 107.142')).toMatchObject({ lat: -6.817, lng: 107.142 })
  })

  it('membaca koma desimal Indonesia', () => {
    expect(koordinat('-6,817 107,142')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('-6,817; 107,142')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('-6,817,107,142')).toMatchObject({ lat: -6.817, lng: 107.142 })
  })

  it('menafsir urutan tertukar dan melabelinya', () => {
    const hasil = koordinat('107.142, -6.817')
    expect(hasil).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(hasil.tafsir).toContain('bujur lalu lintang')
  })

  it('pasangan ambigu dipilih yang dekat Cianjur', () => {
    // 107 tidak valid sebagai lintang, jadi ini tertukar; pasangan kecil
    // yang keduanya valid dipilih berdasarkan kedekatan ke Cianjur.
    expect(koordinat('-6.8, 45')).toMatchObject({ lat: -6.8, lng: 45 })
  })

  it('menolak di luar rentang dan format rusak', () => {
    expect(parseKoordinat('95, 200')?.jenis).toBe('galat')
    expect(parseKoordinat('-6.817')?.jenis).toBe('galat')
    expect(parseKoordinat('1, 2, 3')?.jenis).toBe('galat')
  })

  it('alamat berangka bukan koordinat', () => {
    expect(parseKoordinat('Jalan Raya Cianjur 123')).toBeNull()
    expect(parseKoordinat('Kantor Desa Sukamaju')).toBeNull()
    expect(parseKoordinat('')).toBeNull()
  })
})

describe('parser belahan dan DMS', () => {
  it('membaca belahan Inggris dan Indonesia', () => {
    expect(koordinat('6.817 S 107.142 E')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('6,817 LS 107,142 BT')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('S 6.817 E 107.142')).toMatchObject({ lat: -6.817, lng: 107.142 })
    expect(koordinat('-6.817 S 107.142 E')).toMatchObject({ lat: -6.817, lng: 107.142 })
  })

  it('menolak tanda minus yang bertentangan dan sumbu ganda', () => {
    expect(parseKoordinat('-6.817 N 107.142 E')?.jenis).toBe('galat')
    expect(parseKoordinat('6.817 S 7.1 S')?.jenis).toBe('galat')
  })

  it('membaca DMS dan derajat-menit desimal', () => {
    const dms = koordinat(`6°49'01"S 107°08'31"E`)
    expect(dms.lat).toBeCloseTo(-6.816944, 5)
    expect(dms.lng).toBeCloseTo(107.141944, 5)
    const dm = koordinat(`6°49.02' LS 107°08.52' BT`)
    expect(dm.lat).toBeCloseTo(-6.817, 5)
    expect(dm.lng).toBeCloseTo(107.142, 5)
  })

  it('menolak menit/detik 60 ke atas', () => {
    expect(parseKoordinat(`6°61'00"S 107°08'31"E`)?.jenis).toBe('galat')
  })
})

describe('UTM zona 48S', () => {
  it('meridian tengah di khatulistiwa adalah titik asal', () => {
    const { lat, lng } = utm48sKeLatLng(500000, 10000000)
    expect(lat).toBeCloseTo(0, 8)
    expect(lng).toBeCloseTo(105, 8)
  })

  it('nilai acuan sekitar Cianjur', () => {
    // -6.817, 107.142 dalam UTM 48S adalah 736731, 9245956 (dibulatkan).
    const { lat, lng } = utm48sKeLatLng(736731, 9245956)
    expect(lat).toBeCloseTo(-6.817, 4)
    expect(lng).toBeCloseTo(107.142, 4)
  })

  it('membaca format zona dan berlabel', () => {
    const zona = koordinat('48S 736731 9245956')
    expect(zona.lat).toBeCloseTo(-6.817, 4)
    expect(zona.tafsir).toContain('UTM zona 48S')
    const berlabel = koordinat('E 736731 N 9245956')
    expect(berlabel.lng).toBeCloseTo(107.142, 4)
    expect(koordinat('UTM 48S 736731 9245956').lat).toBeCloseTo(-6.817, 4)
  })

  it('menolak UTM di luar rentang', () => {
    expect(parseKoordinat('48S 50000 9245956')?.jenis).toBe('galat')
  })
})

describe('Nominatim', () => {
  it('URL berisi viewbox Cianjur, negara, bahasa, dan batas hasil', () => {
    const url = new URL(urlCariAlamat('  Kantor Desa Sukamaju '))
    expect(url.origin + url.pathname).toBe('https://nominatim.openstreetmap.org/search')
    expect(url.searchParams.get('q')).toBe('Kantor Desa Sukamaju')
    expect(url.searchParams.get('format')).toBe('jsonv2')
    expect(url.searchParams.get('limit')).toBe('5')
    expect(url.searchParams.get('countrycodes')).toBe('id')
    expect(url.searchParams.get('accept-language')).toBe('id')
    expect(url.searchParams.get('bounded')).toBe('0')
    expect(url.searchParams.get('viewbox')).toBe('106.65,-6.30,107.50,-7.50')
  })

  it('alamat hanya dicari untuk teks cukup panjang bukan koordinat', () => {
    expect(JEDA_CARI_ALAMAT_MS).toBeGreaterThanOrEqual(600)
    expect(layakCariAlamat('Sukamaju')).toBe(true)
    expect(layakCariAlamat('Su')).toBe(false)
    expect(layakCariAlamat('-6.817, 107.142')).toBe(false)
    expect(layakCariAlamat('95, 200')).toBe(false)
  })

  it('memetakan respons menjadi label ringkas dan membuang baris rusak', () => {
    const hasil = petakanHasilAlamat([
      {
        place_id: 123,
        name: 'Kantor Desa Sukamaju',
        display_name: 'Kantor Desa Sukamaju, Sukamaju, Cianjur, Jawa Barat, Indonesia',
        lat: '-6.817',
        lon: '107.142',
        type: 'townhall',
      },
      { place_id: 124, display_name: 'Rusak', lat: 'bukan-angka', lon: '107.1' },
      { place_id: 125, display_name: 'Di luar rentang', lat: '-96', lon: '107.1' },
      'bukan objek',
    ])
    expect(hasil).toEqual([
      {
        kunci: 'alamat-123',
        label: 'Kantor Desa Sukamaju',
        sub: 'Sukamaju, Cianjur, Jawa Barat',
        lat: -6.817,
        lng: 107.142,
        sumber: 'alamat',
      },
    ])
    expect(petakanHasilAlamat({ bukan: 'array' })).toEqual([])
  })

  it('cache sesi memakai kunci ternormalisasi', () => {
    const cache = new CacheCariAlamat()
    const hasil = petakanHasilAlamat([{ place_id: 1, display_name: 'A, B', lat: '-6.8', lon: '107.1' }])
    cache.simpan('  Kantor   Desa ', hasil)
    expect(cache.ambil('kantor desa')).toEqual(hasil)
    expect(cache.ambil('lain')).toBeUndefined()
  })
})
