import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  ArrowLeft,
  Building2,
  ChevronDown,
  CircleDot,
  Download,
  Fan,
  FilePlus2,
  FileText,
  FlaskConical,
  FolderOpen,
  ImagePlus,
  LocateFixed,
  Lightbulb,
  Map as MapIcon,
  Mountain,
  MousePointer2,
  Play,
  Redo2,
  Route,
  Save,
  SlidersHorizontal,
  Square,
  Trash2,
  Triangle,
  Undo2,
  Upload,
  X,
} from 'lucide-react'
import { canSeeCustomerData, fetchFeatures, fetchMe, fetchNetworks } from './api'
import { fetchDesaGeo, gayaPoligonDesa, type DesaProps } from './cakupanApi'
import {
  PUSAT_AWAL_PETA,
  ZOOM_AWAL_PETA,
  ZOOM_MAKS_PETA,
  bacaLapisanReferensi,
  bboxTerlaluLebar,
  jenisFiturReferensi,
  simpanLapisanReferensi,
  type LapisanReferensi,
  type PilihanPetaDasar,
} from './petaDasar'
import { InfoCitraEsri, PemilihPetaDasar, buatLapisanPetaDasar, usePilihanPetaDasar } from './PetaDasar'
import { KotakCariLokasi, pasangPinLokasi, terbangKeLokasi } from './CariLokasi'
import type { HasilLokasi } from './cariLokasi'
import type { Bbox, Network } from './types'
import { KonfirmasiDialog } from './KonfirmasiDialog'
import {
  ASUMSI_DEFAULT,
  BBOX_CIANJUR,
  InpTidakValid,
  JENIS_FITUR_SIMULASI,
  LEGENDA_KECEPATAN,
  bangunModel,
  hasilCsv,
  parseInp,
  petakanKeAset,
  warnaKecepatan,
  warnaTekanan,
  type AsumsiSimulasi,
} from './simulasi'
import {
  ImporDuplikat,
  daftarSimulasi,
  detailSimulasi,
  hapusSimulasi,
  imporAsetEpanet,
  simpanSimulasi,
  type SimulasiTersimpan,
} from './simulasiApi'
import { ATRIBUSI_ELEVASI, SUMBER_ELEVASI, ambilElevasi } from './elevasi'
import {
  KEADAAN_AWAL,
  bolehDeteksiOtomatis,
  nodeElevasiKosong,
  terapkanElevasi,
  terapkanElevasiOtomatis,
  buatInpEditor,
  coordsLink,
  dariModelImpor,
  dariModelSimulasi,
  idValid,
  keModelImpor,
  linkBaru,
  nodeBaru,
  panjangLinkM,
  reducerEditor,
  validasiEditor,
  type JenisLinkEditor,
  type LinkEditor,
  type ModelEditor,
  type NodeEditor,
} from './editorModel'
import {
  ASUMSI_IMPOR_PETA_DEFAULT,
  LABEL_KATEGORI,
  PetaTidakValid,
  konversiPetaKeModel,
  parseBerkasPeta,
  type AsumsiImporPeta,
  type HasilParsePeta,
  type KategoriTitik,
  type LaporanImporPeta,
} from './imporPeta'
import {
  AMBANG_DEFAULT,
  analisisRekomendasi,
  buatVarian,
  elemenBerubahRekomendasi,
  hampirBerhasil,
  keadaanUmpanBalik,
  langkahManual,
  nilaiVarian,
  perbandinganTerapkan,
  rekomendasiUntukTemuan,
  ringkasHasilUji,
  type AmbangRekomendasi,
  type AnalisisRekomendasi,
  type ElemenBerubahRekomendasi,
  type HasilUjiVarian,
  type RekomendasiTeruji,
  type RingkasanUji,
  type Temuan,
} from './rekomendasi'
import { alihTemuanTerbuka, perluUjiOtomatis, temuanTerbukaValid } from './temuanOpsi'
import {
  BELUM_TERMASUK_UMUM,
  DIAMETER_HARGA_MM,
  HARGA_SATUAN_ASUMSI,
  LABEL_URUTAN,
  biayaPerKenaikanTekanan,
  estimasiBiayaVarian,
  formatRupiah,
  formatRupiahRingkas,
  kenaikanTekananTerendahM,
  muatHargaSatuan,
  simpanHargaSatuan,
  urutkanRekomendasi,
  type EstimasiBiaya,
  type HargaSatuan,
  type UrutanRekomendasi,
} from './estimasiBiaya'
import { buatProfilJalur } from './profilJalur'
import {
  PanelProfilMemanjang,
  type KeadaanHasilProfil,
  type PilihanProfil,
} from './ProfilMemanjang'
import {
  PanelSkenario,
  type PermintaanSkenario,
  type TampilanHasilSkenario,
} from './PanelSkenario'
import {
  modelGangguanPipa,
  modelGangguanReservoir,
  modelSkenarioDemand,
  nodeTerdampak,
  perbandinganSkenario,
  ringkasSkenario,
} from './skenarioSimulasi'
import { PanelSimulasi24Jam } from './PanelSimulasi24Jam'
import {
  POLA_DESA_PAGI_SORE,
  buatInp24Jam,
  hasilPadaIndeks,
  labelJam,
  validasiOpsi24Jam,
  type HasilDeretWaktu,
  type Opsi24Jam,
} from './simulasi24Jam'
import { PanelKualitasAir, type HasilKualitasJalan } from './PanelKualitasAir'
import {
  buatInpKualitas,
  nilaiKualitasPadaIndeks,
  validasiOpsiKualitas,
  warnaKualitas,
  type OpsiKualitas,
} from './kualitasAir'
import type { HasilSimulasi } from './epanetRun'
import type { JenisNode, ModelImpor } from './simulasi'
import {
  deteksiJenisKoordinat,
  pengaturanBawaan,
  terapkanGeoreferensi,
  ukuranGambarPikselLayar,
  validasiGambarLatar,
  validasiPengaturan,
  type JenisKoordinatImpor,
  type KeadaanGambarLatar,
  type PengaturanGeoreferensi,
} from './georeferensi'
import { PanelGambarLatar, PanelPratinjauGeoreferensi } from './PanelGeoreferensi'
import { PanelAlokasiTopologi, type SumberSr } from './PanelAlokasiTopologi'
import { bangunLaporanSimulasi, type BagianLaporan } from './laporanPdf'
import {
  terapkanAlokasi,
  titikSrDariFitur,
  type HasilAlokasi,
  type TemuanTopologi,
  type TitikSr,
} from './alokasiTopologi'
import './map-tokens.css'
import './aset.css'
import './simulasi-page.css'

/**
 * Halaman workspace simulasi EPANET (/simulasi): menggambar dan mengedit
 * model jaringan di peta seperti aplikasi pemodelan EPANET, lalu
 * mensimulasikannya di browser dengan paket epanet-js.
 *
 * Ini implementasi sendiri di atas modul PR #11 (simulasi.ts, epanetRun.ts,
 * simulasiApi.ts); aplikasi app.epanetjs.com tidak ditanam/difork.
 */

/** Jarak piksel klik yang masih dianggap menempel ke node existing. */
const SNAP_PIKSEL = 16

type Alat = 'pilih' | 'junction' | 'reservoir' | 'tank' | 'pipa' | 'pompa' | 'katup' | 'hapus'
type Pilihan = { kind: 'node' | 'link'; id: string } | null
type AsalModel = 'kosong' | 'contoh' | 'impor' | 'imporPeta' | 'unit' | 'tersimpan'
type Dialog = 'muatUnit' | 'tersimpan' | 'simpan' | 'aset' | null

const ALAT: { id: Alat; label: string; ikon: typeof MousePointer2; petunjuk: string }[] = [
  { id: 'pilih', label: 'Pilih / geser', ikon: MousePointer2, petunjuk: 'Klik elemen untuk memilih, seret node atau titik belok pipa untuk memindahkannya.' },
  { id: 'junction', label: 'Junction', ikon: CircleDot, petunjuk: 'Klik peta untuk menaruh junction.' },
  { id: 'reservoir', label: 'Reservoir', ikon: Square, petunjuk: 'Klik peta untuk menaruh reservoir (sumber head tetap).' },
  { id: 'tank', label: 'Tangki', ikon: Triangle, petunjuk: 'Klik peta untuk menaruh tangki.' },
  { id: 'pipa', label: 'Pipa', ikon: Route, petunjuk: 'Klik node awal, klik titik belok bila perlu (bisa diseret, Backspace membatalkan titik terakhir), lalu klik node akhir.' },
  { id: 'pompa', label: 'Pompa', ikon: Fan, petunjuk: 'Klik node awal (sisi hisap), klik titik belok bila perlu, lalu node akhir (sisi tekan).' },
  { id: 'katup', label: 'Katup', ikon: SlidersHorizontal, petunjuk: 'Klik node awal, klik titik belok bila perlu, lalu node akhir katup.' },
  { id: 'hapus', label: 'Hapus', ikon: Trash2, petunjuk: 'Klik node atau link untuk menghapusnya.' },
]

const LABEL_NODE: Record<JenisNode, string> = { junction: 'Junction', reservoir: 'Reservoir', tank: 'Tangki' }
const LABEL_LINK: Record<JenisLinkEditor, string> = { pipa: 'Pipa', pompa: 'Pompa', katup: 'Katup' }
const LABEL_ASAL: Record<AsalModel, string> = {
  kosong: 'Gambar sendiri',
  contoh: 'Model contoh',
  impor: 'Impor .inp',
  imporPeta: 'Impor peta KML/KMZ/GPX',
  unit: 'Jaringan unit SPAM',
  tersimpan: 'Simulasi tersimpan',
}

const LABEL_ASET: Record<string, string> = {
  pipa: 'Pipa',
  reservoir: 'Reservoir',
  menara_air: 'Menara air',
  pompa: 'Pompa',
  valve: 'Katup (valve)',
  sr: 'Sambungan rumah',
}

