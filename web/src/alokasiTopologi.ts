import { coordsLink, type ModelEditor } from './editorModel'
import { jarakM } from './simulasi'
import type { PipeFeature } from './types'

/**
 * Alokasi demand dari sambungan rumah (SR) dan validasi topologi model
 * editor halaman simulasi (/simulasi).
 *
 * Modul ini murni (tanpa Leaflet/React/jaringan) supaya bisa diuji unit.
 * Alokasi hanya menghitung pratinjau; model berubah lewat terapkanAlokasi
 * setelah pengguna mengonfirmasi di panel. Validasi topologi hanya
 * melaporkan temuan dan saran, tidak pernah mengubah model otomatis.
 *
 * Sumber titik SR yang tersedia di kode existing:
 * - Muat unit SPAM mengambil fitur `sr` (hanya peran pembaca data
 *   pelanggan) dan bangunModel mengalokasikannya saat model dibangun,
 *   tetapi titik SR-nya tidak disimpan di model editor. Halaman simulasi
 *   kini menyimpan titik itu saat unit dimuat supaya alokasi bisa diulang
 *   dengan radius/asumsi lain tanpa memuat ulang unit.
 * - Lapisan referensi aset existing memuat fitur `sr` hanya di dalam bbox
 *   tampilan peta saat ini dan hanya untuk peran yang sama, jadi sifatnya
 *   sebagian: cocok untuk model gambar/impor di area yang sedang dilihat,
 *   bukan sensus SR satu unit.
 * Model impor .inp/peta dan gambar sendiri tidak membawa data SR; untuk
 * itu panel menyediakan alokasi merata yang dipilih eksplisit.
 */

export type TitikSr = { lat: number; lng: number }

/** Ambil titik SR dari fitur jaringan; fitur bukan titik dilewati. */
export function titikSrDariFitur(fitur: PipeFeature[]): TitikSr[] {
  const hasil: TitikSr[] = []
  for (const f of fitur) {
    if (f.properties.feature_type !== 'sr' || f.geometry.type !== 'Point') continue
    const [lng, lat] = f.geometry.coordinates
    if (Number.isFinite(lat) && Number.isFinite(lng)) hasil.push({ lat, lng })
  }
  return hasil
}

/**
 * Pilihan penimpaan demand saat alokasi diterapkan:
 * - `timpa`: semua junction diisi hasil hitungan, termasuk yang demand
 *   manualnya sudah diisi dan yang hasil hitungannya nol.
 * - `hanya-nol`: hanya junction yang demand-nya masih 0 yang diisi;
 *   demand manual existing tidak disentuh.
 */
export type ModeTerapkanAlokasi = 'timpa' | 'hanya-nol'

export type BarisAlokasi = {
  junctionId: string
  /** SR yang terhitung untuk junction ini; null pada alokasi merata. */
  srTerhitung: number | null
  demandLamaLps: number
  demandBaruLps: number
  /** True bila demand junction ini akan berubah saat diterapkan. */
  berubah: boolean
}

export type HasilAlokasi = {
  baris: BarisAlokasi[]
  /** SR yang masuk radius junction terdekatnya (0 pada alokasi merata). */
  srTeralokasi: number
  /** SR yang junction terdekatnya di luar radius (0 pada alokasi merata). */
  srDiLuarRadius: number
  totalLamaLps: number
  totalBaruLps: number
  jumlahBerubah: number
}

function ringkasAlokasi(
  baris: BarisAlokasi[],
  srTeralokasi: number,
  srDiLuarRadius: number,
): HasilAlokasi {
  return {
    baris,
    srTeralokasi,
    srDiLuarRadius,
    totalLamaLps: baris.reduce((s, b) => s + b.demandLamaLps, 0),
    totalBaruLps: baris.reduce((s, b) => s + b.demandBaruLps, 0),
    jumlahBerubah: baris.filter((b) => b.berubah).length,
  }
}

/**
 * Hitung demand junction dari titik SR: tiap SR ditetapkan ke junction
 * terdekatnya (tidak dobel), dan hanya ikut bila jaraknya dalam radius.
 * Demand hitungan satu junction = SR terhitung x demand per SR.
 */
