import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { History, MoreHorizontal, Pencil, X } from 'lucide-react'
import { fetchNetworks } from './api'
import { toastGalat, toastSukses } from './components/shared/toast'
import {
  adalahFitur,
  AsetApiError,
  buatAset,
  EntriRiwayat,
  fetchRiwayat,
  hapusAset,
  pindahAset,
  ubahAset,
} from './asetApi'
import {
  buatPayload,
  fieldUntuk,
  geometriUntuk,
  KONDISI,
  LABEL_FIELD,
  LABEL_JENIS,
  MATERIAL,
  NILAI_KOSONG,
  nilaiDari,
  selisihAtribut,
  ubahPayload,
  validasiAset,
  wajibUntuk,
  type Field,
  type NilaiForm,
} from './asetForm'
import { geometriPindah } from './asetEditing'
import { ATRIBUSI_ELEVASI, ambilElevasi, ambilElevasiSumber, labelSumberElevasi, type SumberElevasi } from './elevasi'
import { useMapStore } from './store'
import { GOLONGAN, tambahPelangganDenganSr, type Pelanggan } from './pelanggan/pelangganApi'
import { kePayloadBaru, validasiFormPelanggan, type FormPelanggan } from './pelanggan/pelangganLogika'
import type { PipeFeature } from './types'
import './aset.css'

/** Segarkan data yang bergantung pada fitur: peta, dan riwayat bila sudah terbuka. */
function segarkan(qc: QueryClient) {
  qc.invalidateQueries({ queryKey: ['features'] })
  qc.invalidateQueries({ queryKey: ['riwayat'] })
}

const NUMERIK = new Set<Field>(['diameter_mm', 'tahun_pasang', 'tahun_bangun', 'kapasitas_m3', 'debit_lps', 'elevasi_m', 'head_m', 'daya_kw', 'kedalaman_m'])

/** Form atribut untuk fitur baru (dari klik di peta) atau fitur yang sudah ada. Tampil di tepi kiri. */
export function AsetFormPanel() {
  const formulir = useMapStore((s) => s.formulir)
  const networkId = useMapStore((s) => s.networkId)
  if (!formulir) return null
  const kunci = formulir.kind === 'ubah' ? `ubah-${formulir.feature.id}` : `buat-${formulir.jenis}-${Date.now()}`
  return <FormulirIsi key={kunci} formulir={formulir} networkId={networkId} />
}

