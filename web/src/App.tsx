import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AsetFormPanel, AsetModeBar } from './AsetEditor'
import { canSeeCustomerData, fetchFeatures, fetchMe, fetchNetworks, kpspamTanpaUnit } from './api'
import { DesaInfo, InfoPanel } from './InfoPanel'
import { CekTitikPanel } from './CekTitikPanel'
import { fetchDesaGeo } from './cakupanApi'
import { Legend } from './Legend'
import { FeatureLegend } from './FeatureLegend'
import { MapView } from './MapView'
import { LayerChips } from './LayerChips'
import { ToolButtons, ToolPanel } from './MapTools'
import { AuthPanel } from './Auth'
import { SearchBox } from './Search'
import { DEFAULT_PIPE_FUNCTIONS, useMapStore } from './store'
import { Combobox } from './components/Combobox'
import { menuUntukUser } from './shell/menu'
import { Tautan } from './shell/navigasi'
import { Droplets, FileText, Gauge, Scale, Home, LayoutDashboard, LocateFixed, Map as MapIcon, Network, Settings, Upload, Users, Wrench } from 'lucide-react'
import { bboxTerlaluLebar as bboxMelewatiBatas } from './petaDasar'
import { InfoCitraEsri, PemilihPetaDasar, usePilihanPetaDasar } from './PetaDasar'
import { LAPISAN_DATA_AWAL, LapisanData, type LapisanDataAktif } from './LapisanData'
import { fetchArtesis } from './artesis'
import { fetchPerumdamPublik } from './keluaran/keluaranApi'
import { UnduhPetaPanel } from './keluaran/UnduhPetaPanel'
import { muatToponimi } from './toponimi'
import type { Bbox, FeatureType } from './types'
import { bacaTautanPeta } from './kpspam/kpspamLogika'

/** Ikon navigasi kiri peta per item menu; label teks tetap tampil di sampingnya. */
const IKON_NAV: Record<string, typeof MapIcon> = {
  peta: MapIcon,
  dashboard: LayoutDashboard,
  kpspam: Droplets,
  neraca: Scale,
  interop: Network,
  keluaran: FileText,
  simulasi: Gauge,
  pelanggan: Users,
  om: Wrench,
  impor: Upload,
  admin: Settings,
}