function unduh(nama: string, isi: string, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([isi], { type: `${mime};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = nama
  a.click()
  URL.revokeObjectURL(url)
}

/** Nama elemen dari berkas impor masuk tooltip HTML; escape dulu. */
function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * Handle titik belok link terpilih/draf: lingkaran cukup besar untuk
 * disentuh. Titik tengah segmen lebih kecil dan samar; menyeretnya membuat
 * titik belok baru. Handle bukan junction, hanya geometri garis.
 */
function ikonTitikBelok(jenis: 'belok' | 'tengah' | 'draf', aktif = false): L.DivIcon {
  const ukuran = jenis === 'tengah' ? 28 : 32
  return L.divIcon({
    className: 'sim-page-ikon-titik-belok',
    html: `<span class="titik-belok ${jenis}${aktif ? ' aktif' : ''}"></span>`,
    iconSize: [ukuran, ukuran],
    iconAnchor: [ukuran / 2, ukuran / 2],
  })
}

function fmt(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

/** Umpan balik menetap sesudah rekomendasi diterapkan ke model. */
type UmpanBalikTerapkan = {
  judul: string
  tindakan: string[]
  elemen: ElemenBerubahRekomendasi[]
  sidikSebelum: string
  sidikSesudah: string
  /** Ambang saat varian diuji; perbandingan memakai ambang yang sama. */
  ambang: AmbangRekomendasi
  analisisSebelum: AnalisisRekomendasi
  analisisJanji: AnalisisRekomendasi
  analisisNyata: AnalisisRekomendasi | null
  sidikSaatSimulasi: string | null
}

type HasilJalan = {
  hasil: HasilSimulasi
  csv: string
  /** Sidik model saat simulasi dijalankan; beda dari model sekarang = hasil basi. */
  sidikModel: string
}

/**
 * Hasil skenario (pengali demand / uji gangguan) yang dijalankan pada
 * salinan model. Terpisah dari hasil dasar: tidak menimpa hasil dasar
 * maupun rekomendasi, dan model asli tidak berubah.
 */
/**
 * Hasil simulasi 24 jam (extended period) pada .inp turunan model.
 * Terpisah dari hasil dasar dan skenario: tidak menimpa keduanya, dan
 * model asli tidak berubah.
 */
type Hasil24Jalan = {
  hasil: HasilDeretWaktu
  /** Sidik model asli saat dijalankan; beda = hasil 24 jam basi. */
  sidikModel: string
}

type HasilSkenarioJalan = {
  judul: string
  keterangan: string
  hasil: HasilSimulasi
  /** Salinan model yang benar-benar dijalankan di EPANET. */
  modelSalinan: ModelEditor
  /** Sidik model asli saat skenario dijalankan; beda = hasil skenario basi. */
  sidikModel: string
}

export function SimulasiPage() {
  const queryClient = useQueryClient()
  const [keadaan, dispatch] = useReducer(reducerEditor, KEADAAN_AWAL)
  const model = keadaan.model
  const [judul, setJudul] = useState('Model simulasi baru')
  const [alat, setAlat] = useState<Alat>('pilih')
  const [pilihan, setPilihan] = useState<Pilihan>(null)
  const [draf, setDraf] = useState<{ jenis: JenisLinkEditor; dari: string; vertices: [number, number][] } | null>(null)
  /** Titik belok link terpilih yang sedang dipilih untuk dihapus dari panel. */
  const [titikBelok, setTitikBelok] = useState<{ linkId: string; indeks: number } | null>(null)
  const [asal, setAsal] = useState<AsalModel>('kosong')
  const [kotor, setKotor] = useState(false)
  const [catatan, setCatatan] = useState<string[]>([])
  const [pesan, setPesan] = useState<string | null>(null)
  const [galat, setGalat] = useState<string | null>(null)
  const [berjalan, setBerjalan] = useState(false)
  const [hasil, setHasil] = useState<HasilJalan | null>(null)
  const [hasilSkenario, setHasilSkenario] = useState<HasilSkenarioJalan | null>(null)
  /** Mode skenario: peta diwarnai hasil skenario; keluar mode kembali ke hasil dasar. */
  const [modeSkenario, setModeSkenario] = useState(false)
  const [berjalanSkenario, setBerjalanSkenario] = useState(false)
  const [hasil24, setHasil24] = useState<Hasil24Jalan | null>(null)
  /** Pola demand per jam panel 24 jam; panel kualitas air memakai pola yang sama. */
  const [pola24, setPola24] = useState<(number | null)[]>([...POLA_DESA_PAGI_SORE])
  const [hasilKualitas, setHasilKualitas] = useState<HasilKualitasJalan | null>(null)
  /** Mode kualitas: warna node menunjukkan umur air atau sisa klorin. */
  const [modeKualitas, setModeKualitas] = useState(false)
  const [berjalanKualitas, setBerjalanKualitas] = useState(false)
  const [indeksWaktuKualitas, setIndeksWaktuKualitas] = useState(0)
  /** Mode 24 jam: peta diwarnai hasil pada titik waktu terpilih. */
  const [mode24, setMode24] = useState(false)
  const [berjalan24, setBerjalan24] = useState(false)
  const [indeksWaktu24, setIndeksWaktu24] = useState(0)
  /** Profil memanjang: node awal/akhir terpilih, mode klik di peta, sorotan dari grafik. */
  const [profilAwal, setProfilAwal] = useState<string | null>(null)
  const [profilAkhir, setProfilAkhir] = useState<string | null>(null)
  const [modeProfil, setModeProfil] = useState(false)
  const [sorotProfil, setSorotProfil] = useState<PilihanProfil | null>(null)
  const [ambang, setAmbang] = useState<AmbangRekomendasi>(AMBANG_DEFAULT)
  const [rekomendasi, setRekomendasi] = useState<{
    sidik: string
    daftar: RekomendasiTeruji[]
    rincian: HasilUjiVarian[]
    ringkasan: RingkasanUji
  } | null>(null)
  const [umpanBalik, setUmpanBalik] = useState<UmpanBalikTerapkan | null>(null)
  const [ujiProgres, setUjiProgres] = useState<{ selesai: number; total: number; judul: string } | null>(null)
  const batalUjiRef = useRef(false)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [pratinjauPeta, setPratinjauPeta] = useState<{ namaFile: string; parse: HasilParsePeta } | null>(null)
  /**
   * Pratinjau georeferensi impor .inp: muncul bila koordinat berkas bukan
   * bujur/lintang, atau pengguna menyalakan "Atur posisi impor". Model yang
   * sedang diedit tidak berubah sampai Terapkan ditekan.
   */
  const [aturPosisiImpor, setAturPosisiImpor] = useState(false)
  const [pratinjauInp, setPratinjauInp] = useState<{
    namaFile: string
    parsed: ModelImpor
    deteksi: JenisKoordinatImpor
    pengaturan: PengaturanGeoreferensi
    modeKlikAcuan: boolean
  } | null>(null)
  /** Gambar latar denah sesi browser saja; tidak disimpan ke server. */
  const [gambarLatar, setGambarLatar] = useState<KeadaanGambarLatar | null>(null)
  const [zoomPeta, setZoomPeta] = useState(ZOOM_AWAL_PETA)
  const [unitId, setUnitId] = useState<number | null>(null)
  /**
   * Titik SR unit SPAM yang terakhir dimuat, disimpan dari fitur muat unit
   * supaya alokasi demand bisa diulang dengan radius/asumsi lain. Model
   * editor sendiri tidak menyimpan titik SR. Null untuk model asal lain.
   */
  const [titikSrUnit, setTitikSrUnit] = useState<{ namaUnit: string; titik: TitikSr[] } | null>(
    null,
  )
  const [asumsi, setAsumsi] = useState<AsumsiSimulasi>(ASUMSI_DEFAULT)
  const [panelBuka, setPanelBuka] = useState(false)
  /**
   * Lebar panel kanan hasil seretan pengguna (px); null = lebar bawaan CSS
   * clamp(400px, 36vw, 520px). Tersimpan lokal supaya pilihan lebar
   * bertahan antar sesi; klik dua kali handle mengembalikan bawaan.
   */
  const [lebarPanel, setLebarPanel] = useState<number | null>(() => {
    try {
      const tersimpan = Number(localStorage.getItem('arsgis:lebar-panel-simulasi'))
      return Number.isFinite(tersimpan) && tersimpan >= 340 && tersimpan <= 720 ? tersimpan : null
    } catch {
      return null
    }
  })
  const [bagianAktifPanel, setBagianAktifPanel] = useState<string | null>(null)
  const [membuatPdf, setMembuatPdf] = useState(false)
  /**
   * Data bagian panel anak untuk laporan PDF, dikumpulkan lewat callback
   * tiap panel (parameter dan hasil rinci panel adalah state internalnya).
   * Hanya ref: menulisnya tidak memicu render ulang.
   */
  const bagianPanelRef = useRef<Map<string, BagianLaporan>>(new Map())
  const simpanBagianPanel = useCallback((bagian: BagianLaporan) => {
    bagianPanelRef.current.set(bagian.id, bagian)
  }, [])
  const panelRef = useRef<HTMLElement>(null)
  const [konfirmasi, setKonfirmasi] = useState<{
    judul: string
    pesan: string
    labelAksi: string
    nada: 'bahaya' | 'utama'
    aksi: () => void
  } | null>(null)

  const [pilihanPetaDasar, pilihPetaDasar] = usePilihanPetaDasar()
  const [lapisanReferensi, setLapisanReferensi] = useState<LapisanReferensi>(() => bacaLapisanReferensi())
  const [bboxReferensi, setBboxReferensi] = useState<Bbox | null>(null)

  const petaRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.LayerGroup | null>(null)
  const petaDasarRef = useRef<L.LayerGroup | null>(null)
  const petaDasarTerpasangRef = useRef<PilihanPetaDasar | null>(null)
  const pilihanPetaDasarRef = useRef(pilihanPetaDasar)
  pilihanPetaDasarRef.current = pilihanPetaDasar
  const desaReferensiRef = useRef<L.GeoJSON | null>(null)
  const asetReferensiRef = useRef<L.GeoJSON | null>(null)
  const [pinLokasi, setPinLokasi] = useState<HasilLokasi | null>(null)
  const [deteksiOtomatis, setDeteksiOtomatis] = useState<boolean>(() => {
    try {
      return localStorage.getItem('arsgis:deteksi-elevasi-otomatis') !== 'mati'
    } catch {
      return true
    }
  })
  const [statusElevasi, setStatusElevasi] = useState<{ id: string; keadaan: 'memuat' | 'gagal' } | null>(null)
  const [mengisiElevasi, setMengisiElevasi] = useState(false)
  const pinLokasiRef = useRef<L.Marker | null>(null)
  const berkasRef = useRef<HTMLInputElement>(null)
  const berkasPetaRef = useRef<HTMLInputElement>(null)
  const berkasGambarRef = useRef<HTMLInputElement>(null)
  const pratinjauLayerRef = useRef<L.LayerGroup | null>(null)
  const gambarMarkerRef = useRef<L.Marker | null>(null)
  /** Kunci pratinjau yang sudah di-fit ke peta; ganti jenis/zona memicu fit ulang. */
  const kunciFitPratinjauRef = useRef<string | null>(null)
  const mintaFitRef = useRef(false)

  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const bolehKelola = canSeeCustomerData(me.data ?? null)
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const units = useMemo(() => (networks.data ?? []).filter((n) => n.unit_spam_id !== null), [networks.data])

  // Lapisan referensi yang sama dengan /peta: batas desa choropleth SPM dan
  // aset existing per bbox. Keduanya hanya latar; gagal memuat tidak
  // menghalangi editor maupun simulasi.
  const desaGeo = useQuery({
    queryKey: ['desa-geo'],
    queryFn: fetchDesaGeo,
    staleTime: 5 * 60_000,
    enabled: lapisanReferensi.batasDesa,
  })
  const jenisReferensi = jenisFiturReferensi(bolehKelola)
  const bboxReferensiTerlaluLebar = bboxTerlaluLebar(bboxReferensi)
  const asetReferensi = useQuery({
    queryKey: [
      'features',
      'referensi-simulasi',
      [...jenisReferensi].sort().join(','),
      bboxReferensi
        ? [bboxReferensi.west, bboxReferensi.south, bboxReferensi.east, bboxReferensi.north]
            .map((v) => v.toFixed(4))
            .join(',')
        : null,
      me.data?.role ?? 'anon',
    ],
    queryFn: ({ signal }) => fetchFeatures(null, bboxReferensi!, jenisReferensi, signal),
    enabled:
      lapisanReferensi.asetExisting &&
      bboxReferensi !== null &&
      !bboxReferensiTerlaluLebar &&
      !me.isPending,
    placeholderData: (prev) => prev,
  })

  const ubahLapisanReferensi = useCallback((ubah: Partial<LapisanReferensi>) => {
    setLapisanReferensi((sebelum) => {
      const berikut = { ...sebelum, ...ubah }
      simpanLapisanReferensi(berikut)
      return berikut
    })
  }, [])

  const validasi = useMemo(() => validasiEditor(model), [model])
  const sidikModel = useMemo(() => JSON.stringify(model), [model])
  const hasilBasi = hasil !== null && hasil.sidikModel !== sidikModel
  const analisis = useMemo(
    () => (hasil && !hasilBasi ? analisisRekomendasi(model, hasil.hasil, ambang) : null),
    [hasil, hasilBasi, model, ambang],
  )
  const skenarioBasi = hasilSkenario !== null && hasilSkenario.sidikModel !== sidikModel
  const modeSkenarioAktif = modeSkenario && hasilSkenario !== null && !skenarioBasi
  const hasil24Basi = hasil24 !== null && hasil24.sidikModel !== sidikModel
  const mode24Aktif = mode24 && hasil24 !== null && !hasil24Basi
  const hasil24PadaWaktu = useMemo(
    () => (mode24Aktif ? hasilPadaIndeks(hasil24.hasil, indeksWaktu24) : null),
    [mode24Aktif, hasil24, indeksWaktu24],
  )
  const labelWaktuPeta = mode24Aktif
    ? labelJam(hasil24.hasil.jamList[Math.min(indeksWaktu24, hasil24.hasil.jamList.length - 1)] ?? 0)
    : null
  const kualitasBasi = hasilKualitas !== null && hasilKualitas.sidikModel !== sidikModel
  const modeKualitasAktif = modeKualitas && hasilKualitas !== null && !kualitasBasi
  const nilaiKualitasPeta = useMemo(
    () =>
      modeKualitasAktif
        ? nilaiKualitasPadaIndeks(hasilKualitas.hasil, indeksWaktuKualitas)
        : null,
    [modeKualitasAktif, hasilKualitas, indeksWaktuKualitas],
  )
  // Warna peta: mode kualitas mewarnai node menurut umur/klorin
  // (hasilPeta null, link kembali ke warna bawaan); selain itu hasil
  // 24 jam pada titik waktu terpilih selama mode 24 jam aktif, hasil
  // skenario selama mode skenario aktif, atau hasil dasar. Tabel
  // hasil, profil, dan rekomendasi selalu memakai hasil dasar.
  const hasilPeta: HasilSimulasi | null = modeKualitasAktif
    ? null
    : hasil24PadaWaktu
      ? hasil24PadaWaktu
      : modeSkenarioAktif
        ? hasilSkenario.hasil
        : hasil && !hasilBasi
          ? hasil.hasil
          : null
  const tampilanHasilSkenario: TampilanHasilSkenario | null = useMemo(() => {
    if (!hasilSkenario) return null
    const ringkasanDasar = analisis
      ? {
          tekananMinM: analisis.ringkasan.tekananMinM,
          tekananMaksM: analisis.ringkasan.tekananMaksM,
          kecepatanMaksMps: analisis.ringkasan.kecepatanMaksMps,
          kritis: analisis.ringkasan.kritis,
          peringatan: analisis.ringkasan.peringatan,
          info: analisis.ringkasan.info,
        }
      : null
    return {
      judul: hasilSkenario.judul,
      keterangan: hasilSkenario.keterangan,
      perbandingan: perbandinganSkenario(
        ringkasanDasar,
        ringkasSkenario(hasilSkenario.modelSalinan, hasilSkenario.hasil, ambang),
      ),
      terdampak: nodeTerdampak(
        hasilSkenario.modelSalinan,
        hasil && !hasilBasi ? hasil.hasil : null,
        hasilSkenario.hasil,
        ambang,
      ),
      ambangTekananMinM: ambang.tekananMinM,
    }
  }, [hasilSkenario, analisis, ambang, hasil, hasilBasi])
  const sidikRekomendasi = `${sidikModel}|${JSON.stringify(ambang)}`
  const rekomendasiAktif = rekomendasi && rekomendasi.sidik === sidikRekomendasi ? rekomendasi : null
  // Profil memanjang hanya memakai tekanan dari hasil yang masih segar;
  // belum simulasi atau hasil basi berarti profil elevasi saja.
  const keadaanHasilProfil: KeadaanHasilProfil = !hasil ? 'belum' : hasilBasi ? 'basi' : 'segar'
  const profil = useMemo(() => {
    if (!profilAwal || !profilAkhir) return null
    const tekanan =
      hasil && !hasilBasi
        ? new Map([...hasil.hasil.nodes].map(([id, v]) => [id, v.tekananM] as const))
        : null
    return buatProfilJalur(model, profilAwal, profilAkhir, tekanan)
  }, [model, profilAwal, profilAkhir, hasil, hasilBasi])
  const nodeTerpilih = pilihan?.kind === 'node' ? (model.nodes.find((n) => n.id === pilihan.id) ?? null) : null
  const linkTerpilih = pilihan?.kind === 'link' ? (model.links.find((l) => l.id === pilihan.id) ?? null) : null
  const demandTotal = model.nodes.reduce((s, n) => s + (n.jenis === 'junction' ? n.demandLps : 0), 0)

  const ubah = useCallback((aksi: Parameters<typeof dispatch>[0]) => {
    dispatch(aksi)
    if (aksi.tipe !== 'gantiModel') setKotor(true)
  }, [])

  const modelRef = useRef(model)
  modelRef.current = model

  /**
   * Ambil elevasi DEM untuk satu node. Otomatis (node baru/digeser) hanya
   * mengisi bila nilai belum diubah manual dan node belum berpindah lagi
   * selama menunggu; eksplisit (tombol Deteksi elevasi) boleh menimpa.
   */
  const deteksiElevasiNode = useCallback(
    async (node: NodeEditor, eksplisit: boolean) => {
      setStatusElevasi({ id: node.id, keadaan: 'memuat' })
      const [v] = await ambilElevasi([{ lat: node.lat, lng: node.lng }]).catch(() => [null])
      setStatusElevasi((sebelum) =>
        sebelum?.id === node.id ? (v === null ? { id: node.id, keadaan: 'gagal' } : null) : sebelum,
      )
      if (v === null) {
        if (eksplisit) setGalat(`Deteksi elevasi ${node.id} gagal (jaringan atau layanan tidak menjawab). Nilai lama tidak berubah.`)
        return
      }
      if (eksplisit) {
        ubah({
          tipe: 'ubahNode',
          id: node.id,
          ubah:
            node.jenis === 'reservoir'
              ? { headM: v, elevasiOtomatis: true }
              : { elevasiM: v, elevasiOtomatis: true },
        })
        setPesan(
          `Elevasi ${node.id} terdeteksi ${fmt(v, 1)} m dari ${SUMBER_ELEVASI}.` +
            (node.jenis === 'reservoir' ? ' Head reservoir disetel ke elevasi tanah; naikkan manual bila muka air lebih tinggi.' : ''),
        )
      } else {
        const berikut = terapkanElevasiOtomatis(modelRef.current, node.id, node.lat, node.lng, v)
        if (berikut !== modelRef.current) {
          dispatch({ tipe: 'terapkanTanpaRiwayat', model: berikut })
          setKotor(true)
        }
      }
    },
    [ubah],
  )

  /** Isi massal elevasi node yang masih kosong/0, satu langkah undo. */
  const isiElevasiKosong = useCallback(() => {
    const kosong = nodeElevasiKosong(modelRef.current)
    if (kosong.length === 0) {
      setPesan('Semua node sudah punya elevasi; tidak ada yang perlu diisi.')
      return
    }
    setKonfirmasi({
      judul: 'Isi elevasi kosong dari DEM?',
      pesan:
        `${kosong.length} node elevasinya masih kosong/0 akan diisi dari ${SUMBER_ELEVASI} ` +
        `(model permukaan, bisa meleset beberapa meter). Node yang elevasinya sudah terisi tidak diubah. ` +
        `Hasilnya bisa dibatalkan dengan satu kali Urungkan.`,
      labelAksi: `Isi ${kosong.length} node`,
      nada: 'utama',
      aksi: () => {
        setKonfirmasi(null)
        setMengisiElevasi(true)
        void ambilElevasi(kosong.map((n) => ({ lat: n.lat, lng: n.lng })))
          .catch(() => kosong.map(() => null))
          .then((hasil) => {
            const perId = new Map(kosong.map((n, i) => [n.id, hasil[i]]))
            const terisi = hasil.filter((v) => v !== null).length
            if (terisi > 0) {
              ubah({ tipe: 'terapkanModel', model: terapkanElevasi(modelRef.current, perId, true) })
            }
            setPesan(
              `Isi elevasi kosong selesai: ${terisi} node terisi dari DEM, ${kosong.length - terisi} gagal ` +
                `dan tetap kosong. ${ATRIBUSI_ELEVASI}`,
            )
          })
          .finally(() => setMengisiElevasi(false))
      },
    })
  }, [ubah])

  const muatModel = useCallback(
    (baru: ModelEditor, judulBaru: string, asalBaru: AsalModel, catatanBaru: string[] = []) => {
      dispatch({ tipe: 'gantiModel', model: baru })
      setJudul(judulBaru)
      setAsal(asalBaru)
      setPilihan(null)
      setDraf(null)
      setHasil(null)
      setHasilSkenario(null)
      setModeSkenario(false)
      setHasil24(null)
      setMode24(false)
      setIndeksWaktu24(0)
      setHasilKualitas(null)
      setModeKualitas(false)
      setIndeksWaktuKualitas(0)
      setRekomendasi(null)
      setUmpanBalik(null)
      setTitikSrUnit(null)
      setGalat(null)
      setCatatan(catatanBaru)
      // Catatan pemuatan (termasuk peringatan presisi koordinat impor)
      // harus terlihat, bukan hanya pesan bilah status yang sekilas.
      if (catatanBaru.length > 0) setPanelBuka(true)
      setKotor(false)
      mintaFitRef.current = baru.nodes.length > 0
    },
    [],
  )

  /** Jalankan aksi yang mengganti model; minta konfirmasi bila ada perubahan belum disimpan. */
  const mintaGantiModel = useCallback(
    (aksi: () => void) => {
      if (!kotor || model.nodes.length === 0) {
        aksi()
        return
      }
      setKonfirmasi({
        judul: 'Buang perubahan model?',
        pesan: 'Model yang sedang diedit punya perubahan yang belum disimpan ke unit SPAM. Melanjutkan akan menggantinya.',
        labelAksi: 'Buang dan lanjutkan',
        nada: 'bahaya',
        aksi: () => {
          setKonfirmasi(null)
          aksi()
        },
      })
    },
    [kotor, model.nodes.length],
  )

  // Peta Leaflet harus tahu ukuran wadahnya berubah saat panel kanan
  // diseret/dibuka atau jendela berubah ukuran, supaya tile tidak meregang.
  useEffect(() => {
    const wadah = petaRef.current
    if (!wadah || typeof ResizeObserver === 'undefined') return
    const pengamat = new ResizeObserver(() => {
      mapRef.current?.invalidateSize()
    })
    pengamat.observe(wadah)
    return () => pengamat.disconnect()
  }, [])

  // --- Peta -----------------------------------------------------------------
  // Peta yang sama dengan /peta: peta dasar bersama, tampilan awal sama, dan
  // lapisan referensi batas desa + aset existing di bawah model editor.
  // Lapisan referensi tidak menangkap klik, jadi menggambar di atasnya bebas.
  useEffect(() => {
    if (!petaRef.current || mapRef.current) return
    const map = L.map(petaRef.current, {
      center: PUSAT_AWAL_PETA,
      zoom: ZOOM_AWAL_PETA,
      zoomControl: false,
      maxZoom: ZOOM_MAKS_PETA,
    })
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Perbesar', zoomOutTitle: 'Perkecil' }).addTo(map)
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(map)
    petaDasarRef.current = buatLapisanPetaDasar(pilihanPetaDasarRef.current).addTo(map)
    petaDasarTerpasangRef.current = pilihanPetaDasarRef.current

    // Pane referensi di bawah pane overlay editor (400), di atas tile (200).
    map.createPane('referensiDesa').style.zIndex = '350'
    map.createPane('referensiAset').style.zIndex = '360'
    // Gambar latar denah di atas referensi, di bawah garis model editor.
    map.createPane('gambarLatar').style.zIndex = '370'
    desaReferensiRef.current = L.geoJSON(undefined, {
      pane: 'referensiDesa',
      interactive: false,
      // Batas desa hanya garis (outline), tanpa isian choropleth, supaya model menonjol.
      style: (feature) => ({
        ...gayaPoligonDesa((feature?.properties as DesaProps | undefined)?.cakupan_persen ?? null),
        fillOpacity: 0.03,
      }),
    })
    asetReferensiRef.current = L.geoJSON(undefined, {
      pane: 'referensiAset',
      interactive: false,
      // Aset existing digambar pudar supaya model yang diedit tetap menonjol.
      style: { color: '#64748b', weight: 2, opacity: 0.55, lineCap: 'round', lineJoin: 'round' },
      pointToLayer: (_feature, latlng) =>
        L.circleMarker(latlng, {
          pane: 'referensiAset',
          interactive: false,
          radius: 3,
          color: '#64748b',
          weight: 1,
          opacity: 0.7,
          fillColor: '#94a3b8',
          fillOpacity: 0.7,
        }),
    })

    layerRef.current = L.layerGroup().addTo(map)
    pratinjauLayerRef.current = L.layerGroup().addTo(map)
    mapRef.current = map
    map.on('click', (e: L.LeafletMouseEvent) => klikPetaRef.current(e.latlng))
    // Ukuran piksel gambar latar bergantung zoom; catat untuk gambar ulang.
    map.on('zoomend', () => setZoomPeta(map.getZoom()))

    // Bbox tampilan untuk aset referensi; di-debounce dan permintaan basi
    // dibatalkan react-query lewat signal.
    let jeda: ReturnType<typeof setTimeout> | undefined
    const catatBbox = () => {
      const b = map.getBounds()
      setBboxReferensi({ west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() })
    }
    map.on('moveend', () => {
      clearTimeout(jeda)
      jeda = setTimeout(catatBbox, 300)
    })
    catatBbox()

    return () => {
      clearTimeout(jeda)
      map.remove()
      mapRef.current = null
      layerRef.current = null
      pratinjauLayerRef.current = null
      gambarMarkerRef.current = null
      petaDasarRef.current = null
      petaDasarTerpasangRef.current = null
      desaReferensiRef.current = null
      asetReferensiRef.current = null
    }
  }, [])

  // Ganti peta dasar tanpa menyentuh model, lapisan referensi, pusat, atau zoom.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !petaDasarRef.current || petaDasarTerpasangRef.current === pilihanPetaDasar) return
    const baru = buatLapisanPetaDasar(pilihanPetaDasar)
    baru.addTo(map)
    petaDasarRef.current.remove()
    petaDasarRef.current = baru
    petaDasarTerpasangRef.current = pilihanPetaDasar
  }, [pilihanPetaDasar])

  // Pin hasil cari lokasi: hanya penanda tempat menggambar, model tidak berubah.
  useEffect(() => {
    const map = mapRef.current
    pinLokasiRef.current?.remove()
    pinLokasiRef.current = null
    if (!map || !pinLokasi) return
    const marker = pasangPinLokasi(map, pinLokasi, () => setPinLokasi(null))
    pinLokasiRef.current = marker
    terbangKeLokasi(map, pinLokasi, marker)
    return () => {
      marker.remove()
      if (pinLokasiRef.current === marker) pinLokasiRef.current = null
    }
  }, [pinLokasi])

  // Tampil/sembunyi + isi lapisan referensi batas desa.
  useEffect(() => {
    const map = mapRef.current
    const lapisan = desaReferensiRef.current
    if (!map || !lapisan) return
    lapisan.clearLayers()
    if (desaGeo.data) lapisan.addData(desaGeo.data as GeoJSON.FeatureCollection)
    if (lapisanReferensi.batasDesa) {
      if (!map.hasLayer(lapisan)) lapisan.addTo(map)
    } else {
      lapisan.remove()
    }
  }, [desaGeo.data, lapisanReferensi.batasDesa])

  // Tampil/sembunyi + isi lapisan referensi aset existing.
  useEffect(() => {
    const map = mapRef.current
    const lapisan = asetReferensiRef.current
    if (!map || !lapisan) return
    lapisan.clearLayers()
    if (asetReferensi.data) {
      lapisan.addData({ type: 'FeatureCollection', features: asetReferensi.data } as GeoJSON.FeatureCollection)
    }
    if (lapisanReferensi.asetExisting) {
      if (!map.hasLayer(lapisan)) lapisan.addTo(map)
    } else {
      lapisan.remove()
    }
  }, [asetReferensi.data, lapisanReferensi.asetExisting])

  const nodeDekat = useCallback(
    (latlng: L.LatLng): NodeEditor | null => {
      const map = mapRef.current
      if (!map) return null
      const titik = map.latLngToContainerPoint(latlng)
      let terbaik: NodeEditor | null = null
      let jarakTerbaik = SNAP_PIKSEL
      for (const n of model.nodes) {
        const d = titik.distanceTo(map.latLngToContainerPoint([n.lat, n.lng]))
        if (d <= jarakTerbaik) {
          jarakTerbaik = d
          terbaik = n
        }
      }
      return terbaik
    },
    [model.nodes],
  )

  const selesaiLink = useCallback(
    (keId: string) => {
      if (!draf) return
      if (draf.dari === keId) {
        setPesan('Node akhir sama dengan node awal; klik node lain atau tekan Escape untuk membatalkan.')
        return
      }
      const link = linkBaru(model, draf.jenis, draf.dari, keId, draf.vertices)
      ubah({ tipe: 'tambahLink', link })
      setDraf(null)
      setPilihan({ kind: 'link', id: link.id })
      setPanelBuka(true)
      setPesan(`${LABEL_LINK[link.jenis]} ${link.id} ditambahkan (${link.dari} → ${link.ke}).`)
    },
    [draf, model, ubah],
  )

  const hapusNode = useCallback(
    (node: NodeEditor) => {
      const terhubung = model.links.filter((l) => l.dari === node.id || l.ke === node.id)
      const lakukan = () => {
        ubah({ tipe: 'hapusNode', id: node.id })
        setPilihan(null)
        setKonfirmasi(null)
        setPesan(`Node ${node.id} dihapus${terhubung.length ? ` beserta ${terhubung.length} link terhubung` : ''}.`)
      }
      if (terhubung.length > 0) {
        setKonfirmasi({
          judul: `Hapus node ${node.id}?`,
          pesan: `Node ini terhubung ke ${terhubung.length} link (${terhubung.map((l) => l.id).join(', ')}). Link itu ikut terhapus.`,
          labelAksi: 'Hapus node dan link',
          nada: 'bahaya',
          aksi: lakukan,
        })
      } else {
        lakukan()
      }
    },
    [model.links, ubah],
  )

  const klikNode = useCallback(
    (node: NodeEditor) => {
      if (modeProfil) {
        if (!profilAwal || (profilAwal && profilAkhir)) {
          setProfilAwal(node.id)
          setProfilAkhir(null)
          setPesan(`Node awal profil: ${node.id}. Klik node akhir di peta.`)
        } else {
          setProfilAkhir(node.id)
          setModeProfil(false)
          setPanelBuka(true)
          setPesan(
            node.id === profilAwal
              ? `Node akhir sama dengan node awal (${node.id}); pilih node akhir yang berbeda di panel Profil memanjang.`
              : `Profil memanjang ${profilAwal} ke ${node.id} ditampilkan di panel.`,
          )
        }
        return
      }
      if (alat === 'pipa' || alat === 'pompa' || alat === 'katup') {
        if (!draf) {
          setDraf({ jenis: alat, dari: node.id, vertices: [] })
          setPesan(`${LABEL_LINK[alat]} dimulai dari ${node.id}. Klik titik belok atau node akhir.`)
        } else {
          selesaiLink(node.id)
        }
        return
      }
      if (alat === 'hapus') {
        hapusNode(node)
        return
      }
      setPilihan({ kind: 'node', id: node.id })
      setPanelBuka(true)
    },
    [alat, draf, selesaiLink, hapusNode, modeProfil, profilAwal, profilAkhir],
  )

  const klikPeta = useCallback(
    (latlng: L.LatLng) => {
      setGalat(null)
      // Mode titik acuan pratinjau impor lokal: klik berikutnya menaruh
      // acuan, bukan mengedit model.
      if (pratinjauInp?.modeKlikAcuan && pratinjauInp.pengaturan.jenis === 'lokal') {
        setPratinjauInp({
          ...pratinjauInp,
          modeKlikAcuan: false,
          pengaturan: { ...pratinjauInp.pengaturan, acuanLat: latlng.lat, acuanLng: latlng.lng },
        })
        setPesan('Titik acuan layout lokal dipindah ke klik peta. Periksa pratinjau lalu Terapkan.')
        return
      }
      if (modeProfil) {
        const dekat = nodeDekat(latlng)
        if (dekat) {
          klikNode(dekat)
        } else {
          setPesan(
            !profilAwal || (profilAwal && profilAkhir)
              ? 'Mode pilih profil: klik node awal pada jaringan.'
              : `Mode pilih profil: klik node akhir pada jaringan (awal ${profilAwal}).`,
          )
        }
        return
      }
      if (alat === 'junction' || alat === 'reservoir' || alat === 'tank') {
        const dekat = nodeDekat(latlng)
        if (dekat) {
          setPilihan({ kind: 'node', id: dekat.id })
          setPanelBuka(true)
          setPesan(`Klik menempel ke node ${dekat.id} yang sudah ada; node baru tidak dibuat.`)
          return
        }
        const node = nodeBaru(model, alat, latlng.lat, latlng.lng)
        ubah({ tipe: 'tambahNode', node })
        if (deteksiOtomatis) void deteksiElevasiNode(node, false)
        setPilihan({ kind: 'node', id: node.id })
        setPanelBuka(true)
        setPesan(`${LABEL_NODE[node.jenis]} ${node.id} ditambahkan. Atur propertinya di panel kanan.`)
        return
      }
      if (alat === 'pipa' || alat === 'pompa' || alat === 'katup') {
        const dekat = nodeDekat(latlng)
        if (dekat) {
          klikNode(dekat)
          return
        }
        if (draf) {
          setDraf({ ...draf, vertices: [...draf.vertices, [latlng.lng, latlng.lat]] })
        } else {
          setPesan(`Klik node awal untuk memulai ${LABEL_LINK[alat].toLowerCase()}. Tambahkan node dulu bila belum ada.`)
        }
        return
      }
      if (alat === 'pilih') {
        setPilihan(null)
        setTitikBelok(null)
      }
    },
    [alat, draf, klikNode, model, nodeDekat, ubah, deteksiOtomatis, deteksiElevasiNode, modeProfil, profilAwal, profilAkhir, pratinjauInp],
  )
  const klikPetaRef = useRef(klikPeta)
  klikPetaRef.current = klikPeta
  const klikNodeRef = useRef(klikNode)
  klikNodeRef.current = klikNode

  // Pratinjau jaringan impor hasil transformasi koordinat: garis putus-putus
  // dan titik node di atas peta, tanpa menyentuh model yang sedang diedit.
  // Penanda titik acuan (lokal) bisa diseret.
  useEffect(() => {
    const map = mapRef.current
    const layer = pratinjauLayerRef.current
    if (!map || !layer) return
    layer.clearLayers()
    if (!pratinjauInp) {
      kunciFitPratinjauRef.current = null
      return
    }
    let hasil: ModelImpor
    try {
      hasil = terapkanGeoreferensi(pratinjauInp.parsed, pratinjauInp.pengaturan)
    } catch {
      return // Pengaturan belum sah; panel menampilkan pesan validasinya.
    }
    const nodePerId = new Map(hasil.nodes.map((n) => [n.id, n]))
    const semua: [number, number][] = []
    for (const link of hasil.links) {
      const a = nodePerId.get(link.dari)?.koordinat
      const b = nodePerId.get(link.ke)?.koordinat
      if (!a || !b) continue
      const coords = [a, ...link.vertices, b].map(([lng, lat]) => [lat, lng] as [number, number])
      semua.push(...coords)
      L.polyline(coords, {
        color: '#b8431f',
        weight: 3,
        dashArray: '6 6',
        interactive: false,
      }).addTo(layer)
    }
    for (const node of hasil.nodes) {
      if (!node.koordinat) continue
      const [lng, lat] = node.koordinat
      semua.push([lat, lng])
      L.circleMarker([lat, lng], {
        radius: 5,
        color: '#ffffff',
        weight: 2,
        fillColor: '#b8431f',
        fillOpacity: 1,
        interactive: false,
      }).addTo(layer)
    }
    if (pratinjauInp.pengaturan.jenis === 'lokal') {
      const acuan = L.marker([pratinjauInp.pengaturan.acuanLat, pratinjauInp.pengaturan.acuanLng], {
        draggable: true,
        bubblingMouseEvents: false,
        zIndexOffset: 1100,
        icon: L.divIcon({
          className: 'georef-ikon-acuan',
          html: '<span></span>',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        }),
        title: 'Titik acuan layout lokal — seret untuk memindahkan',
      })
      acuan.on('dragend', () => {
        const pos = acuan.getLatLng()
        setPratinjauInp((sebelum) =>
          sebelum
            ? {
                ...sebelum,
                pengaturan: { ...sebelum.pengaturan, acuanLat: pos.lat, acuanLng: pos.lng },
              }
            : sebelum,
        )
      })
      acuan.addTo(layer)
    }
    // Pusatkan pratinjau saat panel dibuka dan saat jenis/zona berubah;
    // penyesuaian skala/putaran/acuan tidak menggeser peta dari pengguna.
    const kunci = [
      pratinjauInp.namaFile,
      pratinjauInp.pengaturan.jenis,
      pratinjauInp.pengaturan.zonaUtm,
      pratinjauInp.pengaturan.belahanUtm,
    ].join('|')
    if (semua.length > 0 && kunciFitPratinjauRef.current !== kunci) {
      kunciFitPratinjauRef.current = kunci
      map.fitBounds(L.latLngBounds(semua).pad(0.15), { maxZoom: 17 })
    }
  }, [pratinjauInp])

  /** Pusatkan peta ke pratinjau impor yang sedang dibuka. */
  const lihatPratinjauInp = useCallback(() => {
    const map = mapRef.current
    if (!map || !pratinjauInp) return
    let hasil: ModelImpor
    try {
      hasil = terapkanGeoreferensi(pratinjauInp.parsed, pratinjauInp.pengaturan)
    } catch {
      return
    }
    const titik = hasil.nodes
      .filter((n) => n.koordinat)
      .map((n) => [n.koordinat![1], n.koordinat![0]] as [number, number])
    if (titik.length > 0) map.fitBounds(L.latLngBounds(titik).pad(0.15), { maxZoom: 17 })
  }, [pratinjauInp])

  // Overlay gambar latar denah: penanda berisi gambar pada pane di bawah
  // garis model. Terkunci berarti tidak interaktif dan tidak menangkap
  // klik; terbuka berarti bisa diseret. Ukuran piksel mengikuti zoom.
  useEffect(() => {
    const map = mapRef.current
    gambarMarkerRef.current?.remove()
    gambarMarkerRef.current = null
    if (!map || !gambarLatar) return
    const ukuran = ukuranGambarPikselLayar(gambarLatar, zoomPeta)
    const marker = L.marker([gambarLatar.pusatLat, gambarLatar.pusatLng], {
      pane: 'gambarLatar',
      draggable: !gambarLatar.terkunci,
      interactive: !gambarLatar.terkunci,
      keyboard: false,
      bubblingMouseEvents: false,
      icon: L.divIcon({
        className: `georef-gambar-latar ${gambarLatar.terkunci ? 'terkunci' : 'terbuka'}`,
        html:
          `<img src="${gambarLatar.url}" alt="" draggable="false" ` +
          `style="opacity:${gambarLatar.transparansi};transform:rotate(${gambarLatar.putaranDerajat}deg)" />`,
        iconSize: [Math.max(1, ukuran.lebar), Math.max(1, ukuran.tinggi)],
        iconAnchor: [ukuran.lebar / 2, ukuran.tinggi / 2],
      }),
    })
    marker.on('dragend', () => {
      const pos = marker.getLatLng()
      setGambarLatar((sebelum) =>
        sebelum ? { ...sebelum, pusatLat: pos.lat, pusatLng: pos.lng } : sebelum,
      )
    })
    marker.addTo(map)
    gambarMarkerRef.current = marker
    return () => {
      marker.remove()
      if (gambarMarkerRef.current === marker) gambarMarkerRef.current = null
    }
  }, [gambarLatar, zoomPeta])

  // Gambar ulang model setiap berubah.
  useEffect(() => {
    const map = mapRef.current
    const layer = layerRef.current
    if (!map || !layer) return
    layer.clearLayers()

    // Jalur profil memanjang disorot oranye di atas warna hasil; elemen yang
    // sedang disorot dari grafik profil lebih tebal lagi.
    const segmenProfil = new Set(profil?.keadaan === 'ok' ? profil.segmen.map((s) => s.linkId) : [])
    const nodeProfil = new Set(profil?.keadaan === 'ok' ? profil.titik.map((t) => t.nodeId) : [])

    for (const link of model.links) {
      const coords = coordsLink(model, link).map(([lng, lat]) => [lat, lng] as [number, number])
      if (coords.length < 2) continue
      const hasilLink = hasilPeta?.pipes.get(link.id)
      const terpilih = pilihan?.kind === 'link' && pilihan.id === link.id
      const dalamProfil = segmenProfil.has(link.id)
      const disorot = sorotProfil?.kind === 'link' && sorotProfil.id === link.id
      const warna = disorot
        ? '#b8431f'
        : dalamProfil
          ? '#df5e3a'
          : hasilLink
            ? warnaKecepatan(hasilLink.kecepatanMps)
            : link.jenis === 'pompa'
              ? '#b45309'
              : link.jenis === 'katup'
                ? '#7c3aed'
                : link.status === 'tutup'
                  ? '#9ca3af'
                  : '#2563eb'
      const garis = L.polyline(coords, {
        color: warna,
        weight: disorot ? 8 : terpilih || dalamProfil ? 6 : 4,
        opacity: 0.95,
        dashArray: link.status === 'tutup' ? '6 6' : undefined,
        bubblingMouseEvents: false,
      })
      const labelHasil = hasilLink
        ? `<br/>${modeSkenarioAktif ? 'Skenario: ' : ''}Debit ${fmt(hasilLink.debitLps, 3)} L/detik · kecepatan ${fmt(hasilLink.kecepatanMps)} m/detik`
        : ''
      garis.bindTooltip(
        `<strong>${link.id}</strong>${link.nama ? ` · ${esc(link.nama)}` : ''} · ${LABEL_LINK[link.jenis]} ${link.dari} → ${link.ke}${labelHasil}`,
        { sticky: true },
      )
      garis.on('click', () => {
        if (modeProfil) {
          setPesan('Mode pilih profil: klik node awal atau node akhir pada jaringan, bukan link.')
        } else if (alat === 'hapus') {
          ubah({ tipe: 'hapusLink', id: link.id })
          setPilihan(null)
          setPesan(`${LABEL_LINK[link.jenis]} ${link.id} dihapus.`)
        } else if (alat === 'pilih') {
          setPilihan({ kind: 'link', id: link.id })
          if (titikBelok?.linkId !== link.id) setTitikBelok(null)
          setPanelBuka(true)
        }
      })
      // Garis tak terlihat yang lebih lebar supaya mudah diklik/disentuh.
      const hit = L.polyline(coords, { color: '#000', weight: 18, opacity: 0, bubblingMouseEvents: false })
      hit.on('click', () => garis.fire('click'))
      hit.addTo(layer)
      garis.addTo(layer)
      // Handle titik belok link terpilih (alat Pilih): seret untuk
      // memindahkan, klik kanan untuk menghapus. Titik tengah tiap segmen
      // samar; diklik/diseret menjadi titik belok baru. Selama seret garis
      // mengikuti langsung tanpa dispatch; lepas = satu langkah undo.
      // Titik belok hanya geometri, bukan junction, jadi tidak ada
      // snapping yang mengubah topologi.
      if (terpilih && alat === 'pilih') {
        const gambarUlang = (baru: [number, number][]) => {
          garis.setLatLngs(baru)
          hit.setLatLngs(baru)
        }
        link.vertices.forEach(([lng, lat], indeks) => {
          const aktif = titikBelok?.linkId === link.id && titikBelok.indeks === indeks
          const handle = L.marker([lat, lng], {
            draggable: true,
            bubblingMouseEvents: false,
            zIndexOffset: 800,
            icon: ikonTitikBelok('belok', aktif),
            title: `Titik belok ${indeks + 1} ${link.id} — seret untuk memindahkan, klik kanan untuk menghapus`,
          })
          handle.on('click', () => setTitikBelok({ linkId: link.id, indeks }))
          handle.on('contextmenu', () => {
            ubah({ tipe: 'hapusVertex', id: link.id, indeks })
            setTitikBelok(null)
            setPesan(`Titik belok ${indeks + 1} ${link.id} dihapus.`)
          })
          // Jangan ubah state saat dragstart/drag: effect gambar ulang akan
          // membuang marker yang sedang diseret. Pilihan dicatat di dragend.
          handle.on('drag', () => {
            const pos = handle.getLatLng()
            gambarUlang(coords.map((c, i) => (i === indeks + 1 ? [pos.lat, pos.lng] : c)))
          })
          handle.on('dragend', () => {
            const pos = handle.getLatLng()
            ubah({ tipe: 'geserVertex', id: link.id, indeks, lat: pos.lat, lng: pos.lng })
            setTitikBelok({ linkId: link.id, indeks })
          })
          handle.addTo(layer)
        })
        for (let segmen = 0; segmen < coords.length - 1; segmen++) {
          const [latA, lngA] = coords[segmen]
          const [latB, lngB] = coords[segmen + 1]
          const tengah: [number, number] = [(latA + latB) / 2, (lngA + lngB) / 2]
          const handle = L.marker(tengah, {
            draggable: true,
            bubblingMouseEvents: false,
            zIndexOffset: 700,
            icon: ikonTitikBelok('tengah'),
            title: `Tambah titik belok di segmen ini ${link.id} — klik atau seret`,
          })
          let terseret = false
          handle.on('dragstart', () => {
            terseret = false
          })
          handle.on('drag', () => {
            terseret = true
            const pos = handle.getLatLng()
            const baru = [...coords]
            baru.splice(segmen + 1, 0, [pos.lat, pos.lng])
            gambarUlang(baru)
          })
          handle.on('dragend', () => {
            const pos = handle.getLatLng()
            ubah({ tipe: 'tambahVertex', id: link.id, indeks: segmen, lat: pos.lat, lng: pos.lng })
            setTitikBelok({ linkId: link.id, indeks: segmen })
            setPesan(`Titik belok baru ditambahkan ke ${link.id}. Seret untuk menyesuaikan jalurnya.`)
          })
          handle.on('click', () => {
            // Klik sesudah seret sudah ditangani dragend.
            if (terseret) return
            ubah({ tipe: 'tambahVertex', id: link.id, indeks: segmen, lat: tengah[0], lng: tengah[1] })
            setTitikBelok({ linkId: link.id, indeks: segmen })
            setPesan(`Titik belok baru ditambahkan ke ${link.id}. Seret untuk menyesuaikan jalurnya.`)
          })
          handle.addTo(layer)
        }
      }
      // Penanda arah di tengah link untuk pompa/katup.
      if (link.jenis !== 'pipa') {
        const tengah = coords[Math.floor(coords.length / 2)]
        L.marker(tengah, {
          interactive: false,
          icon: L.divIcon({
            className: 'sim-page-ikon-link',
            html: `<span class="${link.jenis}">${link.jenis === 'pompa' ? 'P' : 'K'}</span>`,
            iconSize: [18, 18],
            iconAnchor: [9, 9],
          }),
        }).addTo(layer)
      }
    }

    if (draf) {
      const dari = model.nodes.find((n) => n.id === draf.dari)
      if (dari) {
        const coordsDraf: [number, number][] = [
          [dari.lat, dari.lng],
          ...draf.vertices.map(([lng, lat]) => [lat, lng] as [number, number]),
        ]
        const garisDraf = L.polyline(coordsDraf, {
          color: '#df5e3a',
          weight: 3,
          dashArray: '4 6',
          interactive: false,
        }).addTo(layer)
        // Titik belok draf bisa diseret sebelum link selesai digambar;
        // klik kanan menghapus titik itu, Backspace membatalkan titik
        // terakhir (lihat pintasan keyboard dan bilah status).
        draf.vertices.forEach(([lng, lat], indeks) => {
          const handle = L.marker([lat, lng], {
            draggable: true,
            bubblingMouseEvents: false,
            zIndexOffset: 800,
            icon: ikonTitikBelok('draf'),
            title: `Titik belok draf ${indeks + 1} — seret untuk memindahkan, klik kanan untuk menghapus`,
          })
          handle.on('drag', () => {
            const pos = handle.getLatLng()
            garisDraf.setLatLngs(coordsDraf.map((c, i) => (i === indeks + 1 ? [pos.lat, pos.lng] : c)))
          })
          handle.on('dragend', () => {
            const pos = handle.getLatLng()
            setDraf((d) =>
              d
                ? { ...d, vertices: d.vertices.map((v, i) => (i === indeks ? [pos.lng, pos.lat] : v)) }
                : d,
            )
          })
          handle.on('contextmenu', () => {
            setDraf((d) => (d ? { ...d, vertices: d.vertices.filter((_, i) => i !== indeks) } : d))
          })
          handle.addTo(layer)
        })
      }
    }

    for (const node of model.nodes) {
      const hasilNode = hasilPeta?.nodes.get(node.id)
      const terpilih = pilihan?.kind === 'node' && pilihan.id === node.id
      const dalamProfil = nodeProfil.has(node.id)
      const disorot = sorotProfil?.kind === 'node' && sorotProfil.id === node.id
      const nilaiKualitas = nilaiKualitasPeta?.get(node.id)
      const warna =
        nilaiKualitasPeta && hasilKualitas
          ? warnaKualitas(hasilKualitas.mode, nilaiKualitas ?? null)
          : hasilNode
            ? warnaTekanan(hasilNode.tekananM)
            : undefined
      const marker = L.marker([node.lat, node.lng], {
        draggable: alat === 'pilih' && !modeProfil,
        bubblingMouseEvents: false,
        zIndexOffset: 1000,
        icon: L.divIcon({
          className: 'sim-page-ikon-node',
          html: `<span class="node ${node.jenis}${terpilih ? ' terpilih' : ''}${dalamProfil ? ' profil' : ''}${disorot ? ' sorot-profil' : ''}"${warna ? ` style="background:${warna}"` : ''}>${node.id}</span>`,
          iconSize: [34, 22],
          iconAnchor: [17, 11],
        }),
      })
      const labelHasil =
        nilaiKualitasPeta && hasilKualitas
          ? `<br/>${hasilKualitas.mode === 'umur' ? `Umur air ${fmt(nilaiKualitas, 1)} jam` : `Sisa klorin ${fmt(nilaiKualitas)} mg/L`}`
          : hasilNode
            ? `<br/>${modeSkenarioAktif ? 'Skenario: ' : ''}Tekanan ${fmt(hasilNode.tekananM, 1)} m`
            : ''
      marker.bindTooltip(`<strong>${node.id}</strong>${node.nama ? ` · ${esc(node.nama)}` : ''} · ${LABEL_NODE[node.jenis]}${labelHasil}`, {
        direction: 'top',
        offset: [0, -12],
      })
      marker.on('click', () => klikNodeRef.current(node))
      marker.on('dragend', () => {
        const pos = marker.getLatLng()
        ubah({ tipe: 'geserNode', id: node.id, lat: pos.lat, lng: pos.lng })
        setPilihan({ kind: 'node', id: node.id })
        // Nilai manual tidak ditimpa: hanya node hasil deteksi/kosong yang
        // elevasinya mengikuti posisi baru.
        if (deteksiOtomatis && bolehDeteksiOtomatis(node)) {
          void deteksiElevasiNode({ ...node, lat: pos.lat, lng: pos.lng }, false)
        }
      })
      marker.addTo(layer)
    }

    if (mintaFitRef.current && model.nodes.length > 0) {
      mintaFitRef.current = false
      const batas = L.latLngBounds(model.nodes.map((n) => [n.lat, n.lng] as [number, number]))
      map.fitBounds(batas.pad(0.15), { maxZoom: 17 })
    }
  }, [model, pilihan, titikBelok, draf, hasilPeta, modeSkenarioAktif, labelWaktuPeta, alat, ubah, deteksiOtomatis, deteksiElevasiNode, profil, sorotProfil, modeProfil, nilaiKualitasPeta, hasilKualitas])

  // Pintasan keyboard: undo/redo, hapus pilihan, batalkan draf.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        ubah({ tipe: e.shiftKey ? 'redo' : 'undo' })
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault()
        ubah({ tipe: 'redo' })
      } else if (e.key === 'Escape') {
        setDraf(null)
        setPilihan(null)
        setTitikBelok(null)
        setModeProfil(false)
      } else if (e.key === 'Backspace' && draf && draf.vertices.length > 0) {
        // Batalkan titik belok draf terakhir tanpa membatalkan seluruh draf.
        e.preventDefault()
        setDraf({ ...draf, vertices: draf.vertices.slice(0, -1) })
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        titikBelok &&
        linkTerpilih &&
        titikBelok.linkId === linkTerpilih.id &&
        titikBelok.indeks < linkTerpilih.vertices.length
      ) {
        // Titik belok yang dipilih dihapus lebih dulu, bukan seluruh link.
        e.preventDefault()
        ubah({ tipe: 'hapusVertex', id: linkTerpilih.id, indeks: titikBelok.indeks })
        setTitikBelok(null)
        setPesan(`Titik belok ${titikBelok.indeks + 1} ${linkTerpilih.id} dihapus.`)
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && pilihan) {
        e.preventDefault()
        if (pilihan.kind === 'node' && nodeTerpilih) hapusNode(nodeTerpilih)
        if (pilihan.kind === 'link' && linkTerpilih) {
          ubah({ tipe: 'hapusLink', id: linkTerpilih.id })
          setPilihan(null)
          setTitikBelok(null)
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pilihan, titikBelok, draf, nodeTerpilih, linkTerpilih, hapusNode, ubah])

  // --- Aksi berkas ------------------------------------------------------------
  function modelBaru() {
    mintaGantiModel(() => {
      muatModel({ nodes: [], links: [] }, 'Model simulasi baru', 'kosong')
      setPesan('Model kosong. Tambahkan reservoir/tangki dan junction dari toolbar kiri.')
      mapRef.current?.setView(PUSAT_AWAL_PETA, ZOOM_AWAL_PETA)
    })
  }

  /** Model contoh untuk empty state: reservoir + tiga junction, siap disimulasikan. */
  function muatContoh() {
    const [lat, lng] = PUSAT_AWAL_PETA
    let contoh: ModelEditor = { nodes: [], links: [] }
    const tambahNode = (jenis: JenisNode, dLat: number, dLng: number, ubahNode: Partial<NodeEditor>) => {
      const node = { ...nodeBaru(contoh, jenis, lat + dLat, lng + dLng), ...ubahNode }
      contoh = { ...contoh, nodes: [...contoh.nodes, node] }
      return node.id
    }
    const reservoir = tambahNode('reservoir', -0.004, -0.004, { elevasiM: 25, headM: 45 })
    const j1 = tambahNode('junction', -0.001, 0, { elevasiM: 20, demandLps: 0.5 })
    const j2 = tambahNode('junction', 0.002, 0.004, { elevasiM: 18, demandLps: 0.4 })
    const j3 = tambahNode('junction', -0.002, 0.006, { elevasiM: 19, demandLps: 0.3 })
    for (const [dari, ke] of [[reservoir, j1], [j1, j2], [j1, j3]] as const) {
      contoh = { ...contoh, links: [...contoh.links, linkBaru(contoh, 'pipa', dari, ke)] }
    }
    muatModel(contoh, 'Contoh jaringan sederhana', 'contoh')
    setPesan('Model contoh dimuat. Tekan Simulasikan, atau ubah node dan pipa di peta.')
  }

  /** Muat model hasil parse .inp (sudah bujur/lintang) menjadi model editor. */
  function terapkanImporInp(parsed: ModelImpor, namaFile: string, setelahMuat?: () => void) {
    const { model: editor, peringatan } = dariModelImpor(parsed)
    mintaGantiModel(() => {
      setelahMuat?.()
      muatModel(editor, parsed.judul, 'impor', [...parsed.peringatan, ...peringatan])
      setPesan(
        `Berkas ${namaFile} dimuat: ${editor.nodes.length} node, ${editor.links.length} link.` +
          (parsed.peringatan.length + peringatan.length > 0
            ? ' Ada catatan pemuatan di panel kanan, periksa sebelum mensimulasi.'
            : ' Model bisa diedit lalu disimulasikan.'),
      )
    })
  }

  async function pilihBerkas(file: File) {
    if (!file.name.toLowerCase().endsWith('.inp')) {
      setGalat('Berkas harus berekstensi .inp (model EPANET).')
      return
    }
    try {
      const teks = await file.text()
      const parsed = parseInp(teks)
      const deteksi = deteksiJenisKoordinat(parsed)
      // Dialog pratinjau hanya bila koordinat bukan bujur/lintang atau
      // pengguna memilih mengatur posisi; impor geografis biasa dan berkas
      // tanpa koordinat berjalan seperti sebelumnya.
      if (deteksi !== null && (deteksi !== 'geografis' || aturPosisiImpor)) {
        const tengah = mapRef.current?.getCenter()
        setGalat(null)
        setPratinjauInp({
          namaFile: file.name,
          parsed,
          deteksi,
          pengaturan: pengaturanBawaan(
            deteksi,
            tengah ? { lat: tengah.lat, lng: tengah.lng } : undefined,
          ),
          modeKlikAcuan: false,
        })
        setPesan(
          `Berkas ${file.name}: periksa pratinjau posisi jaringan di peta, lalu Terapkan atau Batal. Model saat ini belum berubah.`,
        )
        return
      }
      terapkanImporInp(parsed, file.name)
    } catch (e) {
      setGalat(e instanceof InpTidakValid ? e.message : `Berkas tidak bisa dibaca: ${String(e)}`)
    }
  }

  function terapkanPratinjauInp() {
    if (!pratinjauInp) return
    try {
      const hasil = terapkanGeoreferensi(pratinjauInp.parsed, pratinjauInp.pengaturan)
      terapkanImporInp(hasil, pratinjauInp.namaFile, () => {
        setPratinjauInp(null)
        setAturPosisiImpor(false)
      })
    } catch (e) {
      setGalat(e instanceof Error ? e.message : String(e))
    }
  }

  /**
   * Unggah gambar latar denah. Berkas hanya dibaca di browser (object URL
   * sesi); tidak ada unggahan ke server dan gambar tidak ikut tersimpan
   * bersama model.
   */
  function pilihGambarLatar(file: File) {
    const galatAwal = validasiGambarLatar(file.name, file.type, file.size, 1, 1)
    if (galatAwal) {
      setGalat(galatAwal)
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const galat = validasiGambarLatar(
        file.name,
        file.type,
        file.size,
        img.naturalWidth,
        img.naturalHeight,
      )
      if (galat) {
        URL.revokeObjectURL(url)
        setGalat(galat)
        return
      }
      const map = mapRef.current
      const tengah = map?.getCenter()
      const batas = map?.getBounds()
      const lebarTampilM =
        map && tengah && batas
          ? map.distance([tengah.lat, batas.getWest()], [tengah.lat, batas.getEast()])
          : 1000
      setGambarLatar((sebelum) => {
        if (sebelum) URL.revokeObjectURL(sebelum.url)
        return {
          namaFile: file.name,
          url,
          lebarPiksel: img.naturalWidth,
          tinggiPiksel: img.naturalHeight,
          pusatLat: tengah?.lat ?? PUSAT_AWAL_PETA[0],
          pusatLng: tengah?.lng ?? PUSAT_AWAL_PETA[1],
          lebarM: Math.min(5000, Math.max(50, lebarTampilM * 0.6)),
          putaranDerajat: 0,
          transparansi: 0.7,
          terkunci: false,
        }
      })
      setGalat(null)
      setPesan(
        `Gambar latar ${file.name} ditampilkan di tengah peta. Seret untuk menggeser, atur skala/putaran/kepekatan di panel gambar, lalu kunci. Gambar hanya sesi browser dan tidak ikut tersimpan.`,
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      setGalat('Gambar latar tidak bisa dibaca; berkas mungkin rusak atau bukan PNG/JPG yang sah.')
    }
    img.src = url
  }

  function hapusGambarLatar() {
    setGambarLatar((sebelum) => {
      if (sebelum) URL.revokeObjectURL(sebelum.url)
      return null
    })
    setPesan('Gambar latar dihapus dari peta.')
  }

  async function pilihBerkasPeta(file: File) {
    try {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const parse = parseBerkasPeta(file.name, bytes)
      setGalat(null)
      setPratinjauPeta({ namaFile: file.name, parse })
    } catch (e) {
      // Model yang sedang dibuka tidak berubah bila berkas ditolak.
      setGalat(e instanceof PetaTidakValid ? e.message : `Berkas peta tidak bisa dibaca: ${String(e)}`)
    }
  }

  function terapkanImporPeta(
    mode: 'ganti' | 'tambah',
    modelImpor: ModelEditor,
    laporan: LaporanImporPeta,
    namaFile: string,
  ) {
    setPratinjauPeta(null)
    const ringkas = `${modelImpor.nodes.length} node, ${modelImpor.links.length} pipa`
    if (mode === 'ganti') {
      const judulBaru = namaFile.replace(/\.(kml|kmz|gpx)$/i, '') || 'Model impor peta'
      mintaGantiModel(() => {
        muatModel(modelImpor, judulBaru, 'imporPeta', laporan.peringatan)
        setPesan(`Peta ${namaFile} dimuat sebagai model: ${ringkas}. Periksa catatan pemuatan, lalu simulasikan.`)
      })
      return
    }
    mintaFitRef.current = true
    ubah({ tipe: 'tambahModel', model: modelImpor })
    if (model.nodes.length === 0) {
      setAsal('imporPeta')
      setJudul(namaFile.replace(/\.(kml|kmz|gpx)$/i, '') || 'Model impor peta')
    }
    setCatatan(laporan.peringatan)
    setPilihan(null)
    setDraf(null)
    setPanelBuka(true)
    setPesan(`Peta ${namaFile} ditambahkan ke model: ${ringkas}. Satu langkah Urungkan membatalkannya.`)
  }

  const muatUnitMutasi = useMutation({
    mutationFn: async (unit: Network) => {
      const jenis = JENIS_FITUR_SIMULASI.filter((t) => bolehKelola || t !== 'sr')
      const fitur = await fetchFeatures(unit.id, BBOX_CIANJUR, jenis)
      const m = bangunModel(fitur, asumsi, `Simulasi ${unit.nama}`, {
        networkId: unit.id,
        unitSpamId: unit.unit_spam_id,
        namaUnit: unit.nama,
      })
      return { m, titikSr: titikSrDariFitur(fitur) }
    },
    onSuccess: ({ m, titikSr }, unit) => {
      setDialog(null)
      mintaGantiModel(() => {
        muatModel(dariModelSimulasi(m), `Simulasi ${unit.nama}`, 'unit', [
          ...m.kesalahan,
          ...m.peringatan,
          ...(m.belumDimodelkan.length
            ? [`Belum dimodelkan hidroliknya: ${m.belumDimodelkan.map((b) => `${b.jumlah} ${b.label}`).join(', ')}. Tambahkan manual sebagai pompa/katup bila perlu.`]
            : []),
        ])
        setUnitId(unit.id)
        setTitikSrUnit({ namaUnit: unit.nama, titik: titikSr })
        setPesan(
          `Jaringan ${unit.nama} dimuat sebagai model editable: ${m.nodes.length} node, ${m.pipes.length} pipa. Periksa catatan di panel kanan sebelum mensimulasi.`,
        )
      })
    },
    onError: (e) => setGalat(e instanceof Error ? e.message : String(e)),
  })

  async function bukaTersimpan(s: SimulasiTersimpan) {
    try {
      const detail = await detailSimulasi(s.id)
      if (!detail.inp) throw new Error('Simulasi tersimpan tidak memuat teks .inp.')
      const parsed = parseInp(detail.inp)
      const { model: editor, peringatan } = dariModelImpor(parsed)
      setAsumsi({ ...ASUMSI_DEFAULT, ...detail.asumsi })
      setDialog(null)
      mintaGantiModel(() => {
        muatModel(editor, detail.nama, 'tersimpan', [...parsed.peringatan, ...peringatan])
        setUnitId(detail.network_id)
        setPesan(`Simulasi "${detail.nama}" dibuka sebagai model editable.`)
      })
    } catch (e) {
      setGalat(e instanceof Error ? e.message : String(e))
    }
  }

  async function jalankan() {
    if (validasi.kesalahan.length > 0) {
      setGalat(`Model belum bisa disimulasikan: ${validasi.kesalahan[0]}`)
      setPanelBuka(true)
      return
    }
    setBerjalan(true)
    setRekomendasi(null)
    setGalat(null)
    try {
      const { jalankanEpanet } = await import('./epanetRun')
      const inp = buatInpEditor(model, judul)
      const h = await jalankanEpanet(
        inp,
        model.nodes.map((n) => n.id),
        model.links.map((l) => l.id),
      )
      setHasil({
        hasil: h,
        sidikModel,
        csv: hasilCsv(
          model.nodes.map((n) => ({
            id: n.id,
            jenis: n.jenis,
            elevasiM: n.jenis === 'reservoir' ? n.headM : n.elevasiM,
            demandLps: h.nodes.get(n.id)?.demandLps ?? n.demandLps,
            tekananM: h.nodes.get(n.id)?.tekananM ?? null,
          })),
          model.links.map((l) => ({
            id: l.id,
            dari: l.dari,
            ke: l.ke,
            panjangM: l.jenis === 'pipa' ? panjangLinkM(model, l) : null,
            diameterMm: l.jenis === 'pompa' ? null : l.diameterMm,
            debitLps: h.pipes.get(l.id)?.debitLps ?? null,
            kecepatanMps: h.pipes.get(l.id)?.kecepatanMps ?? null,
          })),
        ),
      })
      if (umpanBalik) {
        setUmpanBalik({
          ...umpanBalik,
          analisisNyata: analisisRekomendasi(model, h, umpanBalik.ambang),
          sidikSaatSimulasi: sidikModel,
        })
      }
      setPanelBuka(true)
      setPesan('Simulasi selesai. Node diwarnai menurut tekanan, link menurut kecepatan.')
    } catch (e) {
      setGalat(
        `Simulasi gagal dijalankan: ${e instanceof Error ? e.message : String(e)}. Periksa validasi model di panel kanan, lalu coba lagi.`,
      )
    } finally {
      setBerjalan(false)
    }
  }


  /**
   * Jalankan skenario pada salinan model: pengali demand atau uji
   * gangguan. Model asli, hasil dasar, dan rekomendasi tidak berubah;
   * hasil skenario disimpan terpisah dan mode skenario diaktifkan
   * supaya peta diwarnai hasil skenario sampai pengguna keluar mode.
   */
  async function jalankanSkenario(permintaan: PermintaanSkenario) {
    if (validasi.kesalahan.length > 0) {
      setGalat(`Model belum bisa disimulasikan: ${validasi.kesalahan[0]}`)
      setPanelBuka(true)
      return
    }
    let salinan: ModelEditor | null = null
    let judulSkenario = ''
    let keterangan = ''
    if (permintaan.jenis === 'demand') {
      salinan = modelSkenarioDemand(model, permintaan.pengali)
      const label = { 'rata-rata': 'Rata-rata', 'jam-puncak': 'Jam puncak', pertumbuhan: 'Proyeksi pertumbuhan' }[
        permintaan.preset
      ]
      judulSkenario = `${label} ×${fmt(permintaan.pengali, 3)}`
      keterangan = `Demand tiap junction pada salinan dikali ${fmt(permintaan.pengali, 3)}: demand total ${fmt(demandTotal, 3)} menjadi ${fmt(demandTotal * permintaan.pengali, 3)} L/detik. Demand model asli tidak berubah.`
    } else if (permintaan.jenis === 'gangguan-pipa') {
      const gangguan = modelGangguanPipa(model, permintaan.linkId)
      if (!gangguan) {
        setGalat(`Pipa ${permintaan.linkId} tidak bisa ditutup untuk uji gangguan (tidak ada, bukan pipa, atau sudah tutup).`)
        return
      }
      salinan = gangguan.model
      judulSkenario = `Pipa ${permintaan.linkId} ditutup`
      keterangan = `Pipa ${permintaan.linkId} berstatus tutup pada salinan; demand sama dengan model asli. Model asli tidak berubah.`
    } else {
      const gangguan = modelGangguanReservoir(model, permintaan.reservoirId)
      if (!gangguan) {
        setGalat(
          `Reservoir ${permintaan.reservoirId} tidak bisa dimatikan untuk uji gangguan (bukan reservoir atau tidak ada link terbuka yang terhubung ke reservoir itu).`,
        )
        return
      }
      salinan = gangguan.model
      judulSkenario = `Reservoir ${permintaan.reservoirId} dimatikan`
      const bagian: string[] = []
      if (gangguan.linkDitutup.length > 0) bagian.push(`pipa ditutup: ${gangguan.linkDitutup.join(', ')}`)
      if (gangguan.linkDikeluarkan.length > 0) {
        bagian.push(`pompa/katup dikeluarkan dari salinan: ${gangguan.linkDikeluarkan.join(', ')}`)
      }
      keterangan = `Reservoir ${permintaan.reservoirId} dimatikan dengan menutup link yang terhubung langsung ke reservoir itu pada salinan (${bagian.join('; ')}). Demand sama dengan model asli dan model asli tidak berubah.`
    }
    if (!salinan) {
      setGalat('Skenario tidak bisa disusun dari masukan tersebut. Periksa pengali atau pilihan gangguannya.')
      return
    }
    setBerjalanSkenario(true)
    setGalat(null)
    try {
      const { jalankanEpanet } = await import('./epanetRun')
      const h = await jalankanEpanet(
        buatInpEditor(salinan, `${judul} — skenario ${judulSkenario}`),
        salinan.nodes.map((n) => n.id),
        salinan.links.map((l) => l.id),
      )
      setHasilSkenario({ judul: judulSkenario, keterangan, hasil: h, modelSalinan: salinan, sidikModel })
      setModeSkenario(true)
      setMode24(false)
      setModeKualitas(false)
      setPanelBuka(true)
      setPesan(
        `Skenario selesai: ${judulSkenario}. Peta kini diwarnai hasil skenario; hasil dasar dan rekomendasi tidak berubah. Keluar mode skenario di panel Skenario untuk kembali ke tampilan dasar.`,
      )
    } catch (e) {
      setGalat(
        `Skenario gagal dijalankan: ${e instanceof Error ? e.message : String(e)}. Bila gangguan memutus junction dari semua sumber, EPANET dapat menolak jaringan yang terputus; itu sendiri tanda daerah tersebut kehilangan pasokan pada gangguan ini. Model asli dan hasil dasar tidak berubah.`,
      )
    } finally {
      setBerjalanSkenario(false)
    }
  }

  /**
   * Jalankan simulasi 24 jam (extended period) dari .inp turunan model
   * dengan pola demand per jam dan kontrol pompa pilihan pengguna.
   * Model asli, hasil dasar, skenario, dan rekomendasi tidak berubah;
   * hasil deret waktu disimpan terpisah dan mode 24 jam diaktifkan
   * supaya peta diwarnai hasil pada titik waktu terpilih.
   */
  async function jalankan24Jam(opsi: Opsi24Jam) {
    if (validasi.kesalahan.length > 0) {
      setGalat(`Model belum bisa disimulasikan: ${validasi.kesalahan[0]}`)
      setPanelBuka(true)
      return
    }
    const kesalahanOpsi = validasiOpsi24Jam(model, opsi)
    const inp = kesalahanOpsi.length === 0 ? buatInp24Jam(model, `${judul} — simulasi 24 jam`, opsi) : null
    if (!inp) {
      setGalat(
        `Simulasi 24 jam tidak bisa disusun: ${kesalahanOpsi[0] ?? 'opsi tidak sah.'}`,
      )
      return
    }
    setBerjalan24(true)
    setGalat(null)
    try {
      const { jalankanEpanet24Jam } = await import('./epanetRun')
      const h = await jalankanEpanet24Jam(
        inp,
        model.nodes.map((n) => n.id),
        model.links.map((l) => l.id),
        model.nodes.filter((n) => n.jenis === 'tank').map((n) => n.id),
      )
      setHasil24({ hasil: h, sidikModel })
      setIndeksWaktu24(0)
      setMode24(true)
      setModeSkenario(false)
      setModeKualitas(false)
      setPanelBuka(true)
      setPesan(
        `Simulasi 24 jam selesai: ${h.jamList.length} titik waktu terbaca. Peta kini diwarnai hasil pada ${labelJam(h.jamList[0] ?? 0)}; gerakkan pemutar waktu di panel Simulasi 24 jam untuk melihat jam lain. Hasil dasar dan rekomendasi tidak berubah.`,
      )
    } catch (e) {
      setGalat(
        `Simulasi 24 jam gagal dijalankan: ${e instanceof Error ? e.message : String(e)}. Bila tangki kosong atau penuh tanpa kontrol pompa, EPANET dapat menolak jaringan yang tidak seimbang; coba aktifkan kontrol pompa atau periksa level tangki. Model asli dan hasil dasar tidak berubah.`,
      )
    } finally {
      setBerjalan24(false)
    }
  }

  /**
   * Jalankan simulasi kualitas air (umur air atau sisa klorin) dari
   * .inp turunan model dengan pola demand panel 24 jam. Model asli dan
   * hasil lain tidak berubah; hasil disimpan terpisah, mode kualitas
   * diaktifkan, dan pemutar waktu dibuka pada titik waktu terakhir.
   */
  async function jalankanKualitas(opsi: OpsiKualitas) {
    if (validasi.kesalahan.length > 0) {
      setGalat(`Model belum bisa disimulasikan: ${validasi.kesalahan[0]}`)
      setPanelBuka(true)
      return
    }
    const kesalahanOpsi = validasiOpsiKualitas(model, opsi)
    const inp =
      kesalahanOpsi.length === 0
        ? buatInpKualitas(
            model,
            `${judul} — ${opsi.mode === 'umur' ? 'umur air' : 'sisa klorin'}`,
            opsi,
          )
        : null
    if (!inp) {
      setGalat(`Simulasi kualitas tidak bisa disusun: ${kesalahanOpsi[0] ?? 'opsi tidak sah.'}`)
      return
    }
    setBerjalanKualitas(true)
    setGalat(null)
    try {
      const { jalankanEpanetKualitas } = await import('./epanetRun')
      const h = await jalankanEpanetKualitas(
        inp,
        model.nodes.map((n) => n.id),
      )
      setHasilKualitas({ hasil: h, mode: opsi.mode, sidikModel })
      setIndeksWaktuKualitas(Math.max(h.jamList.length - 1, 0))
      setModeKualitas(true)
      setMode24(false)
      setModeSkenario(false)
      setPanelBuka(true)
      setPesan(
        `Simulasi ${opsi.mode === 'umur' ? 'umur air' : 'sisa klorin'} selesai: ${h.jamList.length} titik waktu terbaca. Warna node kini menunjukkan hasil pada ${labelJam(h.jamList[h.jamList.length - 1] ?? 0)}; gerakkan pemutar waktu di panel Kualitas air untuk melihat waktu lain. Hasil dasar dan rekomendasi tidak berubah.`,
      )
    } catch (e) {
      setGalat(
        `Simulasi kualitas gagal dijalankan: ${e instanceof Error ? e.message : String(e)}. Periksa sumber air, demand, dan hubungan jaringan; tangki kosong atau penuh tanpa kontrol dapat membuat hidrolik tidak seimbang. Model asli dan hasil dasar tidak berubah.`,
      )
    } finally {
      setBerjalanKualitas(false)
    }
  }

  /** Uji varian perbaikan satu per satu di EPANET; model pengguna tidak berubah. */
  async function ujiSkenario() {
    if (!hasil || hasilBasi || !analisis || ujiProgres) return
    const varian = buatVarian(model, hasil.hasil, analisis, ambang)
    if (varian.length === 0) {
      setRekomendasi({
        sidik: sidikRekomendasi,
        daftar: [],
        rincian: [],
        ringkasan: ringkasHasilUji([], 0, false),
      })
      setPesan('Tidak ada varian perbaikan otomatis yang bisa dibuat dari temuan saat ini. Langkah manualnya ada di panel Rekomendasi.')
      return
    }
    batalUjiRef.current = false
    setUjiProgres({ selesai: 0, total: varian.length, judul: varian[0].judul })
    setGalat(null)
    const rincian: HasilUjiVarian[] = []
    try {
      const { jalankanEpanet } = await import('./epanetRun')
      for (let i = 0; i < varian.length; i++) {
        if (batalUjiRef.current) break
        const v = varian[i]
        setUjiProgres({ selesai: i, total: varian.length, judul: v.judul })
        try {
          const h = await jalankanEpanet(
            buatInpEditor(v.model, judul),
            v.model.nodes.map((n) => n.id),
            v.model.links.map((l) => l.id),
          )
          const analisisVarian = analisisRekomendasi(v.model, h, ambang)
          const penilaian = nilaiVarian(analisis, analisisVarian)
          rincian.push({
            varian: v,
            keadaan: penilaian.diterima ? 'diterima' : 'ditolak',
            analisis: analisisVarian,
            penilaian,
            galat: null,
          })
        } catch (e) {
          // Gagal teknis bukan penolakan: varian belum terbukti apa-apa.
          const mentah = e instanceof Error ? e.message : String(e)
          rincian.push({
            varian: v,
            keadaan: 'gagalTeknis',
            analisis: null,
            penilaian: null,
            galat: mentah.split('\n')[0].slice(0, 200),
          })
        }
        setUjiProgres({ selesai: i + 1, total: varian.length, judul: v.judul })
        // Beri napas ke UI di antara varian supaya progres dan tombol batal hidup.
        await new Promise((r) => setTimeout(r, 0))
      }
      const ringkasan = ringkasHasilUji(rincian, varian.length, batalUjiRef.current)
      const diterima: RekomendasiTeruji[] = rincian
        .filter((h) => h.keadaan === 'diterima' && h.analisis && h.penilaian)
        .map((h) => ({ varian: h.varian, analisis: h.analisis!, penilaian: h.penilaian! }))
        .sort((a, b) => b.penilaian.perbaikanSkor - a.penilaian.perbaikanSkor)
      setRekomendasi({ sidik: sidikRekomendasi, daftar: diterima, rincian, ringkasan })
      setPesan(
        ringkasan.dibatalkan
          ? `Uji skenario dibatalkan setelah ${ringkasan.selesai} dari ${ringkasan.total} varian. ${ringkasan.diterima} rekomendasi terbukti tetap ditampilkan.`
          : ringkasan.diterima > 0
            ? `Uji skenario selesai: ${ringkasan.diterima} rekomendasi terbukti memperbaiki dari ${ringkasan.total} varian yang diuji.`
            : `Uji skenario selesai: belum ada perbaikan otomatis yang terbukti dari ${ringkasan.total} varian. Alasan tiap varian dan langkah manualnya ada di panel Rekomendasi.`,
      )
    } finally {
      setUjiProgres(null)
    }
  }

  function terapkanRekomendasi(r: RekomendasiTeruji) {
    if (!analisis) return
    const elemen = elemenBerubahRekomendasi(model, r.varian.model)
    ubah({ tipe: 'terapkanModel', model: r.varian.model })
    setRekomendasi(null)
    setUmpanBalik({
      judul: r.varian.judul,
      tindakan: r.varian.tindakan,
      elemen,
      sidikSebelum: sidikModel,
      sidikSesudah: JSON.stringify(r.varian.model),
      ambang,
      analisisSebelum: analisis,
      analisisJanji: r.analisis,
      analisisNyata: null,
      sidikSaatSimulasi: null,
    })
    // Elemen utama yang berubah langsung terpilih dan panelnya terbuka,
    // supaya perubahan nilai terlihat tanpa pengguna mencarinya lagi.
    const utama = elemen[0]
    setTitikBelok(null)
    setPanelBuka(true)
    if (utama) {
      setPilihan({ kind: utama.kind, id: utama.id })
      const map = mapRef.current
      if (map) {
        let titik: [number, number] | null = null
        if (utama.kind === 'node') {
          const n = r.varian.model.nodes.find((x) => x.id === utama.id)
          if (n) titik = [n.lat, n.lng]
        } else {
          const l = r.varian.model.links.find((x) => x.id === utama.id)
          if (l) {
            const coords = coordsLink(r.varian.model, l)
            const tengah = coords[Math.floor(coords.length / 2)]
            if (tengah) titik = [tengah[1], tengah[0]]
          }
        }
        // Geser peta hanya bila elemen di luar layar; zoom tidak diubah.
        if (titik && !map.getBounds().contains(titik)) map.panTo(titik)
      }
    } else {
      setPilihan(null)
    }
    setPesan(`Rekomendasi diterapkan: ${r.varian.judul}. Hasil simulasi kini basi; jalankan ulang untuk melihat hasil barunya. Satu langkah Urungkan membatalkannya.`)
  }

  function fokusTemuan(t: Temuan) {
    const ada =
      t.elemenKind === 'node'
        ? model.nodes.some((n) => n.id === t.elemenId)
        : model.links.some((l) => l.id === t.elemenId)
    if (!ada) {
      setPesan(`Elemen ${t.elemenId} hanya ada pada model varian yang diuji, bukan pada model Anda, jadi tidak bisa difokuskan di peta.`)
      return
    }
    fokusElemen({ kind: t.elemenKind, id: t.elemenId })
  }

  /** Pilih elemen dan pusatkan peta padanya; dipakai temuan rekomendasi dan grafik profil. */
  function fokusElemen(p: PilihanProfil) {
    setPilihan(p)
    const map = mapRef.current
    if (!map) return
    const zoom = Math.max(map.getZoom(), 16)
    if (p.kind === 'node') {
      const n = model.nodes.find((x) => x.id === p.id)
      if (n) map.setView([n.lat, n.lng], zoom)
    } else {
      const l = model.links.find((x) => x.id === p.id)
      if (l) {
        const coords = coordsLink(model, l)
        const tengah = coords[Math.floor(coords.length / 2)]
        if (tengah) map.setView([tengah[1], tengah[0]], zoom)
      }
    }
  }

  /**
   * Sumber titik SR yang benar-benar tersedia untuk panel alokasi: titik SR
   * unit yang dimuat (satu unit penuh), dan/atau SR lapisan referensi aset
   * existing yang hanya mencakup bbox tampilan peta saat ini. Keduanya
   * hanya ada untuk peran pembaca data pelanggan.
   */
  const sumberSr = useMemo<SumberSr[]>(() => {
    const daftar: SumberSr[] = []
    if (titikSrUnit && titikSrUnit.titik.length > 0) {
      daftar.push({
        jenis: 'unit',
        label: `SR unit ${titikSrUnit.namaUnit}`,
        keterangan:
          'Titik SR dari jaringan unit SPAM yang dimuat. Demand awal model unit sudah ' +
          'dialokasikan dari titik yang sama saat pemuatan; alokasi ulang di sini mengganti ' +
          'atau melengkapinya sesuai pilihan penimpaan.',
        titik: titikSrUnit.titik,
      })
    }
    if (bolehKelola && asetReferensi.data) {
      const titikReferensi = titikSrDariFitur(asetReferensi.data)
      if (titikReferensi.length > 0) {
        daftar.push({
          jenis: 'referensi',
          label: 'SR lapisan referensi aset',
          keterangan:
            'Hanya SR yang berada di dalam tampilan peta saat ini, dari semua jaringan yang ' +
            'terlihat. SR di luar tampilan tidak ikut terhitung, jadi geser dan perbesar peta ' +
            'sampai seluruh area model terlihat sebelum mengalokasi.',
          titik: titikReferensi,
        })
      }
    }
    return daftar
  }, [titikSrUnit, bolehKelola, asetReferensi.data])

  const keteranganSrTidakAda = !bolehKelola
    ? 'Data SR tidak tersedia untuk peran Anda: titik sambungan rumah hanya dibaca peran ' +
      'pembaca data pelanggan. Pakai alokasi merata, atau isi demand junction manual.'
    : asal === 'unit'
      ? 'Unit SPAM yang dimuat tidak punya titik SR terpetakan, dan lapisan referensi aset ' +
        'tidak memuat SR di tampilan peta saat ini. Pakai alokasi merata, atau isi demand ' +
        'junction manual.'
      : 'Model ini tidak membawa data SR: model impor .inp/peta dan gambar sendiri tidak ' +
        'menyertakan titik sambungan rumah, dan lapisan referensi aset tidak memuat SR di ' +
        'tampilan peta saat ini. Muat jaringan unit SPAM, geser peta ke area model dengan ' +
        'lapisan referensi aset menyala, atau pakai alokasi merata.'

  function terapkanHasilAlokasi(hasil: HasilAlokasi, ringkas: string) {
    ubah({ tipe: 'terapkanModel', model: terapkanAlokasi(model, hasil) })
    setPesan(ringkas)
  }

  /** Klik temuan topologi: pilih elemennya dan pusatkan peta pada titik temuan. */
  function fokusTemuanTopologi(t: TemuanTopologi) {
    if (t.elemen) setPilihan(t.elemen)
    const map = mapRef.current
    if (!map) return
    if (t.titik) {
      map.setView([t.titik.lat, t.titik.lng], Math.max(map.getZoom(), 16))
    } else if (t.elemen) {
      fokusElemen(t.elemen)
    }
  }

  const inpAktif = useMemo(() => buatInpEditor(model, judul), [model, judul])
  const namaBerkas = judul.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'model-simulasi'
  const ringkasanHasil = useMemo(() => {
    if (!hasil) return null
    const tekanan = model.nodes
      .filter((n) => n.jenis === 'junction')
      .map((n) => hasil.hasil.nodes.get(n.id)?.tekananM)
      .filter((v): v is number => v !== null && v !== undefined)
    const kecepatan = model.links
      .map((l) => ({ id: l.id, v: hasil.hasil.pipes.get(l.id)?.kecepatanMps ?? null }))
      .filter((x): x is { id: string; v: number } => x.v !== null)
    const tercepat = kecepatan.reduce<{ id: string; v: number } | null>(
      (best, cur) => (Math.abs(cur.v) > Math.abs(best?.v ?? 0) ? cur : best),
      null,
    )
    return {
      tekananMinM: tekanan.length ? Math.min(...tekanan) : null,
      tekananMaksM: tekanan.length ? Math.max(...tekanan) : null,
      kecepatanMaksMps: tercepat?.v ?? null,
      linkTercepat: tercepat?.id ?? null,
    }
  }, [hasil, model])

  // --- Panel kanan: lebar seret, navigasi bagian, laporan PDF -------------
  const jepitLebarPanel = useCallback((lebar: number) => {
    const maks = Math.min(720, Math.round(window.innerWidth * 0.65))
    return Math.round(Math.min(Math.max(lebar, 340), Math.max(maks, 340)))
  }, [])

  const simpanLebarPanel = useCallback((lebar: number | null) => {
    setLebarPanel(lebar)
    try {
      if (lebar === null) localStorage.removeItem('arsgis:lebar-panel-simulasi')
      else localStorage.setItem('arsgis:lebar-panel-simulasi', String(lebar))
    } catch {
      // Pilihan lebar hanya diingat lokal; gagal simpan tidak menghalangi.
    }
  }, [])

  const mulaiSeretPanel = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    const gerak = (ev: PointerEvent) => {
      // Panel menempel di tepi kanan jendela; lebarnya jarak pointer ke tepi itu.
      setLebarPanel(jepitLebarPanel(window.innerWidth - ev.clientX))
    }
    const selesai = (ev: PointerEvent) => {
      target.removeEventListener('pointermove', gerak)
      target.removeEventListener('pointerup', selesai)
      target.removeEventListener('pointercancel', selesai)
      simpanLebarPanel(jepitLebarPanel(window.innerWidth - ev.clientX))
    }
    target.addEventListener('pointermove', gerak)
    target.addEventListener('pointerup', selesai)
    target.addEventListener('pointercancel', selesai)
  }

  const lebarPanelKini = lebarPanel ?? 460
  const tombolLebarPanel = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const langkah = e.shiftKey ? 48 : 16
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      simpanLebarPanel(jepitLebarPanel(lebarPanelKini + langkah))
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      simpanLebarPanel(jepitLebarPanel(lebarPanelKini - langkah))
    } else if (e.key === 'Home') {
      e.preventDefault()
      simpanLebarPanel(340)
    } else if (e.key === 'End') {
      e.preventDefault()
      simpanLebarPanel(jepitLebarPanel(720))
    }
  }

  const lompatBagianPanel = (id: string) => {
    setBagianAktifPanel(id)
    panelRef.current
      ?.querySelector(`#${id}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /**
   * Export PDF memuat data seluruh panel kanan saat tombol diklik,
   * termasuk bagian yang belum dijalankan (statusnya dinyatakan) dan
   * hasil basi (berlabel mencolok). Tersedia selama model tidak kosong;
   * export .rpt/CSV tetap nonaktif saat basi seperti sebelumnya.
   * jsPDF di-lazy-load di sini supaya tidak masuk bundle awal.
   */
  const unduhLaporanPdf = async () => {
    if (model.nodes.length === 0 || membuatPdf) return
    setMembuatPdf(true)
    setGalat(null)
    try {
      const keadaanBanner = umpanBalik
        ? keadaanUmpanBalik({
            sidikSekarang: sidikModel,
            sidikSebelum: umpanBalik.sidikSebelum,
            sidikSesudah: umpanBalik.sidikSesudah,
            sidikSaatSimulasi: umpanBalik.sidikSaatSimulasi,
          })
        : null
      const labelKeadaanBanner: Record<string, string> = {
        menungguSimulasi: 'Rekomendasi diterapkan, menunggu simulasi ulang untuk verifikasi.',
        selesai: 'Rekomendasi diterapkan dan terverifikasi simulasi ulang.',
        berubahLagi: 'Model diubah lagi sesudah rekomendasi diterapkan.',
        berubahLagiSelesai: 'Model diubah lagi sesudah rekomendasi diterapkan dan disimulasikan ulang.',
        dibatalkan: 'Penerapan rekomendasi dibatalkan (Urungkan).',
      }
      const laporan = bangunLaporanSimulasi({
        judul,
        asalLabel: LABEL_ASAL[asal],
        dibuatPada: new Date(),
        model,
        pilihan,
        catatan,
        validasi,
        deteksiElevasiOtomatis: deteksiOtomatis,
        asumsiTambahan:
          asal === 'unit'
            ? [
                `Asumsi pemuatan unit SPAM: demand ${fmt(asumsi.demandPerSrLps, 3)} L/detik per SR, diameter asumsi ${fmt(asumsi.diameterAsumsiMm, 0)} mm, radius SR ${fmt(asumsi.radiusSrM, 0)} m, radius sumber ${fmt(asumsi.radiusSumberM, 0)} m, toleransi snap ${fmt(asumsi.toleransiSnapM, 0)} m.`,
              ]
            : [],
        hasil: hasil?.hasil ?? null,
        hasilBasi,
        analisis,
        ambang,
        rekomendasi: rekomendasiAktif,
        harga: muatHargaSatuan(),
        umpanBalik: umpanBalik
          ? {
              judul: umpanBalik.judul,
              tindakan: umpanBalik.tindakan,
              keadaanLabel: keadaanBanner ? labelKeadaanBanner[keadaanBanner] : '',
              perbandingan: perbandinganTerapkan(
                umpanBalik.analisisSebelum,
                umpanBalik.analisisJanji,
                umpanBalik.analisisNyata,
              ),
            }
          : null,
        bagianPanel: [...bagianPanelRef.current.values()],
      })
      const { unduhLaporanPdf: unduhPdf } = await import('./laporanPdfRender')
      unduhPdf(laporan, `${namaBerkas}-laporan.pdf`)
      setPesan(
        hasilBasi
          ? 'Laporan PDF dibuat dari data panel saat ini, dengan hasil simulasi berlabel basi.'
          : 'Laporan PDF dibuat dari data seluruh panel kanan saat ini.',
      )
    } catch (e) {
      setGalat(
        `Laporan PDF gagal dibuat: ${e instanceof Error ? e.message : 'galat tidak dikenal'}. Model dan hasil simulasi tidak berubah.`,
      )
    } finally {
      setMembuatPdf(false)
    }
  }

  const bagianNavPanel: { id: string; label: string }[] = [
    { id: 'panel-bagian-model', label: pilihan ? 'Properti' : 'Model' },
    { id: 'panel-bagian-profil', label: 'Profil' },
    { id: 'panel-bagian-skenario', label: 'Skenario' },
    { id: 'panel-bagian-24-jam', label: '24 jam' },
    { id: 'panel-bagian-kualitas-air', label: 'Kualitas air' },
    { id: 'panel-bagian-alokasi', label: 'Alokasi' },
    ...(hasil ? [{ id: 'panel-bagian-hasil', label: 'Hasil' }] : []),
    ...(analisis ? [{ id: 'panel-bagian-rekomendasi', label: 'Rekomendasi' }] : []),
  ]

  return (
    <div className="sim-page">
      <header className="sim-page-bar">
        <a className="sim-page-kembali" href="/peta" aria-label="Kembali ke peta">
          <ArrowLeft size={18} aria-hidden="true" /> <span>arsgis</span>
        </a>
        <input
          className="sim-page-judul"
          aria-label="Nama model"
          value={judul}
          maxLength={120}
          onChange={(e) => {
            setJudul(e.target.value)
            setKotor(true)
          }}
        />
        <nav className="sim-page-menu sim-page-grup" aria-label="Berkas model">
          <button type="button" onClick={modelBaru}>
            <FilePlus2 size={16} aria-hidden="true" /> Baru
          </button>
          <button type="button" onClick={() => berkasRef.current?.click()}>
            <Upload size={16} aria-hidden="true" /> Impor .inp
          </button>
          <button
            type="button"
            aria-pressed={aturPosisiImpor}
            title="Selalu tampilkan pratinjau posisi sebelum berkas .inp diterapkan, termasuk yang koordinatnya sudah bujur/lintang"
            onClick={() => setAturPosisiImpor(!aturPosisiImpor)}
          >
            <LocateFixed size={16} aria-hidden="true" /> Atur posisi impor
          </button>
          <button
            type="button"
            title="Tampilkan denah PNG/JPG sebagai gambar latar sesi browser; tidak disimpan ke server"
            onClick={() => berkasGambarRef.current?.click()}
          >
            <ImagePlus size={16} aria-hidden="true" /> Gambar latar
          </button>
          <button type="button" onClick={() => berkasPetaRef.current?.click()}>
            <MapIcon size={16} aria-hidden="true" /> Impor peta KML/KMZ/GPX
          </button>
          <button type="button" onClick={() => setDialog('muatUnit')}>
            <Building2 size={16} aria-hidden="true" /> Muat unit SPAM
          </button>
          <button
            type="button"
            disabled={!bolehKelola}
            title={bolehKelola ? undefined : 'Butuh peran operator atau admin'}
            onClick={() => setDialog('tersimpan')}
          >
            <FolderOpen size={16} aria-hidden="true" /> Tersimpan
          </button>
          <button
            type="button"
            disabled={model.nodes.length === 0 || mengisiElevasi}
            title="Isi elevasi node yang masih kosong/0 dari DEM Copernicus 90 m"
            onClick={isiElevasiKosong}
          >
            <Mountain size={16} aria-hidden="true" /> {mengisiElevasi ? 'Mengisi elevasi…' : 'Isi elevasi kosong'}
          </button>
        </nav>
        <input
          ref={berkasRef}
          type="file"
          accept=".inp"
          className="sim-page-file"
          aria-label="Pilih berkas .inp"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void pilihBerkas(f)
            e.target.value = ''
          }}
        />
        <input
          ref={berkasPetaRef}
          type="file"
          accept=".kml,.kmz,.gpx"
          className="sim-page-file"
          aria-label="Pilih berkas peta KML, KMZ, atau GPX"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) void pilihBerkasPeta(f)
            e.target.value = ''
          }}
        />
        <input
          ref={berkasGambarRef}
          type="file"
          accept=".png,.jpg,.jpeg,image/png,image/jpeg"
          className="sim-page-file"
          aria-label="Pilih gambar latar denah PNG atau JPG"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) pilihGambarLatar(f)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          className="sim-page-jalan"
          disabled={berjalan || model.nodes.length === 0}
          onClick={() => void jalankan()}
        >
          <Play size={16} aria-hidden="true" /> {berjalan ? 'Menjalankan…' : 'Simulasikan'}
        </button>
        <div className="sim-page-menu sim-page-grup sim-page-grup-hasil" role="group" aria-label="Hasil model">
          <button type="button" disabled={model.nodes.length === 0} onClick={() => unduh(`${namaBerkas}.inp`, inpAktif)}>
            <Download size={16} aria-hidden="true" /> Export .inp
          </button>
          <button
            type="button"
            disabled={!bolehKelola || model.nodes.length === 0}
            title={bolehKelola ? undefined : 'Butuh peran operator atau admin'}
            onClick={() => setDialog('simpan')}
          >
            <Save size={16} aria-hidden="true" /> Simpan ke unit
          </button>
          <button
            type="button"
            disabled={!bolehKelola || model.nodes.length === 0}
            title={bolehKelola ? undefined : 'Butuh peran operator atau admin'}
            onClick={() => setDialog('aset')}
          >
            <Building2 size={16} aria-hidden="true" /> Jadikan aset
          </button>
        </div>
      </header>

      <div className="sim-page-utama">
        <div className="sim-page-alat" role="toolbar" aria-label="Alat editor model" aria-orientation="vertical">
          {ALAT.map(({ id, label, ikon: Ikon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={alat === id}
              title={label}
              onClick={() => {
                setAlat(id)
                setDraf(null)
                setTitikBelok(null)
                setModeProfil(false)
              }}
            >
              <Ikon size={19} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          <div className="sim-page-alat-pisah" />
          <button type="button" disabled={keadaan.lampau.length === 0} title="Urungkan (Ctrl+Z)" onClick={() => ubah({ tipe: 'undo' })}>
            <Undo2 size={19} aria-hidden="true" />
            <span>Urungkan</span>
          </button>
          <button type="button" disabled={keadaan.depan.length === 0} title="Ulangi (Ctrl+Y)" onClick={() => ubah({ tipe: 'redo' })}>
            <Redo2 size={19} aria-hidden="true" />
            <span>Ulangi</span>
          </button>
        </div>

        <div className="sim-page-peta-bungkus">
          <div ref={petaRef} className="sim-page-peta" aria-label="Peta editor model simulasi" />
          <div className="sim-page-peta-kontrol">
            <KotakCariLokasi
              onPilih={setPinLokasi}
              pin={pinLokasi}
              onHapusPin={() => setPinLokasi(null)}
              ambilPusatPeta={() => {
                const tengah = mapRef.current?.getCenter()
                return tengah ? { lat: tengah.lat, lng: tengah.lng } : null
              }}
            />
            <PemilihPetaDasar pilihan={pilihanPetaDasar} onPilih={pilihPetaDasar} />
            <InfoCitraEsri aktif={pilihanPetaDasar === 'satelit-esri'} bbox={bboxReferensi} />
            <div className="sim-page-referensi" role="group" aria-label="Lapisan referensi">
              <button
                type="button"
                aria-pressed={lapisanReferensi.batasDesa}
                title="Garis batas desa saja, tanpa isian warna cakupan"
                onClick={() => ubahLapisanReferensi({ batasDesa: !lapisanReferensi.batasDesa })}
              >
                Batas desa
              </button>
              <button
                type="button"
                aria-pressed={lapisanReferensi.asetExisting}
                title="Jaringan aset yang sudah terpetakan, sebagai latar pudar"
                onClick={() => ubahLapisanReferensi({ asetExisting: !lapisanReferensi.asetExisting })}
              >
                Aset existing
              </button>
            </div>
          </div>
          {(desaGeo.isError || asetReferensi.isError || bboxReferensiTerlaluLebar) && (
            <p className="sim-page-referensi-catatan" role="status">
              {bboxReferensiTerlaluLebar
                ? 'Perbesar peta untuk melihat aset existing.'
                : 'Lapisan referensi gagal dimuat; editor dan simulasi tetap bisa dipakai.'}
            </p>
          )}
          {pratinjauInp && (
            <PanelPratinjauGeoreferensi
              namaFile={pratinjauInp.namaFile}
              deteksi={pratinjauInp.deteksi}
              pengaturan={pratinjauInp.pengaturan}
              peringatan={pratinjauInp.parsed.peringatan.filter(
                (p) =>
                  pratinjauInp.pengaturan.jenis === 'geografis' ||
                  !p.startsWith('Koordinat pada berkas bukan bujur/lintang'),
              )}
              galatValidasi={validasiPengaturan(pratinjauInp.parsed, pratinjauInp.pengaturan)}
              modeKlikAcuan={pratinjauInp.modeKlikAcuan}
              onPengaturan={(pengaturan) => setPratinjauInp({ ...pratinjauInp, pengaturan })}
              onModeKlikAcuan={(aktif) => setPratinjauInp({ ...pratinjauInp, modeKlikAcuan: aktif })}
              onLihatPratinjau={lihatPratinjauInp}
              onTerapkan={terapkanPratinjauInp}
              onBatal={() => {
                setPratinjauInp(null)
                setAturPosisiImpor(false)
                setPesan(`Impor ${pratinjauInp.namaFile} dibatalkan; model tidak berubah.`)
              }}
            />
          )}
          {gambarLatar && (
            <PanelGambarLatar
              gambar={gambarLatar}
              onUbah={(sebagian) =>
                setGambarLatar((sebelum) => (sebelum ? { ...sebelum, ...sebagian } : sebelum))
              }
              onGanti={() => berkasGambarRef.current?.click()}
              onHapus={hapusGambarLatar}
            />
          )}
          {model.nodes.length === 0 && !pratinjauInp && (
            <div className="sim-page-kosong" role="status">
              <strong>Model masih kosong</strong>
              <span>
                Taruh reservoir atau tangki dan junction dari rel alat kiri, hubungkan dengan pipa, lalu
                tekan Simulasikan. Atau mulai dari model contoh.
              </span>
              <button type="button" className="sim-page-kosong-cta" onClick={muatContoh}>
                Muat contoh
              </button>
            </div>
          )}
          <button
            type="button"
            className={`sim-page-panel-toggle${panelBuka ? ' panel-buka' : ''}`}
            aria-expanded={panelBuka}
            onClick={() => setPanelBuka(!panelBuka)}
          >
            {panelBuka ? 'Tutup panel' : 'Panel properti & hasil'}
          </button>
        </div>

        <div
          className="sim-page-panel-handle"
          role="slider"
          tabIndex={0}
          aria-label="Lebar panel kanan. Seret, atau gunakan panah kiri dan kanan. Klik dua kali untuk lebar bawaan."
          aria-orientation="vertical"
          aria-valuemin={340}
          aria-valuemax={720}
          aria-valuenow={lebarPanelKini}
          aria-valuetext={`${lebarPanelKini} piksel`}
          title="Seret untuk mengubah lebar panel. Klik dua kali untuk lebar bawaan."
          onPointerDown={mulaiSeretPanel}
          onKeyDown={tombolLebarPanel}
          onDoubleClick={() => simpanLebarPanel(null)}
        />
        <aside
          ref={panelRef}
          className={`sim-page-panel${panelBuka ? ' buka' : ''}`}
          style={lebarPanel !== null ? { width: lebarPanel } : undefined}
          aria-label="Panel properti dan hasil"
        >
          <div className="sim-page-panel-nav-bungkus">
            <nav className="sim-page-panel-nav" aria-label="Bagian panel kanan">
              {bagianNavPanel.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  aria-current={bagianAktifPanel === b.id ? 'true' : undefined}
                  className={bagianAktifPanel === b.id ? 'aktif' : undefined}
                  onClick={() => lompatBagianPanel(b.id)}
                >
                  {b.label}
                </button>
              ))}
            </nav>
            <button
              type="button"
              className="sim-page-panel-pdf"
              disabled={model.nodes.length === 0 || membuatPdf}
              title="Unduh laporan PDF berisi data seluruh panel kanan saat ini"
              onClick={() => void unduhLaporanPdf()}
            >
              <FileText size={15} aria-hidden="true" /> {membuatPdf ? 'Membuat PDF…' : 'Laporan PDF'}
            </button>
          </div>
          {umpanBalik && (
            <BannerTerapkan
              umpanBalik={umpanBalik}
              sidikSekarang={sidikModel}
              berjalan={berjalan}
              bisaUlangi={keadaan.depan.length > 0}
              onJalankanUlang={() => void jalankan()}
              onUrungkan={() => ubah({ tipe: 'undo' })}
              onUlangi={() => ubah({ tipe: 'redo' })}
              onTutup={() => setUmpanBalik(null)}
            />
          )}
          {nodeTerpilih ? (
            <FormNode
              key={nodeTerpilih.id}
              node={nodeTerpilih}
              hasilTekanan={hasil && !hasilBasi ? (hasil.hasil.nodes.get(nodeTerpilih.id)?.tekananM ?? null) : null}
              onUbah={(ubahNode) => {
                if (ubahNode.id !== undefined && ubahNode.id !== nodeTerpilih.id) {
                  if (!idValid(ubahNode.id)) {
                    setGalat('ID hanya boleh huruf, angka, strip, dan garis bawah (maks 31 karakter), tanpa spasi.')
                    return
                  }
                  if (model.nodes.some((n) => n.id === ubahNode.id)) {
                    setGalat(`ID ${ubahNode.id} sudah dipakai node lain.`)
                    return
                  }
                  setPilihan({ kind: 'node', id: ubahNode.id })
                }
                setGalat(null)
                ubah({ tipe: 'ubahNode', id: nodeTerpilih.id, ubah: ubahNode })
              }}
              onHapus={() => hapusNode(nodeTerpilih)}
              onTutup={() => setPilihan(null)}
              onDeteksiElevasi={() => void deteksiElevasiNode(nodeTerpilih, true)}
              statusElevasi={statusElevasi?.id === nodeTerpilih.id ? statusElevasi.keadaan : null}
            />
          ) : linkTerpilih ? (
            <FormLink
              key={linkTerpilih.id}
              link={linkTerpilih}
              panjangM={panjangLinkM(model, linkTerpilih)}
              panjangGeodetikM={panjangLinkM(model, { ...linkTerpilih, panjangManualM: null })}
              titikBelokIndeks={
                titikBelok?.linkId === linkTerpilih.id && titikBelok.indeks < linkTerpilih.vertices.length
                  ? titikBelok.indeks
                  : null
              }
              onHapusTitikBelok={() => {
                if (titikBelok?.linkId !== linkTerpilih.id) return
                ubah({ tipe: 'hapusVertex', id: linkTerpilih.id, indeks: titikBelok.indeks })
                setPesan(`Titik belok ${titikBelok.indeks + 1} ${linkTerpilih.id} dihapus.`)
                setTitikBelok(null)
              }}
              hasilLink={hasil && !hasilBasi ? (hasil.hasil.pipes.get(linkTerpilih.id) ?? null) : null}
              onUbah={(ubahLink) => {
                if (ubahLink.id !== undefined && ubahLink.id !== linkTerpilih.id) {
                  if (!idValid(ubahLink.id)) {
                    setGalat('ID hanya boleh huruf, angka, strip, dan garis bawah (maks 31 karakter), tanpa spasi.')
                    return
                  }
                  if (model.links.some((l) => l.id === ubahLink.id)) {
                    setGalat(`ID ${ubahLink.id} sudah dipakai link lain.`)
                    return
                  }
                  setPilihan({ kind: 'link', id: ubahLink.id })
                }
                setGalat(null)
                ubah({ tipe: 'ubahLink', id: linkTerpilih.id, ubah: ubahLink })
              }}
              onHapus={() => {
                ubah({ tipe: 'hapusLink', id: linkTerpilih.id })
                setPilihan(null)
                setTitikBelok(null)
              }}
              onTutup={() => {
                setPilihan(null)
                setTitikBelok(null)
              }}
            />
          ) : (
            <section id="panel-bagian-model" aria-label="Pengaturan model">
              <h2>Model</h2>
              <p className="sim-page-muted">
                Satuan LPS (demand/debit L/detik, tekanan meter), headloss Hazen-Williams, steady-state.
                Klik elemen di peta untuk mengedit propertinya.
              </p>
              <dl className="sim-page-stat">
                <div><dt>Node</dt><dd>{model.nodes.length}</dd></div>
                <div><dt>Link</dt><dd>{model.links.length}</dd></div>
                <div><dt>Demand total</dt><dd>{fmt(demandTotal, 3)} L/detik</dd></div>
                <div><dt>Asal model</dt><dd>{LABEL_ASAL[asal]}</dd></div>
              </dl>
              <label className="sim-page-field sim-page-centang">
                <input
                  type="checkbox"
                  checked={deteksiOtomatis}
                  onChange={(e) => {
                    setDeteksiOtomatis(e.target.checked)
                    try {
                      localStorage.setItem('arsgis:deteksi-elevasi-otomatis', e.target.checked ? 'aktif' : 'mati')
                    } catch {
                      // Pilihan hanya diingat lokal; gagal simpan tidak menghalangi.
                    }
                  }}
                />
                Deteksi elevasi otomatis saat node ditaruh/digeser
              </label>
              <p className="sim-page-muted">
                Nilai yang diubah manual tidak ditimpa deteksi otomatis. {ATRIBUSI_ELEVASI}
              </p>
            </section>
          )}

          {galat && (
            <p className="sim-page-galat" role="alert">
              {galat}
            </p>
          )}
          {/* Keadaan kosong normal cukup empty state di peta; kesalahan validasi lain tetap merah. */}
          {model.nodes.length > 0 && validasi.kesalahan.map((k) => (
            <p key={k} className="sim-page-galat" role="alert">
              {k}
            </p>
          ))}
          {validasi.peringatan.map((p) => (
            <p key={p} className="sim-page-peringatan">
              {p}
            </p>
          ))}
          {catatan.length > 0 && (
            <section aria-label="Catatan pemuatan model">
              <h3>Catatan pemuatan</h3>
              {catatan.map((c) => (
                <p key={c} className="sim-page-peringatan">
                  {c}
                </p>
              ))}
            </section>
          )}

          <PanelProfilMemanjang
            model={model}
            profil={profil}
            awal={profilAwal}
            akhir={profilAkhir}
            onAwal={setProfilAwal}
            onAkhir={setProfilAkhir}
            modePilih={modeProfil}
            onModePilih={(aktif) => {
              setModeProfil(aktif)
              if (aktif) {
                setDraf(null)
                setPesan(
                  !profilAwal || (profilAwal && profilAkhir)
                    ? 'Mode pilih profil: klik node awal di peta.'
                    : `Mode pilih profil: klik node akhir di peta (awal ${profilAwal}).`,
                )
              }
            }}
            keadaanHasil={keadaanHasilProfil}
            sorot={sorotProfil}
            onSorot={setSorotProfil}
            onFokus={fokusElemen}
            namaBerkas={namaBerkas}
            onBagianLaporan={simpanBagianPanel}
          />

          <PanelSkenario
            model={model}
            keadaanDasar={!hasil ? 'belum' : hasilBasi ? 'basi' : 'segar'}
            hasil={tampilanHasilSkenario}
            hasilBasi={skenarioBasi}
            modeAktif={modeSkenarioAktif}
            berjalan={berjalan || berjalanSkenario}
            onJalankan={(permintaan) => void jalankanSkenario(permintaan)}
            onJalankanDasar={() => void jalankan()}
            onKeluarMode={() => {
              setModeSkenario(false)
              setPesan('Keluar mode skenario: warna peta kembali ke hasil dasar.')
            }}
            onTampilkanMode={() => {
              setModeSkenario(true)
              setModeKualitas(false)
            }}
            onFokusNode={(id) => fokusElemen({ kind: 'node', id })}
            onBagianLaporan={simpanBagianPanel}
          />

          <PanelSimulasi24Jam
            model={model}
            pola={pola24}
            onPola={setPola24}
            hasil={hasil24?.hasil ?? null}
            hasilBasi={hasil24Basi}
            modeAktif={mode24Aktif}
            indeksWaktu={indeksWaktu24}
            onIndeksWaktu={setIndeksWaktu24}
            berjalan={berjalan || berjalanSkenario || berjalan24}
            onJalankan={(opsi) => void jalankan24Jam(opsi)}
            onKeluarMode={() => {
              setMode24(false)
              setPesan('Keluar mode 24 jam: warna peta kembali ke hasil dasar.')
            }}
            onTampilkanMode={() => {
              setMode24(true)
              setModeSkenario(false)
              setModeKualitas(false)
            }}
            onBagianLaporan={simpanBagianPanel}
          />

          <PanelKualitasAir
            model={model}
            pola24={pola24}
            hasil={hasilKualitas}
            hasilBasi={kualitasBasi}
            modeAktif={modeKualitasAktif}
            indeksWaktu={indeksWaktuKualitas}
            onIndeksWaktu={setIndeksWaktuKualitas}
            berjalan={berjalan || berjalanSkenario || berjalan24 || berjalanKualitas}
            onJalankan={(opsi) => void jalankanKualitas(opsi)}
            onKeluarMode={() => {
              setModeKualitas(false)
              setPesan('Keluar mode kualitas: warna peta kembali ke hasil dasar.')
            }}
            onTampilkanMode={() => {
              setModeKualitas(true)
              setMode24(false)
              setModeSkenario(false)
            }}
            onFokusNode={(id) => fokusElemen({ kind: 'node', id })}
            onBagianLaporan={simpanBagianPanel}
          />

          <PanelAlokasiTopologi
            model={model}
            sidikModel={sidikModel}
            sumberSr={sumberSr}
            keteranganSrTidakAda={keteranganSrTidakAda}
            onTerapkan={terapkanHasilAlokasi}
            onFokusTemuan={fokusTemuanTopologi}
            onBagianLaporan={simpanBagianPanel}
          />

          {hasil && ringkasanHasil && (
            <section id="panel-bagian-hasil" aria-label="Hasil simulasi">
              <h2>Hasil simulasi{hasilBasi ? ' (basi)' : ''}</h2>
              {hasilBasi && (
                <p className="sim-page-peringatan">
                  Model berubah setelah simulasi terakhir; warna hasil disembunyikan. Jalankan ulang untuk hasil terbaru.
                </p>
              )}
              <dl className="sim-page-stat">
                <div><dt>Tekanan terendah</dt><dd>{fmt(ringkasanHasil.tekananMinM, 1)} m</dd></div>
                <div><dt>Tekanan tertinggi</dt><dd>{fmt(ringkasanHasil.tekananMaksM, 1)} m</dd></div>
                <div>
                  <dt>Kecepatan tertinggi</dt>
                  <dd>
                    {fmt(ringkasanHasil.kecepatanMaksMps)} m/detik
                    {ringkasanHasil.linkTercepat ? ` (${ringkasanHasil.linkTercepat})` : ''}
                  </dd>
                </div>
              </dl>
              <ul className="sim-page-legenda" aria-label="Legenda kecepatan link">
                {LEGENDA_KECEPATAN.map((l) => (
                  <li key={l.label}>
                    <span className="sim-page-swatch" style={{ background: l.warna }} aria-hidden="true" /> {l.label}
                  </li>
                ))}
              </ul>
              <ul className="sim-page-legenda" aria-label="Legenda tekanan node">
                {(
                  [
                    ['< 0 m', -1],
                    ['0–10 m', 5],
                    ['10–20 m', 15],
                    ['20–40 m', 30],
                    ['> 40 m', 50],
                  ] as [string, number][]
                ).map(([label, nilai]) => (
                  <li key={label}>
                    <span className="sim-page-swatch bulat" style={{ background: warnaTekanan(nilai) }} aria-hidden="true" />{' '}
                    {label}
                  </li>
                ))}
              </ul>

              <h3>Tabel node</h3>
              <div className="sim-page-tabel-bungkus">
                <table className="sim-page-tabel">
                  <thead>
                    <tr><th>ID</th><th>Jenis</th><th>Demand</th><th>Tekanan</th></tr>
                  </thead>
                  <tbody>
                    {model.nodes.map((n) => (
                      <tr key={n.id} onClick={() => setPilihan({ kind: 'node', id: n.id })}>
                        <td>{n.id}</td>
                        <td>{LABEL_NODE[n.jenis]}</td>
                        <td>{fmt(hasil.hasil.nodes.get(n.id)?.demandLps ?? n.demandLps, 3)}</td>
                        <td>{fmt(hasil.hasil.nodes.get(n.id)?.tekananM, 1)} m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <h3>Tabel link</h3>
              <div className="sim-page-tabel-bungkus">
                <table className="sim-page-tabel">
                  <thead>
                    <tr><th>ID</th><th>Dari → Ke</th><th>Debit</th><th>Kecepatan</th></tr>
                  </thead>
                  <tbody>
                    {model.links.map((l) => (
                      <tr key={l.id} onClick={() => setPilihan({ kind: 'link', id: l.id })}>
                        <td>{l.id}</td>
                        <td>{l.dari} → {l.ke}</td>
                        <td>{fmt(hasil.hasil.pipes.get(l.id)?.debitLps, 3)}</td>
                        <td>{fmt(hasil.hasil.pipes.get(l.id)?.kecepatanMps)} m/detik</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="sim-page-aksi">
                <button
                  type="button"
                  disabled={hasilBasi}
                  onClick={() => unduh(`${namaBerkas}.rpt`, hasil.hasil.laporan)}
                >
                  <Download size={15} aria-hidden="true" /> Laporan .rpt
                </button>
                <button
                  type="button"
                  disabled={hasilBasi}
                  onClick={() => unduh(`${namaBerkas}-hasil.csv`, hasil.csv, 'text/csv')}
                >
                  <Download size={15} aria-hidden="true" /> Hasil CSV
                </button>
                <button
                  type="button"
                  disabled={membuatPdf}
                  title={
                    hasilBasi
                      ? 'Unduh laporan PDF data panel saat ini; hasil simulasi di dalamnya berlabel basi'
                      : 'Unduh laporan PDF berisi data seluruh panel kanan saat ini'
                  }
                  onClick={() => void unduhLaporanPdf()}
                >
                  <FileText size={15} aria-hidden="true" />{' '}
                  {membuatPdf ? 'Membuat PDF…' : hasilBasi ? 'Laporan PDF (hasil basi)' : 'Laporan PDF'}
                </button>
              </div>
              <details>
                <summary>Laporan EPANET</summary>
                <pre className="sim-page-laporan">{hasil.hasil.laporan || '(laporan kosong)'}</pre>
              </details>
            </section>
          )}

          {hasil && !hasilBasi && analisis && (
            <PanelRekomendasi
              model={model}
              analisis={analisis}
              ambang={ambang}
              onAmbang={setAmbang}
              rekomendasi={rekomendasiAktif}
              ujiProgres={ujiProgres}
              onUji={() => void ujiSkenario()}
              onBatalUji={() => {
                batalUjiRef.current = true
              }}
              onFokusTemuan={fokusTemuan}
              onTerapkan={terapkanRekomendasi}
            />
          )}
        </aside>
      </div>

      <footer className="sim-page-status" role="status">
        <span>
          {modeProfil
            ? !profilAwal || (profilAwal && profilAkhir)
              ? 'Mode pilih profil: klik node awal di peta, Escape untuk batal.'
              : `Mode pilih profil: klik node akhir di peta (awal ${profilAwal}), Escape untuk batal.`
            : ALAT.find((a) => a.id === alat)?.petunjuk}
        </span>
        {draf && (
          <span>
            Menggambar {LABEL_LINK[draf.jenis].toLowerCase()} dari {draf.dari} — klik titik belok, seret
            untuk menyesuaikan, klik node akhir untuk selesai, Escape untuk batal.
            {draf.vertices.length > 0 && (
              <button
                type="button"
                className="sim-page-batal-titik"
                onClick={() => setDraf({ ...draf, vertices: draf.vertices.slice(0, -1) })}
              >
                Batalkan titik terakhir
              </button>
            )}
          </span>
        )}
        {modeSkenarioAktif && hasilSkenario && (
          <span className="sim-page-basi">Mode skenario: {hasilSkenario.judul}</span>
        )}
        {hasilBasi && <span className="sim-page-basi">Hasil basi, jalankan ulang</span>}
        {kotor && <span>Perubahan belum disimpan</span>}
        {pesan && <span>{pesan}</span>}
      </footer>

      {dialog === 'muatUnit' && (
        <DialogMuatUnit
          units={units}
          unitId={unitId}
          asumsi={asumsi}
          bolehKelola={bolehKelola}
          sibuk={muatUnitMutasi.isPending}
          onTutup={() => setDialog(null)}
          onAsumsi={setAsumsi}
          onMuat={(unit) => muatUnitMutasi.mutate(unit)}
        />
      )}
      {dialog === 'tersimpan' && (
        <DialogTersimpan
          units={units}
          unitId={unitId}
          onUnit={setUnitId}
          onTutup={() => setDialog(null)}
          onBuka={(s) => void bukaTersimpan(s)}
          onPesan={setPesan}
        />
      )}
      {dialog === 'simpan' && (
        <DialogSimpan
          units={units}
          unitId={unitId}
          judul={judul}
          onTutup={() => setDialog(null)}
          onSimpan={async (unit, nama) => {
            const s = await simpanSimulasi({
              networkId: unit.id,
              nama,
              sumber:
                asal === 'unit'
                  ? 'jaringan_arsgis'
                  : asal === 'impor'
                    ? 'impor_inp'
                    : asal === 'imporPeta'
                      ? 'impor_peta'
                      : 'gambar_sendiri',
              inp: inpAktif,
              asumsi,
              ringkasan: {
                ...(ringkasanHasil ?? {}),
                asal_model: asal,
                jumlah_node: model.nodes.length,
                jumlah_link: model.links.length,
                demand_total_lps: demandTotal,
              },
            })
            setUnitId(unit.id)
            setKotor(false)
            setDialog(null)
            setPesan(`Simulasi "${s.nama}" tersimpan untuk ${s.nama_unit ?? unit.nama}.`)
            queryClient.invalidateQueries({ queryKey: ['simulasi-tersimpan'] })
          }}
        />
      )}
      {dialog === 'aset' && (
        <DialogAset
          units={units}
          unitId={unitId}
          model={model}
          judul={judul}
          inp={inpAktif}
          onTutup={() => setDialog(null)}
          onSelesai={(pesanSelesai, unit) => {
            setDialog(null)
            setUnitId(unit.id)
            setPesan(pesanSelesai)
            queryClient.invalidateQueries({ queryKey: ['features'] })
          }}
        />
      )}
      {pratinjauPeta && (
        <DialogPratinjauPeta
          namaFile={pratinjauPeta.namaFile}
          parse={pratinjauPeta.parse}
          modelAda={model.nodes.length > 0}
          idTerpakai={[...model.nodes.map((n) => n.id), ...model.links.map((l) => l.id)]}
          onTutup={() => setPratinjauPeta(null)}
          onTerapkan={(mode, modelImpor, laporan) =>
            terapkanImporPeta(mode, modelImpor, laporan, pratinjauPeta.namaFile)
          }
        />
      )}
      {konfirmasi && (
        <KonfirmasiDialog
          judul={konfirmasi.judul}
          pesan={konfirmasi.pesan}
          labelAksi={konfirmasi.labelAksi}
          nada={konfirmasi.nada}
          onBatal={() => setKonfirmasi(null)}
          onKonfirmasi={konfirmasi.aksi}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Formulir properti
// ---------------------------------------------------------------------------

const LABEL_KEPARAHAN: Record<Temuan['keparahan'], string> = {
  kritis: 'Kritis',
  peringatan: 'Peringatan',
  info: 'Info',
}

/**
 * Banner menetap sesudah rekomendasi diterapkan: tindakan sebelum -> sesudah,
 * tombol jalankan ulang, dan perbandingan janji varian vs hasil nyata.
 * Keadaannya diturunkan dari sidik model (lihat keadaanUmpanBalik), jadi
 * edit manual, Urungkan, dan Ulangi selalu terbaca jujur.
 */
function BannerTerapkan({
  umpanBalik,
  sidikSekarang,
  berjalan,
  bisaUlangi,
  onJalankanUlang,
  onUrungkan,
  onUlangi,
  onTutup,
}: {
  umpanBalik: UmpanBalikTerapkan
  sidikSekarang: string
  berjalan: boolean
  bisaUlangi: boolean
  onJalankanUlang: () => void
  onUrungkan: () => void
  onUlangi: () => void
  onTutup: () => void
}) {
  const keadaan = keadaanUmpanBalik({
    sidikSekarang,
    sidikSebelum: umpanBalik.sidikSebelum,
    sidikSesudah: umpanBalik.sidikSesudah,
    sidikSaatSimulasi: umpanBalik.sidikSaatSimulasi,
  })
  const perbandingan = perbandinganTerapkan(
    umpanBalik.analisisSebelum,
    umpanBalik.analisisJanji,
    umpanBalik.analisisNyata,
  )
  const judul =
    keadaan === 'dibatalkan'
      ? 'Penerapan rekomendasi dibatalkan'
      : keadaan === 'selesai'
        ? 'Rekomendasi diterapkan dan terverifikasi'
        : keadaan === 'berubahLagiSelesai'
          ? 'Model berubah lagi sesudah rekomendasi diterapkan'
          : 'Rekomendasi diterapkan'
  const utama = umpanBalik.elemen[0]
  const lainnya = umpanBalik.elemen.slice(1)
  return (
    <section className="sim-page-terapkan" aria-label="Umpan balik rekomendasi diterapkan" aria-live="polite">
      <div className="sim-page-terapkan-kepala">
        <h2>{judul}</h2>
        <button type="button" aria-label="Tutup umpan balik rekomendasi" onClick={onTutup}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="sim-page-terapkan-judul">{umpanBalik.judul}</p>
      <ul className="sim-page-terapkan-tindakan">
        {umpanBalik.tindakan.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      {utama && keadaan !== 'dibatalkan' && (
        <p className="sim-page-muted">
          {utama.kind === 'link' ? 'Link' : 'Node'} {utama.id} terpilih di peta dan panel propertinya
          terbuka di bawah banner ini.
          {lainnya.length > 0 &&
            ` Elemen lain yang berubah: ${lainnya.map((e) => e.id).join(', ')}.`}
        </p>
      )}
      {keadaan === 'menungguSimulasi' && (
        <p className="sim-page-muted">
          Hasil simulasi lama kini basi. Jalankan ulang untuk membuktikan hasil barunya terhadap janji
          varian ini: tekanan terendah {fmt(perbandingan.baris[0].sebelum, 1)} m menjadi{' '}
          {fmt(perbandingan.baris[0].janji, 1)} m.
        </p>
      )}
      {keadaan === 'berubahLagi' && (
        <p className="sim-page-muted">
          Model sudah diubah lagi sesudah rekomendasi diterapkan, jadi perbandingan janji varian tidak
          lagi berlaku persis. Jalankan simulasi untuk hasil model sekarang.
        </p>
      )}
      {keadaan === 'dibatalkan' && (
        <p className="sim-page-muted">
          Model kembali seperti sebelum rekomendasi diterapkan. Hasil simulasi perlu dijalankan ulang.
        </p>
      )}
      {(keadaan === 'selesai' || keadaan === 'berubahLagiSelesai') && (
        <>
          <p className="sim-page-muted">
            {keadaan === 'selesai'
              ? perbandingan.sesuaiJanji
                ? 'Hasil simulasi ulang sesuai janji varian yang diuji.'
                : 'Hasil simulasi ulang berbeda dari janji varian yang diuji; angka nyatanya di bawah.'
              : 'Angka sesudah di bawah adalah hasil model sekarang, yang sudah termasuk perubahan manual Anda, bukan janji varian semata.'}
          </p>
          <table className="sim-page-terapkan-tabel">
            <thead>
              <tr>
                <th scope="col">Ukuran</th>
                <th scope="col">Sebelum</th>
                <th scope="col">Janji varian</th>
                <th scope="col">Hasil nyata</th>
              </tr>
            </thead>
            <tbody>
              {perbandingan.baris.map((b) => (
                <tr key={b.label}>
                  <th scope="row">{b.label}</th>
                  <td>
                    {fmt(b.sebelum, b.desimal)}
                    {b.satuan ? ` ${b.satuan}` : ''}
                  </td>
                  <td>
                    {fmt(b.janji, b.desimal)}
                    {b.satuan ? ` ${b.satuan}` : ''}
                  </td>
                  <td>
                    <strong>
                      {fmt(b.nyata, b.desimal)}
                      {b.satuan ? ` ${b.satuan}` : ''}
                    </strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      <div className="sim-page-rekomendasi-aksi">
        {(keadaan === 'menungguSimulasi' || keadaan === 'berubahLagi' || keadaan === 'dibatalkan') && (
          <button
            type="button"
            className="sim-page-terapkan-utama"
            disabled={berjalan}
            onClick={onJalankanUlang}
          >
            <Play size={15} aria-hidden="true" /> {berjalan ? 'Menjalankan…' : 'Jalankan ulang sekarang'}
          </button>
        )}
        {(keadaan === 'menungguSimulasi' || keadaan === 'selesai') && (
          <button type="button" onClick={onUrungkan}>
            <Undo2 size={15} aria-hidden="true" /> Urungkan
          </button>
        )}
        {keadaan === 'dibatalkan' && bisaUlangi && (
          <button type="button" onClick={onUlangi}>
            <Redo2 size={15} aria-hidden="true" /> Terapkan lagi
          </button>
        )}
        <button type="button" onClick={onTutup}>
          Tutup
        </button>
      </div>
    </section>
  )
}

function PanelRekomendasi({
  model,
  analisis,
  ambang,
  onAmbang,
  rekomendasi,
  ujiProgres,
  onUji,
  onBatalUji,
  onFokusTemuan,
  onTerapkan,
}: {
  /** Model awal uji; estimasi biaya diturunkan dari selisihnya dengan model varian. */
  model: ModelEditor
  analisis: AnalisisRekomendasi
  ambang: AmbangRekomendasi
  onAmbang: (a: AmbangRekomendasi) => void
  rekomendasi: { daftar: RekomendasiTeruji[]; rincian: HasilUjiVarian[]; ringkasan: RingkasanUji } | null
  ujiProgres: { selesai: number; total: number; judul: string } | null
  onUji: () => void
  onBatalUji: () => void
  onFokusTemuan: (t: Temuan) => void
  onTerapkan: (r: RekomendasiTeruji) => void
}) {
  const r = analisis.ringkasan
  const [ambangBuka, setAmbangBuka] = useState(false)
  // Opsi perbaikan hanya muncul sesudah card temuannya diklik; satu card
  // mengembang pada satu waktu, diidentifikasi kunci temuan. Temuan yang
  // hilang dari daftar (simulasi ulang, ambang berubah, terselesaikan)
  // menutup pengembangannya bersih.
  const [temuanTerbuka, setTemuanTerbuka] = useState<string | null>(null)
  const kunciTerbuka = temuanTerbukaValid(
    temuanTerbuka,
    analisis.temuan.map((t) => t.kunci),
  )
  useEffect(() => {
    if (temuanTerbuka !== kunciTerbuka) setTemuanTerbuka(kunciTerbuka)
  }, [temuanTerbuka, kunciTerbuka])
  const ubahAmbang = (kunci: keyof AmbangRekomendasi) => (v: number | null) => {
    if (v !== null && Number.isFinite(v)) onAmbang({ ...ambang, [kunci]: v })
  }
  // Harga satuan hanya mengubah estimasi tampilan, bukan sidik hasil uji:
  // mengubah harga tidak membatalkan rekomendasi yang sudah terbukti.
  const [harga, setHarga] = useState<HargaSatuan>(() => muatHargaSatuan())
  const [urutan, setUrutan] = useState<UrutanRekomendasi>('skor')
  const ubahHarga = (berikut: HargaSatuan) => {
    setHarga(berikut)
    simpanHargaSatuan(berikut)
  }
  const hargaValid = (v: number | null) => v === null || (Number.isFinite(v) && v >= 0)
  const daftarTerurut = urutkanRekomendasi(
    (rekomendasi?.daftar ?? []).map((rek) => ({
      rek,
      perbaikanSkor: rek.penilaian.perbaikanSkor,
      estimasi: estimasiBiayaVarian(model, rek.varian.model, harga),
      kenaikanTekananM: kenaikanTekananTerendahM(
        r.tekananMinM,
        rek.analisis.ringkasan.tekananMinM,
      ),
    })),
    urutan,
  )
  const manual = langkahManual(analisis)
  const ringkasan = rekomendasi?.ringkasan ?? null
  const gagalSemua = ringkasan !== null && ringkasan.diterima === 0
  const judulGagal = !ringkasan
    ? ''
    : ringkasan.tanpaVarian
      ? 'Belum ada varian perbaikan otomatis untuk temuan ini'
      : ringkasan.dibatalkan
        ? 'Uji dibatalkan sebelum semua varian selesai'
        : ringkasan.gagalTeknis > 0 && ringkasan.ditolak === 0
          ? 'Varian gagal diuji di EPANET'
          : 'Belum ada perbaikan otomatis yang terbukti'
  const rincianGagal = (rekomendasi?.rincian ?? []).filter((h) => h.keadaan !== 'diterima')
  return (
    <section id="panel-bagian-rekomendasi" aria-label="Rekomendasi perbaikan">
      <h2>
        <Lightbulb size={17} aria-hidden="true" /> Rekomendasi
      </h2>
      <p className="sim-page-muted">
        Temuan dari aturan ambang desain terhadap hasil simulasi. Rekomendasi perbaikan hanya tampil
        setelah variannya dijalankan ulang di EPANET dan terbukti memperbaiki tanpa temuan kritis baru.
      </p>
      <dl className="sim-page-stat">
        <div><dt>Kritis</dt><dd>{r.kritis}</dd></div>
        <div><dt>Peringatan</dt><dd>{r.peringatan}</dd></div>
        <div><dt>Info</dt><dd>{r.info}</dd></div>
        <div><dt>Skor pelanggaran</dt><dd>{fmt(analisis.skor, 0)}</dd></div>
      </dl>

      <details open={ambangBuka} onToggle={(e) => setAmbangBuka((e.target as HTMLDetailsElement).open)}>
        <summary>Ambang desain</summary>
        <div className="sim-page-ambang">
          <Angka label="Tekanan minimum (m)" nilai={ambang.tekananMinM} langkah={1} onUbah={ubahAmbang('tekananMinM')} />
          <Angka label="Tekanan maksimum (m)" nilai={ambang.tekananMaksM} langkah={5} onUbah={ubahAmbang('tekananMaksM')} />
          <Angka label="Kecepatan maksimum (m/detik)" nilai={ambang.kecepatanMaksMps} langkah={0.1} onUbah={ubahAmbang('kecepatanMaksMps')} />
          <Angka label="Kecepatan minimum (m/detik)" nilai={ambang.kecepatanMinMps} langkah={0.1} onUbah={ubahAmbang('kecepatanMinMps')} />
          <Angka label="Headloss maksimum (m/km)" nilai={ambang.headlossMaksMPerKm} langkah={1} onUbah={ubahAmbang('headlossMaksMPerKm')} />
        </div>
        <p className="sim-page-muted">
          Tekanan negatif selalu kritis; tekanan di atas ambang maksimum + 40 m kritis; kecepatan dan
          headloss di atas dua kali ambang kritis.
        </p>
      </details>

      <details>
        <summary>Harga satuan estimasi biaya (asumsi contoh)</summary>
        <p className="sim-page-harga-peringatan">
          Nilai awal di bawah ini ASUMSI contoh untuk membandingkan varian, bukan harga resmi, bukan
          HSPK, dan bukan harga pasar terverifikasi. Sesuaikan dengan HSPK atau kontrak setempat
          sebelum dipakai mengambil keputusan. Harga tersimpan lokal di browser ini saja; mengubahnya
          tidak membatalkan hasil uji skenario, estimasi tiap kartu dihitung ulang dari tindakan
          variannya. Kosongkan satu harga bila belum diketahui: komponen itu ditandai belum termasuk,
          bukan dianggap nol.
        </p>
        <div className="sim-page-ambang">
          {DIAMETER_HARGA_MM.map((d) => (
            <Angka
              key={d}
              label={`Pipa ${d} mm (Rp/m terpasang)`}
              nilai={harga.pipaPerMeter[d] ?? null}
              langkah={1000}
              onUbah={(v) => {
                if (hargaValid(v)) {
                  ubahHarga({ ...harga, pipaPerMeter: { ...harga.pipaPerMeter, [d]: v } })
                }
              }}
            />
          ))}
          <Angka
            label="Sisip PRV (Rp/unit terpasang)"
            nilai={harga.prvPerUnit}
            langkah={500000}
            onUbah={(v) => {
              if (hargaValid(v)) ubahHarga({ ...harga, prvPerUnit: v })
            }}
          />
          <Angka
            label="Naik head reservoir (Rp/m kenaikan per reservoir)"
            nilai={harga.headReservoirPerMeter}
            langkah={500000}
            onUbah={(v) => {
              if (hargaValid(v)) ubahHarga({ ...harga, headReservoirPerMeter: v })
            }}
          />
          <Angka
            label="Pompa baru (Rp/unit terpasang)"
            nilai={harga.pompaPerUnit}
            langkah={500000}
            onUbah={(v) => {
              if (hargaValid(v)) ubahHarga({ ...harga, pompaPerUnit: v })
            }}
          />
        </div>
        <p className="sim-page-muted">
          Harga pipa per meter terpasang mencakup material pipa, galian, pemasangan, dan urugan
          sederhana, dihitung pada diameter baru sepanjang pipa yang diubah. Harga PRV per unit
          mencakup katup, fitting, dan chamber sederhana. Harga head reservoir per meter kenaikan
          per reservoir diasumsikan linear; biaya nyata menara atau struktur biasanya tidak linear.
          Harga pompa per unit mencakup unit dan pemasangan dasar. Belum termasuk pada semua
          estimasi: {BELUM_TERMASUK_UMUM.join('; ')}.
        </p>
        <div className="sim-page-rekomendasi-aksi">
          <button type="button" onClick={() => ubahHarga(HARGA_SATUAN_ASUMSI)}>
            Kembalikan ke asumsi contoh
          </button>
        </div>
      </details>

      {analisis.temuan.length === 0 ? (
        <p className="sim-page-muted">
          Tidak ada temuan: semua junction dan pipa berada dalam ambang desain di atas pada demand
          simulasi ini. Ini bukan jaminan kecukupan di jam puncak atau pengembangan mendatang.
        </p>
      ) : (
        <>
          <h3>Temuan ({analisis.temuan.length})</h3>
          <ul className="sim-page-temuan">
            {analisis.temuan.map((t) => {
              // Opsi perbaikan baru muncul sesudah card temuan diklik. Bila
              // uji skenario belum pernah jalan, klik itu memulai uji secara
              // otomatis di latar; tombol Terapkan di dalam pengembangan
              // hanya tampil sesudah uji selesai dan hanya bila ada varian
              // terbukti yang menangani temuan ini.
              const terbuka = kunciTerbuka === t.kunci
              const ujiBermasalah =
                ringkasan !== null &&
                (ringkasan.dibatalkan ||
                  (ringkasan.diterima === 0 &&
                    ringkasan.gagalTeknis > 0 &&
                    ringkasan.ditolak === 0))
              const idOpsi = `sim-temuan-opsi-${t.kunci.replace(/[^a-zA-Z0-9_-]/g, '-')}`
              const pilihanRek = rekomendasi
                ? rekomendasiUntukTemuan(t, rekomendasi.daftar)
                : null
              const labelNilai =
                t.jenis === 'headlossTinggi'
                  ? 'headloss'
                  : t.jenis.startsWith('kecepatan')
                    ? 'kecepatan'
                    : 'tekanan'
              return (
                <li key={t.kunci} className={terbuka ? 'terbuka' : undefined}>
                  <button
                    type="button"
                    className="sim-page-temuan-fokus"
                    aria-expanded={terbuka}
                    aria-controls={idOpsi}
                    onClick={() => {
                      onFokusTemuan(t)
                      const berikut = alihTemuanTerbuka(kunciTerbuka, t.kunci)
                      setTemuanTerbuka(berikut)
                      if (perluUjiOtomatis(berikut, rekomendasi !== null, ujiProgres !== null)) {
                        onUji()
                      }
                    }}
                  >
                    <span className={`sim-page-lencana ${t.keparahan}`}>{LABEL_KEPARAHAN[t.keparahan]}</span>
                    <span className="sim-page-temuan-isi">
                      <strong>
                        {t.elemenId}
                        {t.nama ? ` · ${t.nama}` : ''}
                      </strong>{' '}
                      {fmt(t.nilai, 2)} {t.satuan} (ambang {fmt(t.ambang, 2)} {t.satuan})
                      <small>{t.penjelasan}</small>
                      <small className="sim-page-temuan-petunjuk">Opsi perbaikan</small>
                    </span>
                    <ChevronDown
                      size={16}
                      aria-hidden="true"
                      className={`sim-page-temuan-chevron${terbuka ? ' terbuka' : ''}`}
                    />
                  </button>
                  {terbuka && (
                    <div
                      id={idOpsi}
                      role="region"
                      aria-label={`Opsi perbaikan temuan ${t.elemenId}`}
                      className="sim-page-temuan-opsi"
                    >
                      {ujiProgres && !rekomendasi ? (
                        <div className="sim-page-temuan-uji-progres" aria-live="polite">
                          <p className="sim-page-temuan-uji-teks">
                            Menguji varian perbaikan di EPANET… {ujiProgres.selesai}/
                            {ujiProgres.total}: {ujiProgres.judul}. Opsi Terapkan muncul di sini
                            begitu uji selesai dan ada varian yang terbukti.
                          </p>
                          <button
                            type="button"
                            className="sim-page-temuan-uji"
                            onClick={onBatalUji}
                          >
                            Batalkan uji
                          </button>
                        </div>
                      ) : !rekomendasi ? (
                        <>
                          <p className="sim-page-temuan-uji-teks">
                            Uji skenario perbaikan belum menghasilkan rekomendasi untuk temuan
                            ini.
                          </p>
                          <button
                            type="button"
                            className="sim-page-temuan-uji"
                            onClick={onUji}
                          >
                            <FlaskConical size={15} aria-hidden="true" /> Coba uji lagi
                          </button>
                        </>
                      ) : pilihanRek ? (
                        <div className="sim-page-temuan-terapkan-bungkus">
                          <button
                            type="button"
                            className="sim-page-temuan-terapkan"
                            aria-label={`Terapkan rekomendasi untuk temuan ${t.elemenId}: ${pilihanRek.rekomendasi.varian.tindakan.join('; ')}`}
                            onClick={() => onTerapkan(pilihanRek.rekomendasi)}
                          >
                            Terapkan: {pilihanRek.rekomendasi.varian.tindakan.join('; ')}
                          </button>
                          <small className="sim-page-temuan-prediksi">
                            Prediksi:{' '}
                            {pilihanRek.nilaiPrediksi === null
                              ? 'temuan ini hilang'
                              : `${labelNilai} ${fmt(t.nilai, 2)} ${t.satuan} → ${fmt(pilihanRek.nilaiPrediksi, 2)} ${t.satuan}`}
                          </small>
                        </div>
                      ) : ujiBermasalah ? (
                        <>
                          <p className="sim-page-temuan-uji-teks">
                            {ringkasan?.dibatalkan
                              ? 'Uji skenario dibatalkan sebelum semua varian selesai, jadi belum ada rekomendasi terbukti untuk temuan ini.'
                              : 'Varian perbaikan gagal diuji di EPANET, jadi belum ada rekomendasi terbukti untuk temuan ini.'}
                          </p>
                          <button
                            type="button"
                            className="sim-page-temuan-uji"
                            disabled={ujiProgres !== null}
                            onClick={onUji}
                          >
                            <FlaskConical size={15} aria-hidden="true" /> Coba uji lagi
                          </button>
                        </>
                      ) : (
                        <p className="sim-page-temuan-belum">
                          Belum ada rekomendasi terbukti untuk temuan ini.
                        </p>
                      )}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>

          <div className="sim-page-aksi">
            <button type="button" disabled={ujiProgres !== null} onClick={onUji}>
              <FlaskConical size={15} aria-hidden="true" />{' '}
              {ujiProgres ? `Menguji varian ${ujiProgres.selesai}/${ujiProgres.total}…` : 'Uji skenario perbaikan'}
            </button>
            {ujiProgres && (
              <button type="button" onClick={onBatalUji}>
                Batalkan uji
              </button>
            )}
          </div>

          {ujiProgres && (
            <div className="sim-page-uji-progres" aria-live="polite">
              <div
                className="sim-page-uji-bar"
                role="progressbar"
                aria-label="Progres uji skenario perbaikan"
                aria-valuemin={0}
                aria-valuemax={ujiProgres.total}
                aria-valuenow={ujiProgres.selesai}
              >
                <span style={{ width: `${ujiProgres.total ? (ujiProgres.selesai / ujiProgres.total) * 100 : 0}%` }} />
              </div>
              <p>
                Menguji {Math.min(ujiProgres.selesai + 1, ujiProgres.total)} dari {ujiProgres.total}:{' '}
                {ujiProgres.judul}. Model Anda tidak berubah selama uji.
              </p>
            </div>
          )}

          {rekomendasi && ringkasan && (
            <div aria-live="polite">
              <h3>Rekomendasi teruji ({rekomendasi.daftar.length})</h3>
              <p className="sim-page-uji-ringkasan">
                {ringkasan.tanpaVarian
                  ? 'Tidak ada varian yang bisa dibuat otomatis dari temuan ini.'
                  : `${ringkasan.selesai} dari ${ringkasan.total} varian selesai diuji: ${ringkasan.diterima} terbukti, ${ringkasan.ditolak} ditolak, ${ringkasan.gagalTeknis} gagal teknis${ringkasan.dibatalkan ? ', sisanya belum diuji karena dibatalkan' : ''}.`}
              </p>

              {gagalSemua && (
                <div className="sim-page-rekomendasi-gagal">
                  <strong>{judulGagal}</strong>
                  <p>
                    {ringkasan.tanpaVarian
                      ? 'Aturan perbaikan otomatis belum mencakup pola temuan ini. Model Anda tidak berubah; gunakan langkah manual di bawah, lalu simulasikan ulang untuk membuktikan hasilnya.'
                      : ringkasan.gagalTeknis > 0 && ringkasan.ditolak === 0
                        ? 'EPANET gagal menjalankan variannya, jadi belum ada yang terbukti maupun tertolak. Model Anda tidak berubah. Coba uji ulang; bila tetap gagal, periksa validasi model dan rincian galat tiap varian di bawah.'
                        : 'Semua varian yang selesai diuji ditolak karena tidak memperbaiki skor pelanggaran atau menimbulkan temuan kritis baru. Model Anda tidak berubah. Alasan tiap varian ada di rincian bawah, dan langkah manual berikutnya sesudahnya.'}
                  </p>
                  <div className="sim-page-rekomendasi-aksi">
                    {manual.temuan && (
                      <button type="button" onClick={() => onFokusTemuan(manual.temuan!)}>
                        Lihat temuan terparah ({manual.temuan.elemenId})
                      </button>
                    )}
                    <button type="button" onClick={() => setAmbangBuka(true)}>
                      Buka ambang desain
                    </button>
                    {(ringkasan.gagalTeknis > 0 || ringkasan.dibatalkan) && (
                      <button type="button" disabled={ujiProgres !== null} onClick={onUji}>
                        Uji ulang
                      </button>
                    )}
                  </div>
                  {manual.langkah.length > 0 && (
                    <>
                      <h4>Langkah manual berikutnya</h4>
                      <p className="sim-page-muted">{manual.judul}. Saran ini belum teruji; buktikan dengan simulasi ulang sesudah perubahan manual.</p>
                      <ol className="sim-page-langkah-manual">
                        {manual.langkah.map((l) => (
                          <li key={l}>{l}</li>
                        ))}
                      </ol>
                    </>
                  )}
                </div>
              )}

              {rekomendasi.daftar.length > 0 && (
                <>
                  <label className="sim-page-field">
                    Urutan rekomendasi teruji
                    <select
                      value={urutan}
                      onChange={(e) => setUrutan(e.target.value as UrutanRekomendasi)}
                    >
                      {(Object.keys(LABEL_URUTAN) as UrutanRekomendasi[]).map((k) => (
                        <option key={k} value={k}>
                          {LABEL_URUTAN[k]}
                        </option>
                      ))}
                    </select>
                  </label>
                  {urutan !== 'skor' && (
                    <p className="sim-page-muted">
                      Estimasi yang belum lengkap ditaruh paling akhir pada urutan biaya supaya total
                      sebagian tidak tampak paling murah.
                    </p>
                  )}
                  <ul className="sim-page-rekomendasi">
                    {daftarTerurut.map(({ rek, estimasi, kenaikanTekananM }) => {
                      const sesudah = rek.analisis.ringkasan
                      return (
                        <li key={rek.varian.id}>
                          <strong>{rek.varian.judul}</strong>
                          <ul>
                            {rek.varian.tindakan.map((t) => (
                              <li key={t}>{t}</li>
                            ))}
                          </ul>
                          <p className="sim-page-muted">
                            Skor pelanggaran membaik {fmt(rek.penilaian.perbaikanSkor, 0)} poin. Temuan {r.total} → {sesudah.total} (kritis {r.kritis} → {sesudah.kritis}),
                            tekanan terendah {fmt(r.tekananMinM, 1)} m → {fmt(sesudah.tekananMinM, 1)} m,
                            tekanan tertinggi {fmt(r.tekananMaksM, 1)} m → {fmt(sesudah.tekananMaksM, 1)} m,
                            kecepatan tertinggi {fmt(r.kecepatanMaksMps)} → {fmt(sesudah.kecepatanMaksMps)}{' '}
                            m/detik.
                          </p>
                          <EstimasiBiayaKartu estimasi={estimasi} kenaikanTekananM={kenaikanTekananM} />
                          <button type="button" onClick={() => onTerapkan(rek)}>
                            Terapkan ke model
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}

              {rincianGagal.length > 0 && (
                <details className="sim-page-rincian-uji">
                  <summary>
                    Rincian varian yang tidak terbukti ({rincianGagal.length})
                  </summary>
                  <ul className="sim-page-rekomendasi">
                    {rincianGagal.map((h) => (
                      <li key={h.varian.id}>
                        <strong>{h.varian.judul}</strong>{' '}
                        <span className={`sim-page-lencana ${h.keadaan === 'gagalTeknis' ? 'kritis' : 'peringatan'}`}>
                          {h.keadaan === 'gagalTeknis' ? 'Gagal teknis' : hampirBerhasil(h) ? 'Hampir berhasil' : 'Ditolak'}
                        </span>
                        <ul>
                          {h.varian.tindakan.map((t) => (
                            <li key={t}>{t}</li>
                          ))}
                        </ul>
                        <EstimasiBiayaKartu
                          estimasi={estimasiBiayaVarian(model, h.varian.model, harga)}
                          kenaikanTekananM={
                            h.analisis
                              ? kenaikanTekananTerendahM(r.tekananMinM, h.analisis.ringkasan.tekananMinM)
                              : undefined
                          }
                        />
                        {h.keadaan === 'gagalTeknis' ? (
                          <p className="sim-page-muted">
                            EPANET gagal menjalankan varian ini, jadi hasilnya belum terbukti maupun tertolak.
                            {h.galat ? ` Detail: ${h.galat}` : ''}
                          </p>
                        ) : (
                          <>
                            <p className="sim-page-muted">
                              {h.penilaian?.alasanTolak}. Skor pelanggaran{' '}
                              {h.penilaian && h.penilaian.perbaikanSkor > 0.01
                                ? `membaik ${fmt(h.penilaian.perbaikanSkor, 0)} poin, tetapi varian tetap ditolak demi keamanan temuan kritis.`
                                : 'tidak membaik.'}
                            </p>
                            {h.penilaian && h.penilaian.kritisBaru.length > 0 && (
                              <div className="sim-page-rekomendasi-aksi">
                                {h.penilaian.kritisBaru.map((t) => (
                                  <button key={t.kunci} type="button" onClick={() => onFokusTemuan(t)}>
                                    Fokus kritis baru {t.elemenId}
                                  </button>
                                ))}
                              </div>
                            )}
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                  {ringkasan.gagalTeknis > 0 && !gagalSemua && (
                    <div className="sim-page-rekomendasi-aksi">
                      <button type="button" disabled={ujiProgres !== null} onClick={onUji}>
                        Uji ulang semua varian
                      </button>
                    </div>
                  )}
                </details>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}

/**
 * Estimasi biaya satu varian pada kartunya. Nilai ringkas tampil di muka,
 * nilai penuh di title dan rincian. kenaikanTekananM undefined berarti
 * varian gagal teknis sehingga kenaikan tidak diketahui; null berarti
 * tekanan terendah awal/varian tidak ada.
 */
function EstimasiBiayaKartu({
  estimasi,
  kenaikanTekananM,
}: {
  estimasi: EstimasiBiaya
  kenaikanTekananM: number | null | undefined
}) {
  const perKenaikan =
    kenaikanTekananM === undefined ? null : biayaPerKenaikanTekanan(estimasi, kenaikanTekananM)
  return (
    <div className="sim-page-estimasi">
      <dl className="sim-page-stat">
        <div>
          <dt>Estimasi biaya{estimasi.lengkap ? '' : ' (belum lengkap)'}</dt>
          <dd title={formatRupiah(estimasi.total)}>
            {estimasi.baris.length > 0 ? formatRupiahRingkas(estimasi.total) : 'Tidak terhitung'}
          </dd>
        </div>
        <div>
          <dt>Kenaikan tekanan terendah</dt>
          <dd>
            {kenaikanTekananM === undefined
              ? 'Tidak diketahui'
              : kenaikanTekananM === null
                ? '–'
                : `${kenaikanTekananM > 0 ? '+' : ''}${fmt(kenaikanTekananM, 1)} m`}
          </dd>
        </div>
        <div>
          <dt>Biaya per 1 m kenaikan</dt>
          <dd title={perKenaikan === null ? undefined : formatRupiah(perKenaikan)}>
            {perKenaikan === null ? '–' : formatRupiahRingkas(perKenaikan)}
          </dd>
        </div>
      </dl>
      {kenaikanTekananM !== undefined && kenaikanTekananM !== null && kenaikanTekananM <= 0.01 && (
        <p className="sim-page-muted">
          Tekanan terendah tidak naik pada varian ini, jadi biaya per kenaikan tidak dihitung.
        </p>
      )}
      {estimasi.belumTermasuk.length > 0 && (
        <p className="sim-page-estimasi-belum">
          Belum termasuk dalam total di atas: {estimasi.belumTermasuk.join('; ')}.
        </p>
      )}
      <details>
        <summary>Rincian estimasi</summary>
        {estimasi.baris.length > 0 ? (
          <ul>
            {estimasi.baris.map((b) => (
              <li key={b.label}>
                {b.label}: {b.rincian} ={' '}
                {b.subtotal === null ? 'belum terharga' : formatRupiah(b.subtotal)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="sim-page-muted">
            Tidak ada tindakan varian yang bisa dihitung dari harga satuan saat ini.
          </p>
        )}
        <p className="sim-page-muted">
          Total terhitung {formatRupiah(estimasi.total)}
          {estimasi.lengkap ? '' : ' (sebagian; lihat yang belum termasuk di atas)'} berdasarkan harga
          satuan asumsi contoh/pengaturan pengguna di panel Harga satuan, bukan harga resmi/HSPK.
          Belum termasuk: {BELUM_TERMASUK_UMUM.join('; ')}.
        </p>
        {estimasi.catatan.map((c) => (
          <p key={c} className="sim-page-muted">
            {c}
          </p>
        ))}
      </details>
    </div>
  )
}

function Angka({
  label,
  nilai,
  langkah = 1,
  onUbah,
}: {
  label: string
  nilai: number | null
  langkah?: number
  onUbah: (v: number | null) => void
}) {
  return (
    <label className="sim-page-field">
      {label}
      <input
        type="number"
        step={langkah}
        value={nilai === null ? '' : nilai}
        onChange={(e) => onUbah(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  )
}

function FormNode({
  node,
  hasilTekanan,
  onUbah,
  onHapus,
  onTutup,
  onDeteksiElevasi,
  statusElevasi,
}: {
  node: NodeEditor
  hasilTekanan: number | null
  onUbah: (ubah: Partial<NodeEditor>) => void
  onHapus: () => void
  onTutup: () => void
  onDeteksiElevasi: () => void
  statusElevasi: 'memuat' | 'gagal' | null
}) {
  const [idTeks, setIdTeks] = useState(node.id)
  return (
    <section id="panel-bagian-model" aria-label={`Properti ${LABEL_NODE[node.jenis]} ${node.id}`}>
      <div className="sim-page-panel-kepala">
        <h2>
          {LABEL_NODE[node.jenis]} {node.id}
        </h2>
        <button type="button" aria-label="Tutup properti" onClick={onTutup}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {hasilTekanan !== null && <p className="sim-page-muted">Tekanan hasil simulasi: {fmt(hasilTekanan, 1)} m</p>}
      <label className="sim-page-field">
        ID
        <input
          type="text"
          value={idTeks}
          maxLength={31}
          onChange={(e) => setIdTeks(e.target.value)}
          onBlur={() => idTeks !== node.id && onUbah({ id: idTeks.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <label className="sim-page-field">
        Nama (opsional, mis. nama asli dari peta)
        <input
          type="text"
          value={node.nama ?? ''}
          maxLength={120}
          onChange={(e) => onUbah({ nama: e.target.value || undefined })}
        />
      </label>
      {node.jenis === 'junction' && (
        <>
          <Angka label="Elevasi (m)" nilai={node.elevasiM} langkah={0.5} onUbah={(v) => onUbah({ elevasiM: v ?? 0, elevasiOtomatis: false })} />
          <Angka label="Demand (L/detik)" nilai={node.demandLps} langkah={0.1} onUbah={(v) => onUbah({ demandLps: v ?? 0 })} />
        </>
      )}
      {node.jenis === 'reservoir' && (
        <Angka label="Head (m)" nilai={node.headM} langkah={0.5} onUbah={(v) => onUbah({ headM: v ?? 0, elevasiOtomatis: false })} />
      )}
      {node.jenis === 'tank' && node.tank && (
        <>
          <Angka label="Elevasi dasar (m)" nilai={node.elevasiM} langkah={0.5} onUbah={(v) => onUbah({ elevasiM: v ?? 0, elevasiOtomatis: false })} />
          <Angka
            label="Diameter (m)"
            nilai={node.tank.diameterM}
            langkah={0.5}
            onUbah={(v) => onUbah({ tank: { ...node.tank!, diameterM: v ?? 0 } })}
          />
          <Angka
            label="Level awal (m)"
            nilai={node.tank.levelAwalM}
            langkah={0.1}
            onUbah={(v) => onUbah({ tank: { ...node.tank!, levelAwalM: v ?? 0 } })}
          />
          <Angka
            label="Level minimum (m)"
            nilai={node.tank.levelMinM}
            langkah={0.1}
            onUbah={(v) => onUbah({ tank: { ...node.tank!, levelMinM: v ?? 0 } })}
          />
          <Angka
            label="Level maksimum (m)"
            nilai={node.tank.levelMaksM}
            langkah={0.1}
            onUbah={(v) => onUbah({ tank: { ...node.tank!, levelMaksM: v ?? 0 } })}
          />
        </>
      )}
      <p className="sim-page-muted">
        Posisi {fmt(node.lat, 6)}, {fmt(node.lng, 6)}. Seret node di peta (alat Pilih) untuk memindahkannya.
      </p>
      {node.elevasiOtomatis && (node.jenis === 'reservoir' ? node.headM !== 30 : node.elevasiM !== 0) && (
        <p className="sim-page-muted">
          {node.jenis === 'reservoir' ? 'Head' : 'Elevasi'} dari {SUMBER_ELEVASI}; ubah manual bila ada data
          pengukuran, nilai manual tidak ditimpa deteksi otomatis.
        </p>
      )}
      {statusElevasi === 'memuat' && (
        <p className="sim-page-muted" role="status">Mendeteksi elevasi dari DEM…</p>
      )}
      {statusElevasi === 'gagal' && (
        <p className="sim-page-peringatan">Deteksi elevasi gagal; nilai sekarang tidak berubah.</p>
      )}
      <button
        type="button"
        className="sim-page-deteksi-elevasi"
        disabled={statusElevasi === 'memuat'}
        onClick={onDeteksiElevasi}
      >
        <Mountain size={15} aria-hidden="true" /> Deteksi elevasi
      </button>
      <p className="sim-page-muted">{ATRIBUSI_ELEVASI}</p>
      <button type="button" className="sim-page-hapus" onClick={onHapus}>
        <Trash2 size={15} aria-hidden="true" /> Hapus node
      </button>
    </section>
  )
}

function FormLink({
  link,
  panjangM,
  panjangGeodetikM,
  titikBelokIndeks,
  onHapusTitikBelok,
  hasilLink,
  onUbah,
  onHapus,
  onTutup,
}: {
  link: LinkEditor
  panjangM: number
  panjangGeodetikM: number
  titikBelokIndeks: number | null
  onHapusTitikBelok: () => void
  hasilLink: { debitLps: number | null; kecepatanMps: number | null } | null
  onUbah: (ubah: Partial<LinkEditor>) => void
  onHapus: () => void
  onTutup: () => void
}) {
  const [idTeks, setIdTeks] = useState(link.id)
  return (
    <section id="panel-bagian-model" aria-label={`Properti ${LABEL_LINK[link.jenis]} ${link.id}`}>
      <div className="sim-page-panel-kepala">
        <h2>
          {LABEL_LINK[link.jenis]} {link.id}
        </h2>
        <button type="button" aria-label="Tutup properti" onClick={onTutup}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <p className="sim-page-muted">
        {link.dari} → {link.ke}
        {hasilLink &&
          ` · debit ${fmt(hasilLink.debitLps, 3)} L/detik, kecepatan ${fmt(hasilLink.kecepatanMps)} m/detik`}
      </p>
      <label className="sim-page-field">
        ID
        <input
          type="text"
          value={idTeks}
          maxLength={31}
          onChange={(e) => setIdTeks(e.target.value)}
          onBlur={() => idTeks !== link.id && onUbah({ id: idTeks.trim() })}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <label className="sim-page-field">
        Nama (opsional, mis. nama asli dari peta)
        <input
          type="text"
          value={link.nama ?? ''}
          maxLength={120}
          onChange={(e) => onUbah({ nama: e.target.value || undefined })}
        />
      </label>
      {link.jenis === 'pipa' && (
        <>
          <Angka
            label={`Panjang manual (m), kosong = geodetik ${fmt(panjangGeodetikM, 0)} m`}
            nilai={link.panjangManualM}
            langkah={10}
            onUbah={(v) => onUbah({ panjangManualM: v })}
          />
          <Angka label="Diameter (mm)" nilai={link.diameterMm} langkah={5} onUbah={(v) => onUbah({ diameterMm: v ?? 0 })} />
          <Angka label="Kekasaran Hazen-Williams (C)" nilai={link.kekasaranC} langkah={5} onUbah={(v) => onUbah({ kekasaranC: v ?? 0 })} />
          <label className="sim-page-field">
            Status
            <select value={link.status} onChange={(e) => onUbah({ status: e.target.value as 'buka' | 'tutup' })}>
              <option value="buka">Terbuka</option>
              <option value="tutup">Tertutup</option>
            </select>
          </label>
        </>
      )}
      {link.jenis === 'pompa' && link.pompa && (
        <>
          <p className="sim-page-muted">
            Kurva pompa satu titik: head pada debit desain. EPANET menurunkan kurva penuh dari titik ini.
          </p>
          <Angka
            label="Debit desain (L/detik)"
            nilai={link.pompa.debitLps}
            langkah={1}
            onUbah={(v) => onUbah({ pompa: { ...link.pompa!, debitLps: v ?? 0 } })}
          />
          <Angka
            label="Head pada debit desain (m)"
            nilai={link.pompa.headM}
            langkah={1}
            onUbah={(v) => onUbah({ pompa: { ...link.pompa!, headM: v ?? 0 } })}
          />
        </>
      )}
      {link.jenis === 'katup' && link.katup && (
        <>
          <label className="sim-page-field">
            Jenis katup
            <select
              value={link.katup.jenis}
              onChange={(e) => onUbah({ katup: { ...link.katup!, jenis: e.target.value as 'PRV' | 'PSV' | 'TCV' } })}
            >
              <option value="PRV">PRV — penurun tekanan hilir</option>
              <option value="PSV">PSV — penahan tekanan hulu</option>
              <option value="TCV">TCV — pengatur aliran (koefisien)</option>
            </select>
          </label>
          <Angka label="Diameter (mm)" nilai={link.diameterMm} langkah={5} onUbah={(v) => onUbah({ diameterMm: v ?? 0 })} />
          <Angka
            label={link.katup.jenis === 'TCV' ? 'Setting koefisien kehilangan' : 'Setting tekanan (m)'}
            nilai={link.katup.setting}
            langkah={1}
            onUbah={(v) => onUbah({ katup: { ...link.katup!, setting: v ?? 0 } })}
          />
        </>
      )}
      <p className="sim-page-muted">
        Jalur {link.vertices.length} titik belok, panjang berlaku {fmt(panjangM, 0)} m
        {link.panjangManualM !== null && ` (manual; geodetik jalur ${fmt(panjangGeodetikM, 0)} m)`}. Seret
        titik belok di peta untuk mengubah jalur, klik atau seret titik tengah segmen untuk menambah titik
        belok, klik kanan titik belok untuk menghapusnya. Titik belok hanya bentuk jalur, bukan junction:
        menempelkannya ke pipa lain tidak menyambungkan aliran, untuk cabang tambahkan junction.
      </p>
      <button
        type="button"
        className="sim-page-hapus"
        disabled={titikBelokIndeks === null}
        title={titikBelokIndeks === null ? 'Klik titik belok di peta dulu' : undefined}
        onClick={onHapusTitikBelok}
      >
        <Trash2 size={15} aria-hidden="true" />{' '}
        {titikBelokIndeks === null
          ? 'Hapus titik belok (klik titiknya di peta dulu)'
          : `Hapus titik belok ${titikBelokIndeks + 1}`}
      </button>
      <button type="button" className="sim-page-hapus" onClick={onHapus}>
        <Trash2 size={15} aria-hidden="true" /> Hapus {LABEL_LINK[link.jenis].toLowerCase()}
      </button>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Dialog
// ---------------------------------------------------------------------------

function DialogBungkus({
  judul,
  onTutup,
  children,
}: {
  judul: string
  onTutup: () => void
  children: React.ReactNode
}) {
  return (
    <div className="impor-overlay" onKeyDown={(e) => e.key === 'Escape' && onTutup()}>
      <div role="dialog" aria-modal="true" aria-label={judul} className="impor-dialog sim-page-dialog">
        <div className="sim-page-panel-kepala">
          <h2>{judul}</h2>
          <button type="button" aria-label="Tutup dialog" onClick={onTutup} autoFocus>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

function PilihUnit({
  units,
  unitId,
  onUnit,
}: {
  units: Network[]
  unitId: number | null
  onUnit: (id: number | null) => void
}) {
  return (
    <label className="sim-page-field">
      Unit SPAM
      <select value={unitId === null ? '' : String(unitId)} onChange={(e) => onUnit(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">Pilih unit SPAM…</option>
        {units.map((n) => (
          <option key={n.id} value={n.id}>
            {n.nama}
          </option>
        ))}
      </select>
    </label>
  )
}

function DialogPratinjauPeta({
  namaFile,
  parse,
  modelAda,
  idTerpakai,
  onTutup,
  onTerapkan,
}: {
  namaFile: string
  parse: HasilParsePeta
  modelAda: boolean
  idTerpakai: string[]
  onTutup: () => void
  onTerapkan: (mode: 'ganti' | 'tambah', model: ModelEditor, laporan: LaporanImporPeta) => void
}) {
  const [asumsi, setAsumsi] = useState<AsumsiImporPeta>(ASUMSI_IMPOR_PETA_DEFAULT)
  const ganti = useMemo(() => konversiPetaKeModel(parse, asumsi), [parse, asumsi])
  const tambah = useMemo(
    () => konversiPetaKeModel(parse, asumsi, idTerpakai),
    // idTerpakai dibuat ulang tiap render induk; isinya yang menentukan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parse, asumsi, idTerpakai.join(',')],
  )
  const { laporan } = ganti
  const asumsiValid =
    asumsi.toleransiSnapM >= 0 &&
    asumsi.diameterDefaultMm > 0 &&
    asumsi.demandPerSrLps >= 0 &&
    Number.isFinite(asumsi.headReservoirDefaultM)
  const kategoriTampil = (Object.entries(laporan.titikPerKategori) as [KategoriTitik, number][]).filter(
    ([, jumlah]) => jumlah > 0,
  )
  return (
    <DialogBungkus judul={`Impor peta: ${namaFile}`} onTutup={onTutup}>
      <p className="sim-page-muted">
        Garis menjadi pipa, titik diklasifikasikan dari namanya (reservoir/RV/bronkaptering menjadi
        reservoir, SR/hidran menjadi demand, menara menjadi tangki). Periksa pratinjau dan asumsi
        sebelum model diubah; belum ada yang ditulis ke database.
      </p>
      <dl className="sim-page-stat">
        <div><dt>Garis menjadi pipa</dt><dd>{ganti.model.links.length} dari {laporan.jumlahGaris}</dd></div>
        <div><dt>Node hasil konversi</dt><dd>{ganti.model.nodes.length}</dd></div>
        <div><dt>Diameter terbaca dari nama</dt><dd>{laporan.diameterTerbaca} garis</dd></div>
        <div><dt>Diameter kosong (pakai asumsi)</dt><dd>{laporan.diameterKosong} garis</dd></div>
        <div><dt>Penggabungan snapping</dt><dd>{laporan.gabunganSnap}</dd></div>
        <div><dt>Pembelahan sambungan T</dt><dd>{laporan.pembelahanT}</dd></div>
      </dl>
      {kategoriTampil.length > 0 && (
        <p className="sim-page-muted">
          Titik per jenis: {kategoriTampil.map(([k, jumlah]) => `${jumlah} ${LABEL_KATEGORI[k]}`).join(', ')}.
        </p>
      )}
      {laporan.peringatan.map((p) => (
        <p key={p} className="sim-page-peringatan">{p}</p>
      ))}
      <Angka
        label="Toleransi snapping ujung garis/titik (m)"
        nilai={asumsi.toleransiSnapM}
        langkah={1}
        onUbah={(v) => setAsumsi({ ...asumsi, toleransiSnapM: v ?? 0 })}
      />
      <Angka
        label="Diameter asumsi garis tanpa diameter (mm)"
        nilai={asumsi.diameterDefaultMm}
        langkah={5}
        onUbah={(v) => setAsumsi({ ...asumsi, diameterDefaultMm: v ?? 0 })}
      />
      <Angka
        label="Demand per titik SR/hidran (L/detik)"
        nilai={asumsi.demandPerSrLps}
        langkah={0.001}
        onUbah={(v) => setAsumsi({ ...asumsi, demandPerSrLps: v ?? 0 })}
      />
      <Angka
        label="Head reservoir tanpa elevasi (m)"
        nilai={asumsi.headReservoirDefaultM}
        langkah={1}
        onUbah={(v) => setAsumsi({ ...asumsi, headReservoirDefaultM: v ?? 0 })}
      />
      {!asumsiValid && (
        <p className="sim-page-galat" role="alert">
          Asumsi tidak valid: toleransi dan demand tidak boleh negatif, diameter harus lebih dari 0.
        </p>
      )}
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onTutup}>
          Batal
        </button>
        {modelAda && (
          <button
            type="button"
            className="impor-btn"
            disabled={!asumsiValid || tambah.model.links.length === 0}
            onClick={() => onTerapkan('tambah', tambah.model, tambah.laporan)}
          >
            Tambahkan ke model
          </button>
        )}
        <button
          type="button"
          className="impor-btn utama"
          disabled={!asumsiValid || ganti.model.links.length === 0}
          onClick={() => onTerapkan('ganti', ganti.model, ganti.laporan)}
        >
          Ganti model
        </button>
      </div>
      {ganti.model.links.length === 0 && (
        <p className="sim-page-galat" role="alert">
          Tidak ada garis yang menjadi pipa. Periksa toleransi snapping (ujung garis mungkin tergabung
          menjadi satu node) atau gambar jaringan sebagai garis di peta sumber.
        </p>
      )}
    </DialogBungkus>
  )
}

function DialogMuatUnit({
  units,
  unitId,
  asumsi,
  bolehKelola,
  sibuk,
  onTutup,
  onAsumsi,
  onMuat,
}: {
  units: Network[]
  unitId: number | null
  asumsi: AsumsiSimulasi
  bolehKelola: boolean
  sibuk: boolean
  onTutup: () => void
  onAsumsi: (a: AsumsiSimulasi) => void
  onMuat: (unit: Network) => void
}) {
  const [pilih, setPilih] = useState<number | null>(unitId)
  const unit = units.find((n) => n.id === pilih) ?? null
  return (
    <DialogBungkus judul="Muat jaringan unit SPAM" onTutup={onTutup}>
      <p className="sim-page-muted">
        Jaringan unit disusun menjadi model (junction dari ujung pipa, SR menjadi demand) lalu bisa diedit
        bebas di halaman ini. Aset asal tidak berubah.
      </p>
      <PilihUnit units={units} unitId={pilih} onUnit={setPilih} />
      <Angka label="Demand per SR (L/detik)" nilai={asumsi.demandPerSrLps} langkah={0.001} onUbah={(v) => onAsumsi({ ...asumsi, demandPerSrLps: v ?? 0 })} />
      <Angka label="Diameter asumsi pipa kosong (mm)" nilai={asumsi.diameterAsumsiMm} langkah={5} onUbah={(v) => onAsumsi({ ...asumsi, diameterAsumsiMm: v ?? 50 })} />
      <Angka label="Head sumber manual (m)" nilai={asumsi.headSumberManualM} langkah={1} onUbah={(v) => onAsumsi({ ...asumsi, headSumberManualM: v })} />
      {!bolehKelola && (
        <>
          <p className="sim-page-muted">Peran Anda tidak membaca data sambungan rumah; isi jumlah SR manual agar demand terhitung.</p>
          <Angka label="Jumlah SR manual" nilai={asumsi.jumlahSrManual} langkah={1} onUbah={(v) => onAsumsi({ ...asumsi, jumlahSrManual: v })} />
        </>
      )}
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onTutup}>
          Kembali
        </button>
        <button type="button" className="impor-btn utama" disabled={!unit || sibuk} onClick={() => unit && onMuat(unit)}>
          {sibuk ? 'Memuat…' : 'Muat sebagai model'}
        </button>
      </div>
    </DialogBungkus>
  )
}

function DialogTersimpan({
  units,
  unitId,
  onUnit,
  onTutup,
  onBuka,
  onPesan,
}: {
  units: Network[]
  unitId: number | null
  onUnit: (id: number | null) => void
  onTutup: () => void
  onBuka: (s: SimulasiTersimpan) => void
  onPesan: (p: string) => void
}) {
  const queryClient = useQueryClient()
  const daftar = useQuery({
    queryKey: ['simulasi-tersimpan', unitId],
    queryFn: () => daftarSimulasi(unitId as number),
    enabled: unitId !== null,
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusSimulasi(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['simulasi-tersimpan', unitId] }),
    onError: (e) => onPesan(e instanceof Error ? e.message : String(e)),
  })
  return (
    <DialogBungkus judul="Simulasi tersimpan" onTutup={onTutup}>
      <PilihUnit units={units} unitId={unitId} onUnit={onUnit} />
      {unitId === null && <p className="sim-page-muted">Pilih unit untuk melihat simulasi tersimpannya.</p>}
      {daftar.isPending && unitId !== null && <p className="sim-page-muted">Memuat daftar…</p>}
      {daftar.isError && <p className="sim-page-galat">{(daftar.error as Error).message}</p>}
      {daftar.data?.length === 0 && <p className="sim-page-muted">Belum ada simulasi tersimpan untuk unit ini.</p>}
      <ul className="sim-page-daftar">
        {(daftar.data ?? []).map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => onBuka(s)}>
              <strong>{s.nama}</strong>
              <span>
                {s.sumber === 'jaringan_arsgis'
                  ? 'Jaringan arsgis'
                  : s.sumber === 'gambar_sendiri'
                    ? 'Gambar sendiri'
                    : s.sumber === 'impor_peta'
                      ? 'Impor peta'
                      : 'Impor .inp'}{' '}
                · {s.dibuat_oleh} ·{' '}
                {new Date(s.created_at).toLocaleDateString('id-ID')}
              </span>
            </button>
            <button type="button" aria-label={`Hapus simulasi ${s.nama}`} onClick={() => hapus.mutate(s.id)}>
              <Trash2 size={15} aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </DialogBungkus>
  )
}

function DialogSimpan({
  units,
  unitId,
  judul,
  onTutup,
  onSimpan,
}: {
  units: Network[]
  unitId: number | null
  judul: string
  onTutup: () => void
  onSimpan: (unit: Network, nama: string) => Promise<void>
}) {
  const [pilih, setPilih] = useState<number | null>(unitId)
  const [nama, setNama] = useState(judul)
  const [sibuk, setSibuk] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  const unit = units.find((n) => n.id === pilih) ?? null
  return (
    <DialogBungkus judul="Simpan ke unit SPAM" onTutup={onTutup}>
      <PilihUnit units={units} unitId={pilih} onUnit={setPilih} />
      <label className="sim-page-field">
        Nama simulasi
        <input type="text" value={nama} maxLength={120} onChange={(e) => setNama(e.target.value)} />
      </label>
      {galat && <p className="sim-page-galat" role="alert">{galat}</p>}
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onTutup} disabled={sibuk}>
          Kembali
        </button>
        <button
          type="button"
          className="impor-btn utama"
          disabled={!unit || sibuk || nama.trim() === ''}
          onClick={async () => {
            if (!unit) return
            setSibuk(true)
            setGalat(null)
            try {
              await onSimpan(unit, nama.trim())
            } catch (e) {
              setGalat(e instanceof Error ? e.message : String(e))
            } finally {
              setSibuk(false)
            }
          }}
        >
          {sibuk ? 'Menyimpan…' : 'Simpan'}
        </button>
      </div>
    </DialogBungkus>
  )
}

function DialogAset({
  units,
  unitId,
  model,
  judul,
  inp,
  onTutup,
  onSelesai,
}: {
  units: Network[]
  unitId: number | null
  model: ModelEditor
  judul: string
  inp: string
  onTutup: () => void
  onSelesai: (pesan: string, unit: Network) => void
}) {
  const [pilih, setPilih] = useState<number | null>(unitId)
  const [sibuk, setSibuk] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  const [duplikat, setDuplikat] = useState<ImporDuplikat | null>(null)
  const unit = units.find((n) => n.id === pilih) ?? null
  const { aset, perJenis } = useMemo(() => petakanKeAset(keModelImpor(model, judul, inp)), [model, judul, inp])
  const rincian = Object.entries(perJenis)
    .map(([jenis, jumlah]) => `${jumlah} ${LABEL_ASET[jenis] ?? jenis}`)
    .join(', ')

  async function tulis(izinkanGanda: boolean) {
    if (!unit) return
    setSibuk(true)
    setGalat(null)
    try {
      const h = await imporAsetEpanet({
        networkId: unit.id,
        namaFile: `${judul.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'model'}.inp`,
        inp,
        izinkanGanda,
        aset,
      })
      const rincianHasil = Object.entries(h.per_jenis)
        .map(([jenis, jumlah]) => `${jumlah} ${LABEL_ASET[jenis] ?? jenis}`)
        .join(', ')
      onSelesai(
        `${h.ditulis} aset ditambahkan ke ${unit.nama} (${rincianHasil})` +
          (h.dilewati_luar_batas > 0 ? `. ${h.dilewati_luar_batas} aset dilewati karena di luar batas desa unit.` : '.'),
        unit,
      )
    } catch (e) {
      if (e instanceof ImporDuplikat) setDuplikat(e)
      else setGalat(e instanceof Error ? e.message : String(e))
    } finally {
      setSibuk(false)
    }
  }

  return (
    <DialogBungkus judul="Jadikan aset unit SPAM" onTutup={onTutup}>
      <p className="sim-page-muted">
        Pratinjau: {aset.length} aset ({rincian}). Junction tanpa demand hanya menjadi ujung pipa. Aset
        existing tidak ditimpa; aset di luar batas desa unit dilewati dan dilaporkan. Periksa posisi node
        sebelum menulis, terutama model hasil impor tanpa koordinat.
      </p>
      <PilihUnit units={units} unitId={pilih} onUnit={setPilih} />
      {duplikat && (
        <>
          <p className="sim-page-galat" role="alert">{duplikat.message}</p>
          <button type="button" className="impor-btn" disabled={sibuk} onClick={() => void tulis(true)}>
            Tetap impor lagi
          </button>
        </>
      )}
      {galat && <p className="sim-page-galat" role="alert">{galat}</p>}
      <div className="impor-aksi">
        <button type="button" className="impor-btn" onClick={onTutup} disabled={sibuk}>
          Kembali
        </button>
        <button
          type="button"
          className="impor-btn utama"
          disabled={!unit || sibuk || aset.length === 0}
          onClick={() => void tulis(false)}
        >
          {sibuk ? 'Menulis…' : unit ? `Tambahkan ke ${unit.nama}` : 'Tambahkan aset'}
        </button>
      </div>
    </DialogBungkus>
  )
}