function FormulirIsi({
  formulir,
  networkId,
}: {
  formulir: NonNullable<ReturnType<typeof useMapStore.getState>['formulir']>
  networkId: number | null
}) {
  const qc = useQueryClient()
  const setFormulir = useMapStore((s) => s.setFormulir)
  const select = useMapStore((s) => s.select)
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const judulId = useId()

  const jenis = formulir.kind === 'buat' ? formulir.jenis : formulir.feature.properties.feature_type
  const unitId = formulir.kind === 'buat' ? networkId : formulir.feature.properties.network_id
  const namaUnit = networks.data?.find((n) => n.id === unitId)?.nama ?? (unitId === null ? 'belum dipilih' : `#${unitId}`)

  const awal = useMemo<NilaiForm>(
    () => (formulir.kind === 'ubah' ? nilaiDari(formulir.feature.properties) : NILAI_KOSONG),
    [formulir],
  )
  const [nilai, setNilai] = useState<NilaiForm>(awal)
  const [sumberElevasi, setSumberElevasi] = useState<SumberElevasi | null>(null)
  const [statusElevasi, setStatusElevasi] = useState<'diam' | 'memuat' | 'gagal'>('diam')
  const [coba, setCoba] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  // Tambah titik SR bisa sekalian mencatat pelanggannya dalam satu transaksi.
  const [catatPelanggan, setCatatPelanggan] = useState(false)
  const [formPelanggan, setFormPelanggan] = useState<FormPelanggan>({
    nama: '',
    alamat: '',
    nomorMeter: '',
    golongan: 'rumah_tangga',
    status: 'aktif',
    srId: null,
    kecamatan: '',
    desaId: null,
    dusun: '',
    noHp: '',
    rt: '',
    rw: '',
  })
  const denganPelanggan = formulir.kind === 'buat' && jenis === 'sr' && catatPelanggan
  const galatIsian = useMemo(() => validasiAset(jenis, nilai), [jenis, nilai])
  const wajib = new Set(wajibUntuk(jenis))

  // Titik aset untuk deteksi elevasi: geometri baru (buat) atau geometri
  // fitur existing (ubah). Garis pipa tidak punya satu elevasi titik.
  const geometriAset = formulir.kind === 'buat' ? formulir.geometry : formulir.feature.geometry
  const titikAset =
    geometriAset.type === 'Point'
      ? { lat: geometriAset.coordinates[1], lng: geometriAset.coordinates[0] }
      : null
  const adaFieldElevasi = fieldUntuk(jenis).includes('elevasi_m')

  async function deteksiElevasi(eksplisit: boolean) {
    if (!titikAset) return
    setStatusElevasi('memuat')
    const [hasil] = await ambilElevasiSumber([titikAset]).catch(() => [{ nilai: null, sumber: null }])
    const v = hasil.nilai
    if (v === null) {
      setStatusElevasi('gagal')
      return
    }
    setStatusElevasi('diam')
    setNilai((n) => {
      // Otomatis hanya mengisi yang masih kosong; nilai manual tidak ditimpa.
      if (!eksplisit && n.elevasi_m !== '') return n
      setSumberElevasi(hasil.sumber)
      return { ...n, elevasi_m: String(v).replace('.', ',') }
    })
  }

  // Isi otomatis sekali saat form dibuka bila elevasi masih kosong.
  const deteksiAwalRef = useRef(false)
  useEffect(() => {
    if (deteksiAwalRef.current) return
    deteksiAwalRef.current = true
    if (adaFieldElevasi && titikAset && awal.elevasi_m === '') void deteksiElevasi(false)
    // Hanya sekali per form; deteksiElevasi membaca keadaan awal form ini.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const simpan = useMutation<PipeFeature | Pelanggan, Error, void>({
    mutationFn: () => {
      if (formulir.kind === 'buat') {
        if (networkId === null) throw new AsetApiError(400, 'Pilih unit SPAM tujuan di header dulu.')
        if (denganPelanggan && formulir.geometry.type === 'Point') {
          const [lng, lat] = formulir.geometry.coordinates
          return tambahPelangganDenganSr(kePayloadBaru(formPelanggan, networkId, lat, lng))
        }
        return buatAset(buatPayload(jenis, formulir.geometry, nilai, networkId))
      }
      return ubahAset(formulir.feature.id, ubahPayload(jenis, awal, nilai))
    },
    onSuccess: (data) => {
      segarkan(qc)
      qc.invalidateQueries({ queryKey: ['pelanggan'] })
      qc.invalidateQueries({ queryKey: ['sr-pelanggan'] })
      toastSukses(denganPelanggan ? 'pelanggan.simpan' : formulir.kind === 'buat' ? 'aset.tambah' : 'aset.ubah')
      setFormulir(null)
      if (adalahFitur(data)) select(data)
    },
    onError: (err) => toastGalat(err),
  })

  function kirim(e: FormEvent) {
    e.preventDefault()
    setCoba(true)
    setGalat(null)
    if (denganPelanggan) {
      const salah = validasiFormPelanggan(formPelanggan, false)
      if (salah) {
        setGalat(salah)
        return
      }
    } else if (Object.keys(galatIsian).length > 0) return
    if (formulir.kind === 'ubah' && Object.keys(ubahPayload(jenis, awal, nilai)).length === 0) {
      setGalat('Tidak ada perubahan untuk disimpan.')
      return
    }
    simpan.mutate()
  }

  function batal() {
    setFormulir(null)
  }

  const judul = formulir.kind === 'buat' ? `Tambah ${LABEL_JENIS[jenis]}` : `Ubah ${LABEL_JENIS[jenis]}`
  const titikInfo =
    formulir.kind === 'buat'
      ? formulir.geometry.type === 'LineString'
        ? `Jalur pipa dari ${formulir.geometry.coordinates.length} titik.`
        : formulir.geometry.type === 'Point'
          ? `Lokasi ${formulir.geometry.coordinates[1].toFixed(5)}, ${formulir.geometry.coordinates[0].toFixed(5)}.`
          : null
      : null

  return (
    <aside className="side-panel aset-form-panel" aria-labelledby={judulId}>
      <header className="panel-head">
        <Pencil size={16} aria-hidden="true" />
        <h2 id={judulId}>{judul}</h2>
        <button type="button" aria-label="Tutup form" onClick={batal}>
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <form className="panel-body aset-form" onSubmit={kirim} noValidate>
        <p className="panel-muted">Unit SPAM: {namaUnit}</p>
        {titikInfo && <p className="panel-muted">{titikInfo}</p>}
        <p className="panel-muted">Isian bertanda * wajib diisi.</p>

        {fieldUntuk(jenis).map((f) => {
          const pesan = coba ? galatIsian[f] : undefined
          const id = `${judulId}-${f}`
          return (
            <div className="aset-field" key={f}>
              <label htmlFor={id}>
                {LABEL_FIELD[f]}
                {wajib.has(f) && <span aria-hidden="true"> *</span>}
              </label>
              <IsianField
                id={id}
                field={f}
                value={nilai[f]}
                invalid={Boolean(pesan)}
                kondisiSekarang={awal.kondisi}
                onChange={(v) => {
                  if (f === 'elevasi_m') setSumberElevasi(null)
                  setNilai((n) => ({ ...n, [f]: v }))
                }}
              />
              {f === 'elevasi_m' && titikAset && (
                <span className="aset-elevasi">
                  {sumberElevasi !== null && nilai.elevasi_m !== '' && (
                    <span className="panel-muted">Dari {labelSumberElevasi(sumberElevasi)}; ubah manual bila ada data pengukuran.</span>
                  )}
                  {statusElevasi === 'memuat' && (
                    <span className="panel-muted" role="status">Mendeteksi elevasi dari DEM…</span>
                  )}
                  {statusElevasi === 'gagal' && (
                    <span className="panel-muted">Deteksi elevasi gagal; isi manual bila perlu.</span>
                  )}
                  <button
                    type="button"
                    className="tool-btn aset-deteksi-elevasi"
                    disabled={statusElevasi === 'memuat'}
                    onClick={() => void deteksiElevasi(true)}
                  >
                    Deteksi elevasi
                  </button>
                  <span className="panel-muted">{ATRIBUSI_ELEVASI}</span>
                </span>
              )}
              {pesan && <span className="aset-galat">{pesan}</span>}
            </div>
          )
        })}

        {formulir.kind === 'buat' && jenis === 'sr' && (
          <div className="aset-field">
            <label>
              <input
                type="checkbox"
                checked={catatPelanggan}
                onChange={(e) => setCatatPelanggan(e.target.checked)}
              />{' '}
              Sekalian catat pelanggan titik SR ini
            </label>
            <span className="panel-muted">
              Titik SR dan pelanggan disimpan dalam satu transaksi; gagal satu, batal semua.
            </span>
          </div>
        )}
        {denganPelanggan && (
          <>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-nama`}>Nama pelanggan *</label>
              <input
                id={`${judulId}-pl-nama`}
                type="text"
                value={formPelanggan.nama}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, nama: e.target.value })}
              />
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-alamat`}>Alamat</label>
              <input
                id={`${judulId}-pl-alamat`}
                type="text"
                value={formPelanggan.alamat}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, alamat: e.target.value })}
              />
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-dusun`}>Dusun</label>
              <input
                id={`${judulId}-pl-dusun`}
                type="text"
                value={formPelanggan.dusun}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, dusun: e.target.value })}
              />
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-rt`}>RT / RW</label>
              <span className="btn-row">
                <input
                  id={`${judulId}-pl-rt`}
                  type="text"
                  placeholder="RT, misalnya 001"
                  value={formPelanggan.rt}
                  onChange={(e) => setFormPelanggan({ ...formPelanggan, rt: e.target.value })}
                />
                <input
                  id={`${judulId}-pl-rw`}
                  type="text"
                  aria-label="RW"
                  placeholder="RW, misalnya 002"
                  value={formPelanggan.rw}
                  onChange={(e) => setFormPelanggan({ ...formPelanggan, rw: e.target.value })}
                />
              </span>
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-no-hp`}>Nomor HP</label>
              <input
                id={`${judulId}-pl-no-hp`}
                type="text"
                inputMode="tel"
                placeholder="081234567890"
                value={formPelanggan.noHp}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, noHp: e.target.value })}
              />
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-meter`}>Nomor meter</label>
              <input
                id={`${judulId}-pl-meter`}
                type="text"
                value={formPelanggan.nomorMeter}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, nomorMeter: e.target.value })}
              />
            </div>
            <div className="aset-field">
              <label htmlFor={`${judulId}-pl-golongan`}>Golongan tarif *</label>
              <select
                id={`${judulId}-pl-golongan`}
                value={formPelanggan.golongan}
                onChange={(e) => setFormPelanggan({ ...formPelanggan, golongan: e.target.value })}
              >
                {GOLONGAN.map((g) => (
                  <option key={g.value} value={g.value}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}

        {galat && <p role="alert" className="panel-error">{galat}</p>}

        <div className="btn-row">
          <button type="submit" className="tool-btn primary" disabled={simpan.isPending}>
            {simpan.isPending ? 'Menyimpan…' : 'Simpan'}
          </button>
          <button type="button" className="tool-btn" onClick={batal} disabled={simpan.isPending}>
            Batal
          </button>
        </div>
      </form>
    </aside>
  )
}

