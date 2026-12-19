import { describe, expect, it } from 'vitest'
import {
  CacheCariAlamat,
  JEDA_CARI_ALAMAT_MS,
  cariAlamat,
  layakCariAlamat,
  parseKoordinat,
  petakanHasilAlamat,
  petakanHasilPhoton,
  urlCariAlamat,
  urutkanHasilAlamat,
  urlCariPhoton,
  utm48sKeLatLng,
  type HasilLokasi,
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
        layanan: 'nominatim',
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

const CONTOH_PHOTON = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [107.1419222, -6.8199328] },
      properties: {
        osm_id: 1111223424,
        osm_type: 'W',
        type: 'other',
        name: 'Alun-alun Cianjur',
        street: 'Jalan Siti Jenab',
        housenumber: '27',
        postcode: '43211',
        district: 'Pamoyanan',
        city: 'Cianjur',
        county: 'Kabupaten Cianjur',
        state: 'Jawa Barat',
        country: 'Indonesia',
        extent: [107.1411722, -6.8191828, 107.1426722, -6.8206828],
      },
    },
  ],
}

describe('Photon', () => {
  it('URL berisi query, batas hasil, dan bias tengah peta tanpa lang', () => {
    const url = new URL(urlCariPhoton('  Alun-alun Cianjur ', { lat: -6.9, lng: 107.2 }))
    expect(url.origin + url.pathname).toBe('https://photon.komoot.io/api/')
    expect(url.searchParams.get('q')).toBe('Alun-alun Cianjur')
    expect(url.searchParams.get('limit')).toBe('5')
    expect(url.searchParams.get('lat')).toBe('-6.90000')
    expect(url.searchParams.get('lon')).toBe('107.20000')
    // lang=id tidak didukung instansi publik komoot, jadi tidak dikirim.
    expect(url.searchParams.has('lang')).toBe(false)
    expect(url.searchParams.has('bbox')).toBe(false)
  })

  it('bias kosong atau rusak jatuh ke pusat Cianjur', () => {
    const url = new URL(urlCariPhoton('Sukamaju'))
    expect(url.searchParams.get('lat')).toBe('-6.82000')
    expect(url.searchParams.get('lon')).toBe('107.14000')
    const rusak = new URL(urlCariPhoton('Sukamaju', { lat: 999, lng: 107 }))
    expect(rusak.searchParams.get('lat')).toBe('-6.82000')
  })

  it('memetakan GeoJSON: label, alamat tersusun, extent dibalik urutannya', () => {
    const hasil = petakanHasilPhoton(CONTOH_PHOTON)
    expect(hasil).toEqual([
      {
        kunci: 'alamat-photon-W-1111223424',
        label: 'Alun-alun Cianjur',
        sub: 'Jalan Siti Jenab 27, Pamoyanan, Cianjur, Kabupaten Cianjur',
        lat: -6.8199328,
        lng: 107.1419222,
        sumber: 'alamat',
        layanan: 'photon',
        extent: [107.1411722, -6.8206828, 107.1426722, -6.8191828],
      },
    ])
  })

  it('hasil tanpa nama memakai jalan/jenisnya dan baris rusak dibuang', () => {
    const hasil = petakanHasilPhoton({
      features: [
        {
          geometry: { coordinates: [107.14, -6.82] },
          properties: { osm_id: 1, osm_type: 'W', type: 'street', street: 'Jalan Raya Cianjur', city: 'Cianjur' },
        },
        {
          geometry: { coordinates: [107.15, -6.83] },
          properties: { osm_id: 2, osm_type: 'N', type: 'locality', district: 'Sukamaju', city: 'Cianjur' },
        },
        { geometry: { coordinates: ['bukan', -6.8] }, properties: { name: 'Rusak' } },
        { geometry: { coordinates: [107.1, -96] }, properties: { name: 'Di luar rentang' } },
        { properties: { name: 'Tanpa geometri' } },
      ],
    })
    expect(hasil.map((h) => h.label)).toEqual(['Jalan Raya Cianjur', 'Sukamaju'])
    expect(hasil[0].sub).toBe('Cianjur')
  })

  it('dedupe objek OSM sama dan nama+titik sama', () => {
    const fitur = CONTOH_PHOTON.features[0]
    const hasil = petakanHasilPhoton({ features: [fitur, fitur, { ...fitur, properties: { ...fitur.properties, osm_id: 999 } }] })
    expect(hasil).toHaveLength(1)
  })

  it('respons bukan FeatureCollection adalah galat, bukan kosong', () => {
    expect(() => petakanHasilPhoton({ bukan: 'geojson' })).toThrow()
    expect(() => petakanHasilPhoton(null)).toThrow()
    expect(petakanHasilPhoton({ features: [] })).toEqual([])
  })

  it('cache membedakan bias yang jauh, menyamakan bias yang dekat', () => {
    const cache = new CacheCariAlamat()
    const hasil = petakanHasilPhoton(CONTOH_PHOTON)
    cache.simpan('Sukamaju', hasil, { lat: -6.821, lng: 107.141 })
    expect(cache.ambil('sukamaju', { lat: -6.824, lng: 107.144 })).toEqual(hasil)
    expect(cache.ambil('sukamaju', { lat: -6.3, lng: 106.8 })).toBeUndefined()
  })
})

