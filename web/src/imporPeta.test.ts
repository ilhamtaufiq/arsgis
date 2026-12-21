import { describe, expect, it } from 'vitest'
import { zipSync, strToU8 } from 'fflate'
import {
  ASUMSI_IMPOR_PETA_DEFAULT,
  PetaTidakValid,
  diameterDariNama,
  kategoriTitik,
  konversiPetaKeModel,
  parseBerkasPeta,
  parseGpx,
  parseKml,
  parseKmz,
} from './imporPeta'
import { KEADAAN_AWAL, buatInpEditor, reducerEditor, validasiEditor } from './editorModel'
import { jalankanEpanet } from './epanetRun'

const KML_CONTOH = `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document>
  <Folder><name>Jaringan Cisalada</name>
    <Folder><name>Transmisi</name>
      <Placemark><name>MKJCKL RV EXISTING</name>
        <Point><coordinates>107.1400,-6.8200,130</coordinates></Point></Placemark>
      <Placemark><name>PIPA INDUK 2 IN 1100 MTR</name>
        <LineString><coordinates>107.1400,-6.8200,130 107.1450,-6.8200,125 107.1500,-6.8200,120</coordinates></LineString></Placemark>
    </Folder>
    <Placemark><name>SR 1</name>
      <Point><coordinates>107.1500,-6.8200,120</coordinates></Point></Placemark>
    <Placemark><name>Valve Utama</name>
      <Point><coordinates>107.1450,-6.8200,125</coordinates></Point></Placemark>
    <Placemark><name>Area layanan</name>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>107.14,-6.82 107.15,-6.82 107.15,-6.81 107.14,-6.82</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>
    <Placemark><name>Dua ruas</name>
      <MultiGeometry>
        <LineString><coordinates>107.1500,-6.8200 107.1520,-6.8200</coordinates></LineString>
        <Point><coordinates>107.1520,-6.8200,118</coordinates></Point>
      </MultiGeometry></Placemark>
  </Folder>
  <GroundOverlay><name>peta.png</name></GroundOverlay>
</Document></kml>`

describe('parseKml', () => {
  it('membaca folder bersarang, MultiGeometry, dan mengabaikan polygon/overlay', () => {
    const p = parseKml(KML_CONTOH)
    expect(p.titik).toHaveLength(4)
    expect(p.garis).toHaveLength(2)
    expect(p.polygonDiabaikan).toBe(1)
    expect(p.lainDiabaikan).toBe(1)
    expect(p.titik[0]).toEqual({
      nama: 'MKJCKL RV EXISTING',
      koordinat: { lng: 107.14, lat: -6.82, elevasiM: 130 },
    })
    expect(p.garis[0].coords).toHaveLength(3)
  })

  it('alt 0 dianggap tidak ada elevasi', () => {
    const p = parseKml(
      '<kml><Document><Placemark><name>SR 2</name><Point><coordinates>107.14,-6.82,0</coordinates></Point></Placemark>' +
        '<Placemark><name>Garis</name><LineString><coordinates>107.14,-6.82,0 107.15,-6.82,0</coordinates></LineString></Placemark></Document></kml>',
    )
    expect(p.titik[0].koordinat.elevasiM).toBeNull()
  })

  it('menolak bukan KML dan KML tanpa jaringan dengan pesan yang bisa ditindaklanjuti', () => {
    expect(() => parseKml('<gpx></gpx>')).toThrow(PetaTidakValid)
    expect(() => parseKml('<kml><Document></Document></kml>')).toThrow(/tidak berisi titik atau garis/)
    expect(() => parseKml('<kml><Document>')).toThrow(PetaTidakValid)
  })
})