export function alokasiSr(
  model: ModelEditor,
  titikSr: TitikSr[],
  radiusM: number,
  demandPerSrLps: number,
  mode: ModeTerapkanAlokasi,
): HasilAlokasi {
  const junction = model.nodes.filter((n) => n.jenis === 'junction')
  const hitung = new Map<string, number>(junction.map((n) => [n.id, 0]))
  let srTeralokasi = 0
  let srDiLuarRadius = 0
  // Saringan kasar derajat supaya SR jauh tidak dihitung haversine-nya.
  const batasLat = radiusM / 110_540
  for (const sr of titikSr) {
    let terdekatId: string | null = null
    let jarakTerdekat = Infinity
    for (const n of junction) {
      if (Math.abs(n.lat - sr.lat) > batasLat) continue
      const d = jarakM([sr.lng, sr.lat], [n.lng, n.lat])
      if (d < jarakTerdekat) {
        jarakTerdekat = d
        terdekatId = n.id
      }
    }
    if (terdekatId !== null && jarakTerdekat <= radiusM) {
      hitung.set(terdekatId, (hitung.get(terdekatId) ?? 0) + 1)
      srTeralokasi++
    } else {
      srDiLuarRadius++
    }
  }
  const baris = junction.map((n) => {
    const sr = hitung.get(n.id) ?? 0
    const hitungan = sr * demandPerSrLps
    const demandBaruLps = mode === 'timpa' || n.demandLps === 0 ? hitungan : n.demandLps
    return {
      junctionId: n.id,
      srTerhitung: sr,
      demandLamaLps: n.demandLps,
      demandBaruLps,
      berubah: demandBaruLps !== n.demandLps,
    }
  })
  return ringkasAlokasi(baris, srTeralokasi, srDiLuarRadius)
}

/**
 * Alokasi merata eksplisit bila data SR tidak tersedia: total demand
 * dibagi rata. Pada mode `hanya-nol` total dibagi rata hanya ke junction
 * yang demand-nya masih 0, supaya demand manual existing tidak disentuh
 * dan total baru tetap sama dengan total yang diminta ditambah demand
 * manual yang dipertahankan.
 */
export function alokasiMerata(
  model: ModelEditor,
  totalDemandLps: number,
  mode: ModeTerapkanAlokasi,
): HasilAlokasi {
  const junction = model.nodes.filter((n) => n.jenis === 'junction')
  const penerima =
    mode === 'timpa' ? junction : junction.filter((n) => n.demandLps === 0)
  const perJunction = penerima.length > 0 ? totalDemandLps / penerima.length : 0
  const idPenerima = new Set(penerima.map((n) => n.id))
  const baris = junction.map((n) => {
    const demandBaruLps = idPenerima.has(n.id) ? perJunction : n.demandLps
    return {
      junctionId: n.id,
      srTerhitung: null,
      demandLamaLps: n.demandLps,
      demandBaruLps,
      berubah: demandBaruLps !== n.demandLps,
    }
  })
  return ringkasAlokasi(baris, 0, 0)
}

/** Model baru dengan demand junction sesuai baris alokasi; elemen lain sama. */
export function terapkanAlokasi(model: ModelEditor, hasil: HasilAlokasi): ModelEditor {
  const baru = new Map(hasil.baris.map((b) => [b.junctionId, b.demandBaruLps]))
  return {
    ...model,
    nodes: model.nodes.map((n) =>
      baru.has(n.id) ? { ...n, demandLps: baru.get(n.id) as number } : n,
    ),
  }
}

// ---------------------------------------------------------------------------
// Validasi topologi
// ---------------------------------------------------------------------------

export type TingkatTemuan = 'parah' | 'peringatan' | 'info'

export type JenisTemuanTopologi =
  | 'komponen-tanpa-sumber'
  | 'junction-terisolasi'
  | 'sumber-terisolasi'
  | 'ujung-menggantung'
  | 'persilangan-x'
  | 'sambungan-t'
  | 'node-bertumpuk'
  | 'link-yatim'
  | 'diameter-kosong'
  | 'panjang-kosong'
  | 'elevasi-kosong'