describe('Photon utama, Nominatim cadangan', () => {
  function fetchPalsu(jawaban: Record<string, { status?: number; data?: unknown }>) {
    const panggilan: string[] = []
    const fetchFn = async (url: string) => {
      panggilan.push(url)
      const kunci = url.includes('photon.komoot.io') ? 'photon' : 'nominatim'
      const j = jawaban[kunci]
      if (!j) throw new Error('jaringan putus')
      return { ok: (j.status ?? 200) < 400, status: j.status ?? 200, json: async () => j.data }
    }
    return { fetchFn, panggilan }
  }

  const CONTOH_NOMINATIM = [
    { place_id: 7, name: 'Sukamaju', display_name: 'Sukamaju, Cianjur, Jawa Barat', lat: '-6.8', lon: '107.1' },
  ]

  it('Photon berhasil: Nominatim tidak dipanggil', async () => {
    const { fetchFn, panggilan } = fetchPalsu({ photon: { data: CONTOH_PHOTON }, nominatim: { data: CONTOH_NOMINATIM } })
    const hasil = await cariAlamat('Alun-alun Cianjur', { fetchFn })
    expect(hasil[0].layanan).toBe('photon')
    expect(panggilan).toHaveLength(1)
    expect(panggilan[0]).toContain('photon.komoot.io')
  })

  it('Photon kosong: jatuh ke Nominatim', async () => {
    const { fetchFn, panggilan } = fetchPalsu({ photon: { data: { features: [] } }, nominatim: { data: CONTOH_NOMINATIM } })
    const hasil = await cariAlamat('Sukamaju', { fetchFn })
    expect(hasil[0].layanan).toBe('nominatim')
    expect(panggilan).toHaveLength(2)
  })

  it('Photon 429/gagal/respons rusak: jatuh ke Nominatim', async () => {
    for (const photon of [{ status: 429 }, { status: 500 }, { data: { rusak: true } }]) {
      const { fetchFn } = fetchPalsu({ photon, nominatim: { data: CONTOH_NOMINATIM } })
      const hasil = await cariAlamat('Sukamaju', { fetchFn })
      expect(hasil[0].label).toBe('Sukamaju')
    }
    const jaringan = fetchPalsu({ nominatim: { data: CONTOH_NOMINATIM } })
    expect((await cariAlamat('Sukamaju', { fetchFn: jaringan.fetchFn }))[0].layanan).toBe('nominatim')
  })

  it('keduanya gagal: galat diteruskan', async () => {
    const { fetchFn } = fetchPalsu({ photon: { status: 429 }, nominatim: { status: 503 } })
    await expect(cariAlamat('Sukamaju', { fetchFn })).rejects.toThrow('HTTP 503')
  })

  it('keduanya kosong: hasil kosong, bukan galat', async () => {
    const { fetchFn } = fetchPalsu({ photon: { data: { features: [] } }, nominatim: { data: [] } })
    await expect(cariAlamat('Tidakada', { fetchFn })).resolves.toEqual([])
  })

  it('bias diteruskan ke Photon', async () => {
    const { fetchFn, panggilan } = fetchPalsu({ photon: { data: CONTOH_PHOTON } })
    await cariAlamat('Alun-alun', { bias: { lat: -6.9, lng: 107.2 }, fetchFn })
    expect(panggilan[0]).toContain('lat=-6.90000')
    expect(panggilan[0]).toContain('lon=107.20000')
  })

  it('koordinat tetap menang: tidak layak dicari sebagai alamat', () => {
    expect(layakCariAlamat('-6.817, 107.142')).toBe(false)
    expect(layakCariAlamat('48S 736731 9245956')).toBe(false)
  })
})


describe('urutan hasil alamat', () => {
  const buat = (label: string, lat: number, lng: number, sumber: HasilLokasi['sumber'] = 'alamat'): HasilLokasi => ({
    kunci: label,
    label,
    sub: '',
    lat,
    lng,
    sumber,
  })

  it('hasil di dalam Cianjur didahulukan dari luar kabupaten', () => {
    const hasil = urutkanHasilAlamat([
      buat('Kandang Sapi, Purbalingga', -7.39, 109.36),
      buat('Jalan Kandang Sapi, Cibeber', -6.95, 107.12),
      buat('Kandang Sapi, Pakualam', -7.8, 110.4),
    ])
    expect(hasil.map((h) => h.label)).toEqual([
      'Jalan Kandang Sapi, Cibeber',
      'Kandang Sapi, Purbalingga',
      'Kandang Sapi, Pakualam',
    ])
  })

  it('koordinat ketikan pengguna selalu paling depan', () => {
    const hasil = urutkanHasilAlamat([
      buat('Di Cianjur', -6.82, 107.14),
      buat('-6.900000, 107.200000', -6.9, 107.2, 'koordinat'),
    ])
    expect(hasil[0].sumber).toBe('koordinat')
  })
})