export function App() {
  const networkId = useMapStore((s) => s.networkId)
  const bbox = useMapStore((s) => s.bbox)
  const selected = useMapStore((s) => s.selected)
  const panel = useMapStore((s) => s.panel)
  const cakupanOpen = useMapStore((s) => s.cakupanOpen)
  const jenisAktif = useMapStore((s) => s.jenisAktif)
  const desaFokusId = useMapStore((s) => s.desaFokusId)
  const mintaPeta = useMapStore((s) => s.mintaPeta)
  const desaSelected = useMapStore((s) => s.desaSelected)
  const selectDesa = useMapStore((s) => s.selectDesa)
  const setNetwork = useMapStore((s) => s.setNetwork)
  const setBbox = useMapStore((s) => s.setBbox)
  const select = useMapStore((s) => s.select)
  const editor = useMapStore((s) => s.editor)
  const cekTitikAktif = useMapStore((s) => s.cekTitikAktif)
  const [pilihanPetaDasar, pilihPetaDasar] = usePilihanPetaDasar()
  const [lapisanData, setLapisanData] = useState<LapisanDataAktif>(LAPISAN_DATA_AWAL)

  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const desaGeo = useQuery({ queryKey: ['desa-geo'], queryFn: fetchDesaGeo, staleTime: 5 * 60_000 })
  // GeoJSON ARTESIS hanya dimuat saat layernya dinyalakan.
  const catGeo = useQuery({
    queryKey: ['artesis-cat'],
    queryFn: ({ signal }) => fetchArtesis('cat', signal),
    enabled: lapisanData.cat,
    staleTime: Infinity,
  })
  const konservasiGeo = useQuery({
    queryKey: ['artesis-konservasi'],
    queryFn: ({ signal }) => fetchArtesis('konservasi', signal),
    enabled: lapisanData.konservasi,
    staleTime: Infinity,
  })
  // Layer cakupan Perumdam hanya dimuat saat dinyalakan; kosong sampai admin mengimpor.
  const perumdamGeo = useQuery({
    queryKey: ['perumdam-geo'],
    queryFn: async () => (await fetchPerumdamPublik()).geojson,
    enabled: lapisanData.perumdam,
    staleTime: 5 * 60_000,
  })
  // Toponimi kampung RBI untuk label peta dan pencarian kampung.
  const toponimi = useQuery({
    queryKey: ['toponimi-kampung'],
    queryFn: muatToponimi,
    staleTime: Infinity,
  })
  const user = me.data ?? null
  const customerAllowed = canSeeCustomerData(user)
  const setFocus = useMapStore((s) => s.setFocus)
  // Deep-link dari dasbor KPSPAM: /peta?unit=<id>&aset=<id> mengunci unit
  // dan menyorot asetnya. Unit di luar daftar yang boleh dilihat (mis. bukan
  // unit tugas akun kpspam) diabaikan; backend tetap menolak datanya.
  const [tautanAwal] = useState(() => bacaTautanPeta(window.location.search))
  const tautanUnitDiterapkan = useRef(false)
  const tautanAsetDiterapkan = useRef(false)

  // Peta dimulai tanpa unit dan tanpa cakupan SPM (nilai awal store): jaringan yang menonjol.
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)

  // Jenis yang diminta mengikuti filter "Jenis fitur". Sr hanya ikut diminta bila peran
  // mengizinkan, supaya data pelanggan tidak dikirim ke pengunjung.
  const pipeFunctions = DEFAULT_PIPE_FUNCTIONS
  const requested: FeatureType[] = jenisAktif.filter((t) => customerAllowed || t !== 'sr')
  const typesKey = [...requested].sort().join(',')

  // Backend menolak bbox yang terlalu lebar (400). Saat peta di-zoom out sejauh itu, fitur tidak diminta.
  const bboxTerlaluLebar = bboxMelewatiBatas(bbox)

  // Semua unit diambil sekali per bbox; pilihan unit hanya menyaring di klien.
  const features = useQuery({
    queryKey: ['features', typesKey, bboxKey(bbox), user?.role ?? 'anon'],
    queryFn: ({ signal }) => fetchFeatures(null, bbox!, typesKey.split(','), signal),
    enabled: bbox !== null && !me.isPending && !bboxTerlaluLebar && requested.length > 0,
    placeholderData: (prev) => prev,
  })

  // Fitur pipa tanpa fungsi dianggap distribusi sampai datanya diklasifikasikan.
  const visible = useMemo(
    () =>
      (features.data ?? []).filter(
        (f) =>
          // Aset yang sedang dipindah digantikan objek yang bisa diseret.
          !(editor?.kind === 'pindah' && editor.feature.id === f.id) &&
          jenisAktif.includes(f.properties.feature_type) &&
          (networkId === null || f.properties.network_id === networkId) &&
          (f.properties.feature_type !== 'pipa' || pipeFunctions.includes(f.properties.fungsi ?? 'distribusi')),
      ),
    [features.data, pipeFunctions, networkId, editor, jenisAktif],
  )

  const handleBbox = (b: Bbox) => setBbox(b)

  useEffect(() => {
    if (tautanUnitDiterapkan.current || tautanAwal.unit === null || networks.isPending) return
    tautanUnitDiterapkan.current = true
    if (units.some((n) => n.id === tautanAwal.unit)) setNetwork(tautanAwal.unit)
  }, [networks.isPending, setNetwork, tautanAwal.unit, units])

  useEffect(() => {
    if (tautanAsetDiterapkan.current || tautanAwal.aset === null || !features.data) return
    const fitur = features.data.find((f) => f.id === tautanAwal.aset)
    if (!fitur) return
    tautanAsetDiterapkan.current = true
    select(fitur)
    setFocus(fitur)
  }, [features.data, select, setFocus, tautanAwal.aset])

  // Petunjuk pembeda nama unit duplikat: kecamatan desa unit + jumlah fitur unit di area tampil.
  const kecamatanDesa = new Map((desaGeo.data?.features ?? []).map((f) => [f.properties.id, f.properties.kecamatan]))
  const fiturPerUnit = new Map<number, number>()
  for (const f of features.data ?? []) {
    fiturPerUnit.set(f.properties.network_id, (fiturPerUnit.get(f.properties.network_id) ?? 0) + 1)
  }
  const hitungJenis = new Map<FeatureType, number>()
  for (const f of features.data ?? []) {
    if (networkId === null || f.properties.network_id === networkId) {
      hitungJenis.set(f.properties.feature_type, (hitungJenis.get(f.properties.feature_type) ?? 0) + 1)
    }
  }
  const menu = menuUntukUser(user)

  return (
    <div className="app">
      <main className={`stage${panel ? ' has-panel' : ''}`}>
        <MapView
          features={visible}
          desa={desaGeo.data}
          showCakupan={cakupanOpen}
          focusDesaId={units.find((n) => n.id === networkId)?.desa_id ?? desaFokusId}
          pilihanPetaDasar={pilihanPetaDasar}
          lapisanData={lapisanData}
          catGeo={catGeo.data}
          konservasiGeo={konservasiGeo.data}
          perumdamGeo={perumdamGeo.data}
          toponimi={toponimi.data}
          onBboxChange={handleBbox}
        />

        <div className="float-top">
          <div className="brand">
            <img className="brand-logo" src="/favicon.svg" alt="" aria-hidden="true" />
            <strong>arsgis</strong>
            {units.length > 0 ? (
              <div className="unit-combo">
                <Combobox
                  id="peta-unit"
                  label="Pilih unit SPAM"
                  placeholder="Semua unit SPAM"
                  kosongLabel="Semua unit SPAM"
                  emptyText="Tidak ada unit yang cocok."
                  limit={12}
                  options={units.map((n) => {
                    const kec = n.desa_id !== null ? kecamatanDesa.get(n.desa_id) : undefined
                    const jumlah = fiturPerUnit.get(n.id) ?? 0
                    const hint = [kec ? `Kec. ${kec}` : null, jumlah > 0 ? `${jumlah} fitur di area ini` : null]
                      .filter(Boolean)
                      .join(' · ')
                    return { value: String(n.id), label: n.nama, hint: hint || undefined }
                  })}
                  value={networkId === null ? '' : String(networkId)}
                  onChange={(v) => setNetwork(v === '' ? null : Number(v))}
                />
              </div>
            ) : (
              <span>{networks.isPending ? 'memuat unit…' : 'belum ada unit SPAM'}</span>
            )}
          </div>
          <SearchBox features={visible} units={units} desa={(desaGeo.data?.features ?? []).map((f) => f.properties)} toponimi={toponimi.data} />
          <LayerChips />
        </div>

        <div className="float-right">
          <AuthPanel user={user} />
        </div>

        {menu.length > 0 && (
          <nav className="peta-nav" aria-label="Navigasi utama">
            {menu.map((item) => {
              const href =
                networkId !== null && (item.id === 'om' || item.id === 'impor' || item.id === 'kpspam')
                  ? `${item.href}?unit=${networkId}`
                  : item.href
              const Ikon = IKON_NAV[item.id] ?? MapIcon
              return (
                <Tautan key={item.id} href={href} title={item.keterangan} aria-current={item.id === 'peta' ? 'page' : undefined}>
                  <Ikon size={18} aria-hidden="true" />
                  <span>{item.judul}</span>
                </Tautan>
              )
            })}
          </nav>
        )}

        <div className="peta-kontrol" role="group" aria-label="Kontrol peta">
          <LapisanData
            aktif={lapisanData}
            onUbah={(id) => setLapisanData((sebelum) => ({ ...sebelum, [id]: !sebelum[id] }))}
          />
          <PemilihPetaDasar pilihan={pilihanPetaDasar} onPilih={pilihPetaDasar} />
          <InfoCitraEsri aktif={pilihanPetaDasar === 'satelit-esri'} bbox={bbox} />
          <UnduhPetaPanel
            user={user}
            fitur={visible}
            desa={desaGeo.data}
            perumdam={lapisanData.perumdam ? perumdamGeo.data : undefined}
          />
          <button type="button" title="Ke lokasi saya" aria-label="Ke lokasi saya" onClick={() => mintaPeta('lokasi')}>
            <LocateFixed size={18} aria-hidden="true" />
          </button>
          <button type="button" title="Kembali ke tampilan awal" aria-label="Kembali ke tampilan awal" onClick={() => mintaPeta('awal')}>
            <Home size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="toolbar">
          <ToolButtons />
        </div>

        <div className="notices">
          {networks.isError && <div className="banner">Gagal menghubungi server data.</div>}
          {features.isError && <div className="banner">{(features.error as Error).message}</div>}
          {features.isFetching && <div className="status">Memuat fitur…</div>}
          {perumdamGeo.isError && (
            <div className="banner">Layer cakupan Perumdam gagal dimuat.</div>
          )}
          {lapisanData.perumdam && perumdamGeo.data && perumdamGeo.data.features.length === 0 && (
            <div className="status">Cakupan Perumdam belum diimpor admin.</div>
          )}
          {(catGeo.isError || konservasiGeo.isError) && (
            <div className="banner">Layer air tanah ARTESIS gagal dimuat.</div>
          )}
        </div>

        <ToolPanel />
        {customerAllowed && <AsetFormPanel />}
        {customerAllowed && <AsetModeBar />}
        <div className="legend-stack">
          {cakupanOpen && <Legend />}
          <FeatureLegend hitung={hitungJenis} srBoleh={customerAllowed} />
        </div>
        {kpspamTanpaUnit(user) && (
          <div className="unit-empty" role="status">
            <strong>Akun belum ditugaskan unit.</strong>
            <span>Akun KPSPAM ini belum ditugaskan unit SPAM oleh admin, jadi belum ada jaringan yang ditampilkan. Hubungi admin untuk penugasan unit.</span>
          </div>
        )}
        {networkId !== null && !features.isFetching && !features.isError && visible.length === 0 && (
          <div className="unit-empty" role="status">
            <strong>Unit ini belum memiliki aset di peta.</strong>
            <span>
              {customerAllowed
                ? 'Impor berkas KML/KMZ atau tambah aset lewat tombol Edit aset.'
                : 'Data jaringan unit ini belum tersedia.'}
            </span>
            {customerAllowed && <a href={`/impor?unit=${networkId}`}>Impor data</a>}
          </div>
        )}
        {bboxTerlaluLebar && (
          <div className="banner banner-bbox" role="status">
            Perbesar peta untuk melihat pipa dan titik.
          </div>
        )}
        {cekTitikAktif ? (
          <CekTitikPanel />
        ) : desaSelected ? (
          <DesaInfo desa={desaSelected} onClose={() => selectDesa(null)} />
        ) : (
          <InfoPanel
            feature={selected}
            onClose={() => select(null)}
            bolehEdit={customerAllowed}
            pelangganSorotId={tautanAwal.pelanggan}
          />
        )}
      </main>
    </div>
  )
}

function bboxKey(b: Bbox | null) {
  return b ? [b.west, b.south, b.east, b.north].map((v) => v.toFixed(4)).join(',') : null
}
