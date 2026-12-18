import { create } from 'zustand'
import type { Geometry } from 'geojson'
import type { Bbox, FeatureType, PipeFeature, PipeFunction } from './types'
import type { DesaProps } from './cakupanApi'
import { ASET_BARU, ASET_LABEL } from './asetStyle'
import type { OverlaySimulasi } from './simulasi'
import type { HasilLokasi } from './cariLokasi'

export const LAYER_LABELS: Record<Exclude<FeatureType, 'pipa'>, string> = {
  tapping: 'Tapping pipa',
  valve: 'Katup (valve)',
  reservoir: 'Reservoir',
  sr: 'Sambungan rumah',
  bronkaptering: 'Bronkaptering',
  mata_air: 'Mata air',
  ...ASET_LABEL,
}

export const PIPE_LABELS: Record<PipeFunction, string> = {
  transmisi: 'Pipa transmisi',
  distribusi: 'Pipa distribusi',
}

// Semua layer aktif. Sambungan rumah (sr) hanya ikut diminta untuk editor dan admin (lihat App).
// Tapping dan mata air bukan data pelanggan, jadi tampil untuk semua pengunjung seperti valve dan reservoir.
// Semua jenis ikut diminta, termasuk aset baru (intake, pompa, dst.), supaya hitungan fitur
// di peta memakai definisi yang sama dengan dashboard yang menghitung semua jenis.
export const DEFAULT_LAYERS: FeatureType[] = ['tapping', 'mata_air', 'valve', 'reservoir', 'bronkaptering', 'sr', ...ASET_BARU]
export const DEFAULT_PIPE_FUNCTIONS: PipeFunction[] = ['transmisi', 'distribusi']

/**
 * Mode edit di peta. Hanya dipakai editor dan admin.
 * - tambah: menunggu klik di peta. Titik langsung membuka form; pipa mengumpulkan `titik` (lng, lat) dulu.
 * - pindah: aset asli disembunyikan dan digantikan objek yang bisa diseret.
 */
export type ModeEdit =
  | { kind: 'tambah'; jenis: FeatureType; titik: [number, number][] }
  | { kind: 'pindah'; feature: PipeFeature }
  | null

/** Form atribut yang terbuka: fitur baru dengan geometri yang sudah ditentukan, atau fitur yang diubah. */
export type FormulirAset =
  | { kind: 'buat'; jenis: FeatureType; geometry: Geometry }
  | { kind: 'ubah'; feature: PipeFeature }
  | null

type MapState = {
  networkId: number | null
  bbox: Bbox | null
  selected: PipeFeature | null
  /** Desa yang dipilih di peta cakupan. Tidak bersamaan dengan `selected`. */
  desaSelected: DesaProps | null
  cakupanOpen: boolean
  /** Fitur yang peta harus pusatkan. Berbeda dari `selected`, karena klik di peta tidak memindahkan kamera. */
  focus: PipeFeature | null
  /** Panel kiri yang terbuka: daftar layer, alat gambar, edit aset, atau tidak ada. */
  panel: 'layer' | 'alat' | 'edit' | 'simulasi' | null
  /** Alat gambar yang sedang menunggu klik di peta. */
  drawMode: 'rectangle' | 'line' | 'polygon' | null
  /** Jumlah bentuk yang sudah digambar pengguna. */
  drawnCount: number
  /** Hasil ukur terakhir (jarak/luas terformat), null bila belum ada. */
  hasilUkur: string | null
  editor: ModeEdit
  formulir: FormulirAset
  /** Jenis fitur yang ditampilkan (filter "Jenis fitur"). Semua 13 jenis aktif secara default. */
  jenisAktif: FeatureType[]
  /** Desa hasil pencarian yang peta harus pusatkan, di luar pilihan unit. */
  desaFokusId: number | null
  /** Perintah sekali jalan ke peta dari tombol kontrol (tampilan awal / lokasi saya). */
  perintahPeta: { jenis: 'awal' | 'lokasi'; n: number } | null
  /** Mode cek titik layanan: klik peta menaruh pin dan membuka panel hasil, bukan memilih fitur/desa. */
  cekTitikAktif: boolean
  /** Hasil simulasi EPANET / jaringan impor yang sedang digambar di peta. */
  simulasiOverlay: OverlaySimulasi | null
  setSimulasiOverlay: (overlay: OverlaySimulasi | null) => void
  /** Pin sementara hasil cari lokasi (alamat/koordinat), null bila tidak ada. */
  lokasiPin: HasilLokasi | null
  setLokasiPin: (pin: HasilLokasi | null) => void
  /** Titik yang sedang dicek, null bila belum ada klik. */
  titikCek: { lat: number; lng: number } | null
  setPanel: (panel: 'layer' | 'alat' | 'edit' | 'simulasi' | null) => void
  setDrawMode: (mode: 'rectangle' | 'line' | 'polygon' | null) => void
  setDrawnCount: (n: number) => void
  setHasilUkur: (s: string | null) => void
  /** Unit SPAM yang dipilih untuk filter. Null berarti semua unit. */
  setNetwork: (id: number | null) => void
  setBbox: (bbox: Bbox) => void
  select: (feature: PipeFeature | null) => void
  setFocus: (feature: PipeFeature | null) => void
  selectDesa: (desa: DesaProps | null) => void
  toggleCakupan: () => void
  setEditor: (editor: ModeEdit) => void
  setFormulir: (formulir: FormulirAset) => void
  toggleJenis: (jenis: FeatureType) => void
  setDesaFokus: (id: number | null) => void
  mintaPeta: (jenis: 'awal' | 'lokasi') => void
  setCekTitikAktif: (aktif: boolean) => void
  setTitikCek: (titik: { lat: number; lng: number } | null) => void
}