function IsianField({
  id,
  field,
  value,
  invalid,
  kondisiSekarang,
  onChange,
}: {
  id: string
  field: Field
  value: string
  invalid: boolean
  kondisiSekarang: string
  onChange: (v: string) => void
}) {
  const common = {
    id,
    value,
    'aria-invalid': invalid || undefined,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
  }
  if (field === 'material') {
    return (
      <select {...common}>
        <option value="">Belum diisi</option>
        {MATERIAL.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
    )
  }
  if (field === 'kondisi') {
    // Data lama bisa memakai nilai di luar daftar (mis. "perlu cek"). Nilai itu tetap ditampilkan agar tidak hilang diam-diam.
    const pilihan = KONDISI.some((k) => k.value === kondisiSekarang) || !kondisiSekarang
      ? KONDISI
      : [...KONDISI, { value: kondisiSekarang, label: kondisiSekarang }]
    return (
      <select {...common}>
        <option value="">Belum diisi</option>
        {pilihan.map((k) => (
          <option key={k.value} value={k.value}>{k.label}</option>
        ))}
      </select>
    )
  }
  return (
    <input
      {...common}
      type="text"
      inputMode={NUMERIK.has(field) ? 'decimal' : undefined}
      maxLength={field === 'nama' || field === 'jenis_pompa' ? 100 : undefined}
    />
  )
}

/** Bilah kecil di bawah peta: langkah menambah pipa, dan simpan atau batal saat memindahkan aset. */
export function AsetModeBar() {
  const editor = useMapStore((s) => s.editor)
  const setEditor = useMapStore((s) => s.setEditor)
  const setFormulir = useMapStore((s) => s.setFormulir)
  const select = useMapStore((s) => s.select)
  const qc = useQueryClient()
  const [galat, setGalat] = useState<string | null>(null)

  const pindah = useMutation({
    mutationFn: async (id: number) => {
      const geometri = geometriPindah()
      if (!geometri) throw new AsetApiError(400, 'Posisi belum terbaca. Coba seret lagi.')
      // Aset titik yang elevasinya masih kosong sekalian diisi dari DEM di
      // posisi baru; elevasi existing (manual) tidak ditimpa.
      const fitur = editor?.kind === 'pindah' ? editor.feature : null
      if (
        geometri.type === 'Point' &&
        fitur &&
        fitur.properties.elevasi_m === null &&
        fieldUntuk(fitur.properties.feature_type).includes('elevasi_m')
      ) {
        const [v] = await ambilElevasi([
          { lat: geometri.coordinates[1], lng: geometri.coordinates[0] },
        ]).catch(() => [null])
        if (v !== null) return ubahAset(id, { geometry: geometri, elevasi_m: v })
      }
      return pindahAset(id, geometri)
    },
    onSuccess: (data) => {
      segarkan(qc)
      toastSukses('aset.pindah')
      setEditor(null)
      if (adalahFitur(data)) select(data)
    },
    onError: (err) => toastGalat(err),
  })

  if (!editor) return null

  if (editor.kind === 'tambah') {
    const titik = geometriUntuk(editor.jenis) === 'Point'
    const label = LABEL_JENIS[editor.kind === 'tambah' ? editor.jenis : 'pipa']
    return (
      <div className="aset-bar" role="status">
        <span>
          {titik
            ? `Klik di peta untuk meletakkan ${label}. Esc untuk batal.`
            : `Klik titik-titik jalur ${label.toLowerCase()} (${editor.titik.length} titik). Pilih Selesai bila sudah. Esc untuk batal.`}
        </span>
        <div className="aset-bar-aksi">
          {!titik && (
            <button
              type="button"
              className="tool-btn primary"
              disabled={editor.titik.length < 2}
              onClick={() => {
                setFormulir({ kind: 'buat', jenis: editor.jenis, geometry: { type: 'LineString', coordinates: editor.titik } })
                setEditor(null)
              }}
            >
              Selesai
            </button>
          )}
          <button type="button" className="tool-btn" onClick={() => setEditor(null)}>Batal</button>
        </div>
      </div>
    )
  }

  const titik = editor.feature.geometry.type === 'Point'
  return (
    <div className="aset-bar" role="status">
      <span>
        {titik
          ? 'Seret titik ke lokasi baru, lalu simpan posisi.'
          : 'Seret titik ujung atau simpul garis ke posisi baru, lalu simpan posisi.'}
      </span>
      {galat && <span role="alert" className="aset-galat">{galat}</span>}
      <div className="aset-bar-aksi">
        <button
          type="button"
          className="tool-btn primary"
          disabled={pindah.isPending}
          onClick={() => {
            setGalat(null)
            pindah.mutate(editor.feature.id)
          }}
        >
          {pindah.isPending ? 'Menyimpan…' : 'Simpan posisi'}
        </button>
        <button type="button" className="tool-btn" disabled={pindah.isPending} onClick={() => setEditor(null)}>Batal</button>
      </div>
    </div>
  )
}

const AKSI: Record<string, string> = { buat: 'Dibuat', ubah: 'Diubah', pindah: 'Dipindah', hapus: 'Dihapus' }

function waktu(s: string): string {
  const d = new Date(s)
  return Number.isNaN(d.getTime()) ? s : d.toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
}

/** Aksi untuk aset yang dipilih: ubah atribut, pindah, hapus, dan riwayat. Hanya tampil untuk editor dan admin. */
export function AsetAksi({ feature }: { feature: PipeFeature }) {
  const qc = useQueryClient()
  const editor = useMapStore((s) => s.editor)
  const setEditor = useMapStore((s) => s.setEditor)
  const setFormulir = useMapStore((s) => s.setFormulir)
  const select = useMapStore((s) => s.select)
  const [konfirmasi, setKonfirmasi] = useState(false)
  const [menuBuka, setMenuBuka] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  const [riwayatBuka, setRiwayatBuka] = useState(false)
  const sibuk = editor !== null

  const hapus = useMutation({
    mutationFn: () => hapusAset(feature.id),
    onSuccess: () => {
      segarkan(qc)
      toastSukses('aset.hapus')
      select(null)
    },
    onError: (err) => {
      setKonfirmasi(false)
      toastGalat(err)
    },
  })

  const riwayat = useQuery({
    queryKey: ['riwayat', feature.id],
    queryFn: () => fetchRiwayat(feature.id),
    enabled: riwayatBuka,
  })

  return (
    <section className="aset-aksi" aria-label="Aksi aset">
      {galat && <p role="alert" className="panel-error">{galat}</p>}
      <div className="aset-aksi-btn">
        <button type="button" className="tool-btn" disabled={sibuk} onClick={() => { setGalat(null); setFormulir({ kind: 'ubah', feature }) }}>
          Ubah atribut
        </button>
        <button type="button" className="tool-btn" disabled={sibuk} onClick={() => { setGalat(null); setEditor({ kind: 'pindah', feature }) }}>
          Pindah
        </button>
        {!konfirmasi && (
          <span className="aset-overflow">
            <button
              type="button"
              className="tool-btn"
              disabled={sibuk}
              aria-haspopup="menu"
              aria-expanded={menuBuka}
              onClick={() => setMenuBuka((b) => !b)}
            >
              <MoreHorizontal size={16} aria-hidden="true" /> Lainnya
            </button>
            {menuBuka && (
              <span className="aset-overflow-menu" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="aset-hapus"
                  onClick={() => { setMenuBuka(false); setKonfirmasi(true) }}
                >
                  Hapus aset…
                </button>
              </span>
            )}
          </span>
        )}
        {konfirmasi && (
          <div role="alertdialog" aria-label="Konfirmasi hapus" className="aset-konfirmasi">
            <p>Hapus aset “{feature.properties.nama ?? LABEL_JENIS[feature.properties.feature_type]}” dari peta? Riwayat tetap tersimpan dan aset bisa dipulihkan dari daftar Aset terhapus.</p>
            <div className="btn-row">
              <button type="button" className="tool-btn bahaya" disabled={hapus.isPending} onClick={() => hapus.mutate()}>
                {hapus.isPending ? 'Menghapus…' : 'Ya, hapus'}
              </button>
              <button type="button" className="tool-btn" disabled={hapus.isPending} onClick={() => setKonfirmasi(false)}>Batal</button>
            </div>
          </div>
        )}
      </div>

      <details className="aset-riwayat" onToggle={(e) => setRiwayatBuka(e.currentTarget.open)}>
        <summary><History size={14} aria-hidden="true" /> Riwayat perubahan</summary>
        <RiwayatList
          pending={riwayatBuka && riwayat.isPending}
          error={riwayat.isError ? (riwayat.error as Error).message : null}
          data={riwayat.data}
        />
      </details>
    </section>
  )
}

function RiwayatList({ pending, error, data }: { pending: boolean; error: string | null; data: EntriRiwayat[] | undefined }) {
  if (pending) return <p className="panel-muted">Memuat riwayat…</p>
  if (error) return <p role="alert" className="panel-error">{error}</p>
  if (!data || data.length === 0) return <p className="panel-muted">Belum ada riwayat.</p>
  return (
    <ol className="aset-riwayat-list">
      {data.map((e, i) => {
        const selisih = selisihAtribut(e.sebelum, e.sesudah)
        return (
          <li key={`${e.diubah_pada}-${i}`}>
            <strong>{AKSI[e.aksi] ?? e.aksi}</strong> oleh {e.diubah_oleh}
            <span className="panel-muted"> · {waktu(e.diubah_pada)}</span>
            {selisih.length > 0 && (
              <ul>
                {selisih.map((d) => (
                  <li key={d.kolom}>{d.kolom}: {d.dari} → {d.ke}</li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
    </ol>
  )
}