describe('parseKmz', () => {
  it('membuka doc.kml di dalam zip', () => {
    const kmz = zipSync({ 'files/ikon.png': strToU8('x'), 'doc.kml': strToU8(KML_CONTOH) })
    const p = parseKmz(kmz)
    expect(p.format).toBe('kmz')
    expect(p.garis).toHaveLength(2)
  })

  it('menolak zip tanpa .kml dan zip rusak', () => {
    expect(() => parseKmz(zipSync({ 'files/ikon.png': strToU8('x') }))).toThrow(/tidak berisi berkas .kml/)
    expect(() => parseKmz(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))).toThrow(PetaTidakValid)
  })

  it('parseBerkasPeta mengenali KMZ dari awalan zip dan menolak ekstensi asing', () => {
    const kmz = zipSync({ 'doc.kml': strToU8(KML_CONTOH) })
    expect(parseBerkasPeta('jaringan.kmz', kmz).format).toBe('kmz')
    expect(() => parseBerkasPeta('jaringan.dwg', strToU8('x'))).toThrow(/Format berkas tidak dikenal/)
    expect(() => parseBerkasPeta('kosong.kml', new Uint8Array())).toThrow(/Berkas kosong/)
  })
})

describe('parseGpx', () => {
  it('waypoint jadi titik, track jadi garis, ele jadi elevasi', () => {
    const p = parseGpx(`<?xml version="1.0"?>
<gpx version="1.1" creator="uji" xmlns="http://www.topografix.com/GPX/1/1">
  <wpt lat="-6.8200" lon="107.1400"><ele>130</ele><name>Broncaptering Cisalada</name></wpt>
  <wpt lat="-6.8200" lon="107.1500"><ele>120</ele><name>SR 1</name></wpt>
  <trk><name>Jalur pipa 1,5 IN</name><trkseg>
    <trkpt lat="-6.8200" lon="107.1400"><ele>130</ele></trkpt>
    <trkpt lat="-6.8200" lon="107.1450"><ele>125</ele></trkpt>
    <trkpt lat="-6.8200" lon="107.1500"><ele>120</ele></trkpt>
  </trkseg></trk>
</gpx>`)
    expect(p.titik).toHaveLength(2)
    expect(p.garis).toHaveLength(1)
    expect(p.garis[0].nama).toBe('Jalur pipa 1,5 IN')
    expect(p.titik[0].koordinat.elevasiM).toBe(130)

    const { model, laporan } = konversiPetaKeModel(p, ASUMSI_IMPOR_PETA_DEFAULT)
    expect(laporan.titikPerKategori.reservoir).toBe(1)
    expect(model.links[0].diameterMm).toBe(38)
    expect(model.nodes.find((n) => n.jenis === 'reservoir')?.headM).toBe(130)
  })

  it('menolak bukan GPX', () => {
    expect(() => parseGpx('<kml></kml>')).toThrow(PetaTidakValid)
  })
})

describe('klasifikasi dan diameter meniru backend', () => {
  it('kategori dari kata kunci nama', () => {
    expect(kategoriTitik('MKJCKL RV EXISTING')).toBe('reservoir')
    expect(kategoriTitik('BJKASIH BRONCAPTERING')).toBe('reservoir')
    expect(kategoriTitik('MATA AIR CIBEUREUM')).toBe('reservoir')
    expect(kategoriTitik('Sumur Bor Eksisting')).toBe('reservoir')
    expect(kategoriTitik('Menara Air Kp. Sukamaju')).toBe('tangki')
    expect(kategoriTitik('BPT 1')).toBe('tangki')
    expect(kategoriTitik('SR 40')).toBe('sr')
    expect(kategoriTitik('Kran Umum 2')).toBe('sr')
    expect(kategoriTitik('POMPA 1')).toBe('pompa')
    // Pola SB adalah sumber sumur bor, tetapi tidak mengalahkan SR/pompa.
    expect(kategoriTitik('SB 1')).toBe('reservoir')
    expect(kategoriTitik('SB-2')).toBe('reservoir')
    expect(kategoriTitik('Pompa SB 1')).toBe('pompa')
    expect(kategoriTitik('SR SB 2')).toBe('sr')
    expect(kategoriTitik('Valve Utama')).toBe('katup')
    expect(kategoriTitik('BJKASIH 10')).toBe('junction')
    expect(kategoriTitik('SRIGALA 3')).toBe('junction')
    expect(kategoriTitik('SERVIS 1')).toBe('junction')
    expect(kategoriTitik(null)).toBe('junction')
  })

  it('diameter dari pola inci', () => {
    expect(diameterDariNama('BJKASIH 1 IN 28 MTR ')).toBe(25)
    expect(diameterDariNama('BJKASIH 1,5 IN 600 MTR')).toBe(38)
    expect(diameterDariNama('BJKASIH  3 IN 12 MTR')).toBe(76)
    expect(diameterDariNama('BJKASIH 10')).toBeNull()
    expect(diameterDariNama(null)).toBeNull()
  })
})