export type TemuanTopologi = {
  /** Kunci unik temuan dalam satu hasil pemeriksaan. */
  id: string
  tingkat: TingkatTemuan
  jenis: JenisTemuanTopologi
  judul: string
  keterangan: string
  saran: string
  /** Elemen yang dipilih saat temuan diklik, bila ada. */
  elemen: { kind: 'node' | 'link'; id: string } | null
  /** Titik fokus peta saat temuan diklik, bila ada. */
  titik: { lat: number; lng: number } | null
}

/** Dua node dalam jarak ini (meter) dianggap bertumpuk di koordinat sama. */
export const TOLERANSI_BERTUMPUK_M = 0.5
/** Ujung pipa dalam jarak ini (meter) dari tengah pipa lain dianggap menyentuhnya. */
export const TOLERANSI_SAMBUNGAN_T_M = 1

type TitikMeter = { x: number; y: number }

/**
 * Proyeksi equirectangular lokal ke meter di sekitar titik acuan model;
 * cukup teliti untuk pemeriksaan geometri jaringan skala unit SPAM.
 */
function buatProyeksi(model: ModelEditor): (lat: number, lng: number) => TitikMeter {
  const lat0 = model.nodes.length
    ? model.nodes.reduce((s, n) => s + n.lat, 0) / model.nodes.length
    : 0
  const lng0 = model.nodes.length
    ? model.nodes.reduce((s, n) => s + n.lng, 0) / model.nodes.length
    : 0
  const kx = 111_320 * Math.cos((lat0 * Math.PI) / 180)
  const ky = 110_540
  return (lat, lng) => ({ x: (lng - lng0) * kx, y: (lat - lat0) * ky })
}

function jarakMeter(a: TitikMeter, b: TitikMeter): number {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

/** Jarak titik ke segmen dan posisi proyeksinya (0 di awal, 1 di akhir). */
function jarakKeSegmen(
  p: TitikMeter,
  a: TitikMeter,
  b: TitikMeter,
): { jarak: number; t: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const panjangKuadrat = dx * dx + dy * dy
  if (panjangKuadrat === 0) return { jarak: jarakMeter(p, a), t: 0 }
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / panjangKuadrat))
  return { jarak: Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy)), t }
}

/**
 * Titik potong dua segmen yang benar-benar bersilangan di bagian dalam
 * keduanya. Sentuhan di ujung segmen bukan persilangan X; itu wilayah
 * pemeriksaan sambungan T dan node bertumpuk.
 */
function titikSilang(
  a: TitikMeter,
  b: TitikMeter,
  c: TitikMeter,
  d: TitikMeter,
): TitikMeter | null {
  const r = { x: b.x - a.x, y: b.y - a.y }
  const s = { x: d.x - c.x, y: d.y - c.y }
  const penyebut = r.x * s.y - r.y * s.x
  if (penyebut === 0) return null
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / penyebut
  const u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / penyebut
  const margin = 1e-9
  if (t <= margin || t >= 1 - margin || u <= margin || u >= 1 - margin) return null
  return { x: a.x + t * r.x, y: a.y + t * r.y }
}

type Segmen = {
  linkId: string
  a: TitikMeter
  b: TitikMeter
  aLatLng: { lat: number; lng: number }
  bLatLng: { lat: number; lng: number }
  minX: number
  maksX: number
  minY: number
  maksY: number
}

const URUTAN_TINGKAT: Record<TingkatTemuan, number> = { parah: 0, peringatan: 1, info: 2 }

/**
 * Periksa topologi dan geometri model tanpa mengubahnya. Temuan
 * dikelompokkan parah, peringatan, lalu info. Pemeriksaan persilangan
 * memakai garis link apa adanya (node ujung + titik belok), jadi dua pipa
 * yang bersilangan di peta tanpa junction di titik silangnya dilaporkan
 * walaupun EPANET sendiri akan menjalankannya sebagai pipa terpisah.
 */