export const useMapStore = create<MapState>((set) => ({
  networkId: null,
  bbox: null,
  selected: null,
  desaSelected: null,
  cakupanOpen: false,
  focus: null,
  panel: null,
  drawMode: null,
  drawnCount: 0,
  hasilUkur: null,
  editor: null,
  formulir: null,
  jenisAktif: ['pipa', ...DEFAULT_LAYERS],
  desaFokusId: null,
  perintahPeta: null,
  cekTitikAktif: false,
  titikCek: null,
  simulasiOverlay: null,
  setSimulasiOverlay: (simulasiOverlay) => set({ simulasiOverlay }),
  lokasiPin: null,
  setLokasiPin: (lokasiPin) => set({ lokasiPin }),
  setPanel: (panel) =>
    set((s) => ({ panel: s.panel === panel ? null : panel, drawMode: null, cekTitikAktif: false, titikCek: null })),
  setDrawMode: (mode) => set({ drawMode: mode, cekTitikAktif: false, titikCek: null }),
  setDrawnCount: (n) => set({ drawnCount: n }),
  setHasilUkur: (hasilUkur) => set({ hasilUkur }),
  setNetwork: (id) => set({ networkId: id, selected: null, focus: null, editor: null, formulir: null, desaFokusId: null }),
  setBbox: (bbox) => set({ bbox }),
  select: (feature) => set({ selected: feature, desaSelected: null }),
  setFocus: (feature) => set({ focus: feature }),
  selectDesa: (desa) => set({ desaSelected: desa, selected: null }),
  toggleCakupan: () => set((s) => ({ cakupanOpen: !s.cakupanOpen })),
  setEditor: (editor) => set({ editor }),
  setFormulir: (formulir) => set({ formulir }),
  toggleJenis: (jenis) =>
    set((s) => ({
      jenisAktif: s.jenisAktif.includes(jenis) ? s.jenisAktif.filter((t) => t !== jenis) : [...s.jenisAktif, jenis],
    })),
  setDesaFokus: (id) => set({ desaFokusId: id }),
  mintaPeta: (jenis) => set((s) => ({ perintahPeta: { jenis, n: (s.perintahPeta?.n ?? 0) + 1 } })),
  // Mode cek titik menggantikan mode gambar/edit yang menunggu klik, supaya satu klik punya satu arti.
  setCekTitikAktif: (aktif) =>
    set(aktif ? { cekTitikAktif: true, drawMode: null, editor: null } : { cekTitikAktif: false, titikCek: null }),
  setTitikCek: (titikCek) => set({ titikCek }),
}))