describe('konversiPetaKeModel', () => {
  it('mengonversi contoh KML: reservoir, SR ber-demand, valve jadi junction, diameter terbaca', () => {
    const { model, laporan } = konversiPetaKeModel(parseKml(KML_CONTOH), {
      ...ASUMSI_IMPOR_PETA_DEFAULT,
      demandPerSrLps: 0.5,
    })
    expect(laporan.titikPerKategori).toMatchObject({ reservoir: 1, sr: 1, katup: 1, junction: 1 })
    expect(laporan.diameterTerbaca).toBe(1)
    expect(laporan.diameterKosong).toBe(1)
    expect(laporan.peringatan.some((p) => p.includes('polygon diabaikan'))).toBe(true)
    expect(laporan.peringatan.some((p) => p.includes('Valve Utama'))).toBe(true)

    const reservoir = model.nodes.find((n) => n.jenis === 'reservoir')
    expect(reservoir?.headM).toBe(130)
    expect(reservoir?.nama).toBe('MKJCKL RV EXISTING')
    const sr = model.nodes.find((n) => n.nama === 'SR 1')
    expect(sr?.demandLps).toBe(0.5)
    expect(sr?.elevasiM).toBe(120)
    const pipaInduk = model.links.find((l) => l.nama?.includes('PIPA INDUK'))
    expect(pipaInduk?.diameterMm).toBe(51)
    expect(pipaInduk?.dari).toBe(reservoir?.id)
    // Valve di tengah pipa induk membelahnya: total link 2 garis + 1 belahan.
    expect(model.links).toHaveLength(3)
    expect(laporan.pembelahanT).toBe(1)
    expect(validasiEditor(model).kesalahan).toEqual([])
  })

  it('snapping ujung garis dalam toleransi menggabungkan node', () => {
    const parse = parseKml(`<kml><Document>
      <Placemark><name>RV</name><Point><coordinates>107.1400,-6.8200,130</coordinates></Point></Placemark>
      <Placemark><name>Garis A 2 IN</name><LineString><coordinates>107.1400,-6.8200 107.1450,-6.8200</coordinates></LineString></Placemark>
      <Placemark><name>Garis B 1 IN</name><LineString><coordinates>107.14504,-6.8200 107.1500,-6.8200</coordinates></LineString></Placemark>
      <Placemark><name>SR 1</name><Point><coordinates>107.1500,-6.8200,120</coordinates></Point></Placemark>
    </Document></kml>`)
    // Ujung garis B berjarak sekitar 4,4 m dari ujung garis A.
    const rapat = konversiPetaKeModel(parse, { ...ASUMSI_IMPOR_PETA_DEFAULT, toleransiSnapM: 10 })
    expect(rapat.model.links).toHaveLength(2)
    expect(rapat.model.links[0].ke).toBe(rapat.model.links[1].dari)
    expect(validasiEditor(rapat.model).kesalahan).toEqual([])

    const longgar = konversiPetaKeModel(parse, { ...ASUMSI_IMPOR_PETA_DEFAULT, toleransiSnapM: 1 })
    expect(longgar.model.links[0].ke).not.toBe(longgar.model.links[1].dari)
    expect(validasiEditor(longgar.model).kesalahan.length).toBeGreaterThan(0)
  })

  it('sambungan T: ujung cabang di tengah pipa induk membelah pipa', () => {
    const parse = parseKml(`<kml><Document>
      <Placemark><name>Reservoir</name><Point><coordinates>107.1400,-6.8200,130</coordinates></Point></Placemark>
      <Placemark><name>Induk 3 IN</name><LineString><coordinates>107.1400,-6.8200 107.1500,-6.8200</coordinates></LineString></Placemark>
      <Placemark><name>Cabang 1 IN</name><LineString><coordinates>107.1450,-6.82003 107.1450,-6.8150</coordinates></LineString></Placemark>
      <Placemark><name>SR 9</name><Point><coordinates>107.1450,-6.8150,118</coordinates></Point></Placemark>
    </Document></kml>`)
    const { model, laporan } = konversiPetaKeModel(parse, ASUMSI_IMPOR_PETA_DEFAULT)
    expect(laporan.pembelahanT).toBe(1)
    expect(model.links).toHaveLength(3)
    const derajat = new Map<string, number>()
    for (const l of model.links) {
      derajat.set(l.dari, (derajat.get(l.dari) ?? 0) + 1)
      derajat.set(l.ke, (derajat.get(l.ke) ?? 0) + 1)
    }
    expect(Math.max(...derajat.values())).toBe(3)
    expect(validasiEditor(model).kesalahan).toEqual([])
  })

  it('gabung ke model existing: ID unik dan satu langkah undo', () => {
    const parse = parseKml(KML_CONTOH)
    const pertama = konversiPetaKeModel(parse, ASUMSI_IMPOR_PETA_DEFAULT).model
    const idAda = [...pertama.nodes.map((n) => n.id), ...pertama.links.map((l) => l.id)]
    const kedua = konversiPetaKeModel(parse, ASUMSI_IMPOR_PETA_DEFAULT, idAda).model
    const semuaId = [...idAda, ...kedua.nodes.map((n) => n.id), ...kedua.links.map((l) => l.id)]
    // ID node unik sesama node dan ID link unik sesama link.
    expect(new Set(pertama.nodes.concat(kedua.nodes).map((n) => n.id)).size).toBe(
      pertama.nodes.length + kedua.nodes.length,
    )
    expect(new Set(pertama.links.concat(kedua.links).map((l) => l.id)).size).toBe(
      pertama.links.length + kedua.links.length,
    )
    expect(semuaId.length).toBeGreaterThan(0)

    let k = reducerEditor(KEADAAN_AWAL, { tipe: 'gantiModel', model: pertama })
    k = reducerEditor(k, { tipe: 'tambahModel', model: kedua })
    expect(k.model.nodes).toHaveLength(pertama.nodes.length + kedua.nodes.length)
    k = reducerEditor(k, { tipe: 'undo' })
    expect(k.model).toEqual(pertama)
  })

  it('simulasi EPANET sungguhan dari model hasil impor KML', async () => {
    const { model } = konversiPetaKeModel(parseKml(KML_CONTOH), {
      ...ASUMSI_IMPOR_PETA_DEFAULT,
      demandPerSrLps: 0.5,
    })
    const inp = buatInpEditor(model, 'Impor KML uji')
    const h = await jalankanEpanet(inp, model.nodes.map((n) => n.id), model.links.map((l) => l.id))
    const sr = model.nodes.find((n) => n.nama === 'SR 1')
    const tekanan = h.nodes.get(sr?.id ?? '')?.tekananM
    // Head reservoir 130 m, elevasi SR 120 m: tekanan statis 10 m, berkurang headloss.
    expect(tekanan).not.toBeNull()
    expect(tekanan as number).toBeGreaterThan(0)
    expect(tekanan as number).toBeLessThan(10)
  })
})