export function validasiTopologi(model: ModelEditor): TemuanTopologi[] {
  const temuan: TemuanTopologi[] = []
  let urut = 0
  const tambah = (t: Omit<TemuanTopologi, 'id'>) => {
    temuan.push({ ...t, id: `${t.jenis}-${urut++}` })
  }
  if (model.nodes.length === 0) return temuan

  const nodePerId = new Map(model.nodes.map((n) => [n.id, n]))
  const proyeksi = buatProyeksi(model)
  const titikNode = new Map(model.nodes.map((n) => [n.id, proyeksi(n.lat, n.lng)]))

  // --- Link yatim dan derajat node -----------------------------------------
  const derajat = new Map<string, number>(model.nodes.map((n) => [n.id, 0]))
  const tetangga = new Map<string, string[]>(model.nodes.map((n) => [n.id, []]))
  for (const l of model.links) {
    const dariAda = nodePerId.has(l.dari)
    const keAda = nodePerId.has(l.ke)
    if (!dariAda || !keAda) {
      const hilang = [!dariAda ? l.dari : null, !keAda ? l.ke : null].filter(Boolean).join(', ')
      tambah({
        tingkat: 'parah',
        jenis: 'link-yatim',
        judul: `Link ${l.id} menunjuk node yang hilang`,
        keterangan: `Node ${hilang} tidak ada di model, jadi link ini tidak bisa dijalankan EPANET.`,
        saran: 'Hapus link ini, atau buat ulang node yang hilang lalu sambungkan kembali.',
        elemen: { kind: 'link', id: l.id },
        titik: null,
      })
      continue
    }
    derajat.set(l.dari, (derajat.get(l.dari) ?? 0) + 1)
    derajat.set(l.ke, (derajat.get(l.ke) ?? 0) + 1)
    tetangga.get(l.dari)?.push(l.ke)
    tetangga.get(l.ke)?.push(l.dari)
  }

  // --- Komponen tanpa sumber dan node terisolasi ----------------------------
  const sudah = new Set<string>()
  for (const awal of model.nodes) {
    if (sudah.has(awal.id)) continue
    const komponen: string[] = []
    const antre = [awal.id]
    sudah.add(awal.id)
    while (antre.length) {
      const id = antre.pop() as string
      komponen.push(id)
      for (const t of tetangga.get(id) ?? []) {
        if (!sudah.has(t)) {
          sudah.add(t)
          antre.push(t)
        }
      }
    }
    const adaSumber = komponen.some((id) => nodePerId.get(id)?.jenis !== 'junction')
    if (komponen.length === 1) {
      const n = awal
      if (n.jenis === 'junction') {
        tambah({
          tingkat: 'peringatan',
          jenis: 'junction-terisolasi',
          judul: `Junction ${n.id} terisolasi`,
          keterangan: 'Junction ini tidak terhubung link apa pun, jadi tidak ikut aliran dan demand-nya tidak terlayani.',
          saran: 'Sambungkan dengan pipa ke jaringan, atau hapus bila hanya sisa gambar.',
          elemen: { kind: 'node', id: n.id },
          titik: { lat: n.lat, lng: n.lng },
        })
      } else {
        tambah({
          tingkat: 'peringatan',
          jenis: 'sumber-terisolasi',
          judul: `${n.jenis === 'tank' ? 'Tangki' : 'Reservoir'} ${n.id} tidak terhubung`,
          keterangan: 'Sumber ini tidak terhubung link apa pun, jadi tidak memasok jaringan.',
          saran: 'Sambungkan dengan pipa ke junction terdekat, atau hapus bila tidak dipakai.',
          elemen: { kind: 'node', id: n.id },
          titik: { lat: n.lat, lng: n.lng },
        })
      }
      continue
    }
    if (!adaSumber) {
      const contoh = komponen.slice(0, 8).join(', ')
      const sisa = komponen.length > 8 ? `, dan ${komponen.length - 8} node lain` : ''
      const pertama = nodePerId.get(komponen[0])
      tambah({
        tingkat: 'parah',
        jenis: 'komponen-tanpa-sumber',
        judul: `Komponen ${komponen.length} node tanpa sumber`,
        keterangan: `Node ${contoh}${sisa} saling terhubung tetapi tidak ada reservoir atau tangki di komponennya, jadi EPANET tidak bisa menghitung tekanannya.`,
        saran: 'Sambungkan komponen ini ke jaringan yang punya sumber, atau tambahkan reservoir/tangki di dalamnya.',
        elemen: pertama ? { kind: 'node', id: pertama.id } : null,
        titik: pertama ? { lat: pertama.lat, lng: pertama.lng } : null,
      })
    }
  }

  // --- Ujung menggantung -----------------------------------------------------
  for (const n of model.nodes) {
    if (n.jenis !== 'junction' || derajat.get(n.id) !== 1 || n.demandLps > 0) continue
    tambah({
      tingkat: 'info',
      jenis: 'ujung-menggantung',
      judul: `Ujung pipa ${n.id} demand nol`,
      keterangan:
        'Junction ini hanya punya satu link dan demand-nya 0, jadi pipa ke arahnya tidak mengalirkan air. Ini bisa memang ujung jaringan yang belum ada pelanggan.',
      saran: 'Isi demand bila ada pelanggan di ujung ini, atau biarkan bila memang ujung jaringan.',
      elemen: { kind: 'node', id: n.id },
      titik: { lat: n.lat, lng: n.lng },
    })
  }

  // --- Node bertumpuk ---------------------------------------------------------
  // Kisi 1 meter supaya pasangan yang jauh tidak dibandingkan satu-satu.
  const kisi = new Map<string, string[]>()
  for (const n of model.nodes) {
    const p = titikNode.get(n.id) as TitikMeter
    const kunci = `${Math.floor(p.x)},${Math.floor(p.y)}`
    kisi.set(kunci, [...(kisi.get(kunci) ?? []), n.id])
  }
  const pasanganBertumpuk = new Set<string>()
  for (const n of model.nodes) {
    const p = titikNode.get(n.id) as TitikMeter
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const kunci = `${Math.floor(p.x) + dx},${Math.floor(p.y) + dy}`
        for (const idLain of kisi.get(kunci) ?? []) {
          if (idLain <= n.id) continue
          const pasangan = `${n.id}|${idLain}`
          if (pasanganBertumpuk.has(pasangan)) continue
          const q = titikNode.get(idLain) as TitikMeter
          if (jarakMeter(p, q) > TOLERANSI_BERTUMPUK_M) continue
          pasanganBertumpuk.add(pasangan)
          tambah({
            tingkat: 'peringatan',
            jenis: 'node-bertumpuk',
            judul: `Node ${n.id} dan ${idLain} bertumpuk`,
            keterangan: `Kedua node berada di koordinat yang sama (jarak di bawah ${String(TOLERANSI_BERTUMPUK_M).replace('.', ',')} m) tetapi tetap dua node terpisah; aliran hanya berpindah bila ada link yang menghubungkannya.`,
            saran: 'Bila maksudnya satu titik sambungan, hapus salah satu dan sambungkan link-nya ke node yang dipertahankan.',
            elemen: { kind: 'node', id: n.id },
            titik: { lat: n.lat, lng: n.lng },
          })
        }
      }
    }
  }

  // --- Segmen link untuk persilangan X dan sambungan T -----------------------
  const segmen: Segmen[] = []
  const segmenPerLink = new Map<string, Segmen[]>()
  for (const l of model.links) {
    if (!nodePerId.has(l.dari) || !nodePerId.has(l.ke)) continue
    const coords = coordsLink(model, l)
    const daftar: Segmen[] = []
    for (let i = 1; i < coords.length; i++) {
      const [lngA, latA] = coords[i - 1]
      const [lngB, latB] = coords[i]
      const a = proyeksi(latA, lngA)
      const b = proyeksi(latB, lngB)
      const s: Segmen = {
        linkId: l.id,
        a,
        b,
        aLatLng: { lat: latA, lng: lngA },
        bLatLng: { lat: latB, lng: lngB },
        minX: Math.min(a.x, b.x),
        maksX: Math.max(a.x, b.x),
        minY: Math.min(a.y, b.y),
        maksY: Math.max(a.y, b.y),
      }
      daftar.push(s)
      segmen.push(s)
    }
    segmenPerLink.set(l.id, daftar)
  }
  const nodeDiTitik = (p: TitikMeter): boolean =>
    model.nodes.some((n) => jarakMeter(titikNode.get(n.id) as TitikMeter, p) <= TOLERANSI_SAMBUNGAN_T_M)

  // Persilangan X: dua link berbeda bersilangan tanpa junction di titiknya.
  const pasanganX = new Set<string>()
  for (let i = 0; i < segmen.length; i++) {
    for (let j = i + 1; j < segmen.length; j++) {
      const s = segmen[i]
      const t = segmen[j]
      if (s.linkId === t.linkId) continue
      const pasangan = s.linkId < t.linkId ? `${s.linkId}|${t.linkId}` : `${t.linkId}|${s.linkId}`
      if (pasanganX.has(pasangan)) continue
      if (s.maksX < t.minX || t.maksX < s.minX || s.maksY < t.minY || t.maksY < s.minY) continue
      const silang = titikSilang(s.a, s.b, t.a, t.b)
      if (!silang || nodeDiTitik(silang)) continue
      pasanganX.add(pasangan)
      // Kembalikan titik silang ke lat/lng dengan interpolasi segmen pertama.
      const panjang = jarakMeter(s.a, s.b)
      const rasio = panjang > 0 ? jarakMeter(s.a, silang) / panjang : 0
      const titik = {
        lat: s.aLatLng.lat + rasio * (s.bLatLng.lat - s.aLatLng.lat),
        lng: s.aLatLng.lng + rasio * (s.bLatLng.lng - s.aLatLng.lng),
      }
      tambah({
        tingkat: 'peringatan',
        jenis: 'persilangan-x',
        judul: `Pipa ${s.linkId} dan ${t.linkId} bersilangan tanpa junction`,
        keterangan:
          'Kedua garis bersilangan di peta tetapi tidak ada junction di titik silangnya, jadi di model keduanya tidak terhubung dan air tidak berpindah di titik itu.',
        saran: 'Bila di lapangan keduanya tersambung, buat junction di titik silang dan belah kedua pipa ke junction itu. Bila memang melintas tanpa sambungan, temuan ini boleh diabaikan.',
        elemen: { kind: 'link', id: s.linkId },
        titik,
      })
    }
  }

  // Sambungan T: ujung satu link menyentuh tengah link lain tanpa junction.
  for (const l of model.links) {
    for (const ujungId of [l.dari, l.ke]) {
      const ujung = nodePerId.get(ujungId)
      if (!ujung) continue
      const p = titikNode.get(ujungId) as TitikMeter
      for (const s of segmen) {
        if (s.linkId === l.id) continue
        const linkLain = model.links.find((x) => x.id === s.linkId)
        if (!linkLain || linkLain.dari === ujungId || linkLain.ke === ujungId) continue
        if (
          p.x < s.minX - TOLERANSI_SAMBUNGAN_T_M ||
          p.x > s.maksX + TOLERANSI_SAMBUNGAN_T_M ||
          p.y < s.minY - TOLERANSI_SAMBUNGAN_T_M ||
          p.y > s.maksY + TOLERANSI_SAMBUNGAN_T_M
        ) {
          continue
        }
        const { jarak, t } = jarakKeSegmen(p, s.a, s.b)
        if (jarak > TOLERANSI_SAMBUNGAN_T_M) continue
        // Menyentuh tepat di ujung link lain adalah node bertumpuk, bukan T.
        if (jarakMeter(p, s.a) <= TOLERANSI_SAMBUNGAN_T_M && t < 0.5) continue
        if (jarakMeter(p, s.b) <= TOLERANSI_SAMBUNGAN_T_M && t > 0.5) continue
        tambah({
          tingkat: 'peringatan',
          jenis: 'sambungan-t',
          judul: `Ujung ${ujungId} menyentuh tengah ${s.linkId} tanpa junction`,
          keterangan: `Node ${ujungId} (ujung ${l.id}) berada pada garis ${s.linkId}, tetapi ${s.linkId} tidak dibelah ke node itu, jadi di model keduanya tidak terhubung.`,
          saran: `Belah ${s.linkId} menjadi dua link yang bertemu di ${ujungId}, atau geser ${ujungId} menjauh bila sentuhannya tidak disengaja.`,
          elemen: { kind: 'node', id: ujungId },
          titik: { lat: ujung.lat, lng: ujung.lng },
        })
        break
      }
    }
  }

  // --- Diameter, panjang, elevasi kosong atau nol ----------------------------
  for (const l of model.links) {
    const dari = nodePerId.get(l.dari)
    const titik = dari ? { lat: dari.lat, lng: dari.lng } : null
    if (l.jenis !== 'pompa' && !(l.diameterMm > 0)) {
      tambah({
        tingkat: 'parah',
        jenis: 'diameter-kosong',
        judul: `${l.jenis === 'katup' ? 'Katup' : 'Pipa'} ${l.id} diameternya kosong atau nol`,
        keterangan: 'EPANET butuh diameter lebih dari 0 mm untuk menghitung kehilangan head.',
        saran: 'Isi diameter nominal pipa ini pada panel properti link.',
        elemen: { kind: 'link', id: l.id },
        titik,
      })
    }
    const panjangManualTidakValid = l.panjangManualM !== null && !(l.panjangManualM > 0)
    const panjangGeometriNol =
      dari !== undefined &&
      nodePerId.has(l.ke) &&
      coordsLink(model, l).every(
        ([lng, lat]) => Math.abs(lat - dari.lat) < 1e-9 && Math.abs(lng - dari.lng) < 1e-9,
      )
    if (panjangManualTidakValid || panjangGeometriNol) {
      tambah({
        tingkat: 'parah',
        jenis: 'panjang-kosong',
        judul: `Link ${l.id} panjangnya kosong atau nol`,
        keterangan: panjangManualTidakValid
          ? 'Panjang manual link ini 0 atau negatif.'
          : 'Kedua ujung link ini berada di koordinat yang sama, jadi panjang geometrinya nol.',
        saran: 'Isi panjang manual yang benar, kosongkan panjang manual agar dihitung dari geometri, atau geser salah satu ujungnya.',
        elemen: { kind: 'link', id: l.id },
        titik,
      })
    }
  }
  for (const n of model.nodes) {
    if (n.jenis === 'junction' && n.elevasiM === 0) {
      tambah({
        tingkat: 'info',
        jenis: 'elevasi-kosong',
        judul: `Junction ${n.id} elevasinya 0 m`,
        keterangan:
          'Elevasi 0 m biasanya berarti belum diisi; tekanan di junction ini akan terhitung terhadap datum 0, bukan elevasi tanahnya.',
        saran: 'Isi elevasi manual atau pakai deteksi elevasi DEM pada panel properti node.',
        elemen: { kind: 'node', id: n.id },
        titik: { lat: n.lat, lng: n.lng },
      })
    }
    if (n.jenis === 'reservoir' && !(n.headM > 0)) {
      tambah({
        tingkat: 'peringatan',
        jenis: 'elevasi-kosong',
        judul: `Reservoir ${n.id} head-nya kosong atau nol`,
        keterangan: 'Head reservoir 0 m membuat tekanan seluruh jaringan terhitung dari datum 0.',
        saran: 'Isi head reservoir sesuai elevasi muka air sumber.',
        elemen: { kind: 'node', id: n.id },
        titik: { lat: n.lat, lng: n.lng },
      })
    }
    if (n.jenis === 'tank' && n.tank && !(n.tank.diameterM > 0)) {
      tambah({
        tingkat: 'parah',
        jenis: 'diameter-kosong',
        judul: `Tangki ${n.id} diameternya kosong atau nol`,
        keterangan: 'EPANET butuh diameter tangki lebih dari 0 m.',
        saran: 'Isi diameter tangki pada panel properti node.',
        elemen: { kind: 'node', id: n.id },
        titik: { lat: n.lat, lng: n.lng },
      })
    }
  }

  return temuan.sort((a, b) => URUTAN_TINGKAT[a.tingkat] - URUTAN_TINGKAT[b.tingkat])
}
