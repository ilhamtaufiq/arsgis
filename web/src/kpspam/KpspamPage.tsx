import '../preflight.css'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { canManageKeuangan, canManageLapangan, canManageProfil, canManageSimamad, canManageVerifikasi, canReadKeuangan, canReadProfil, canReadSimamad, canReadVerifikasi, canSeeCustomerData, fetchMe, fetchNetworks, kpspamTanpaUnit } from '../api'
import { Combobox } from '@/components/Combobox'
import { StatusState } from '@/components/shared/StatusState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { JENIS_SEMUA, KONDISI, LABEL_JENIS } from '../asetForm'
import { FEATURE_META, ikonHtml } from '../featureIcons'
import { formatAngka, formatKm, formatTanggal } from '../format'
import { navigate, usePathname } from '../shell/navigasi'
import type { FeatureType } from '../types'
import { fetchAsetUnit, fetchDashboardKpspam, type AsetUnit } from './kpspamApi'
import { KeuanganPanel } from './KeuanganPanel'
import { ProfilPanel } from './ProfilPanel'
import { SimamadPanel } from './SimamadPanel'
import { VerifikasiPanel } from './VerifikasiPanel'
import { LapanganPanel } from './LapanganPanel'
import { AkurasiTitikForm } from './AkurasiTitikForm'
import { fetchKelengkapanProfil } from './profilApi'
import {
  atributUtamaAset,
  bacaUnitParam,
  labelDiameter,
  labelKondisi,
  LABEL_JENIS_GANGGUAN,
  LABEL_STATUS_GANGGUAN,
  pilihUnitAwal,
  tautanPeta,
} from './kpspamLogika'

const KELAS_SELECT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40'
const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40'

/**
 * Dasbor KPSPAM satu unit SPAM: KPI jaringan existing, panel perlu dilengkapi,
 * gangguan terbaru, dan daftar aset unit. Angka dari endpoint agregat backend.
 * Peta memakai halaman /peta existing dengan unit terkunci lewat deep-link.
 * Akun kpspam hanya melihat unit tugasnya; editor dan admin memilih unit.
 */
export function KpspamPage() {
  usePathname()
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const user = me.data ?? null
  // Dasbor jaringan hanya pengelola data; tab Keuangan juga bendahara
  // (baca-saja) dan editor (baca-saja untuk keuangan).
  const bolehDasbor = canSeeCustomerData(user)
  const boleh = canReadKeuangan(user)
  // Tab Profil hanya kpspam, admin, dan editor (baca-saja); bendahara tidak.
  const bolehProfil = canReadProfil(user)
  // Tab SIMAMAD juga bendahara (baca-saja); viewer/kepala desa tidak.
  const bolehSimamad = canReadSimamad(user)
  // Tab Verifikasi berjenjang, izin sama dengan SIMAMAD.
  const bolehVerifikasi = canReadVerifikasi(user)
  // Tab Lapangan QField/QGIS: paket berisi titik SR, bendahara tidak ikut.
  const bolehLapangan = canManageLapangan(user)
  const [tab, setTab] = useState<'ringkasan' | 'keuangan' | 'profil' | 'simamad' | 'verifikasi' | 'lapangan' | null>(null)
  const tabAktif = tab ?? (bolehDasbor ? 'ringkasan' : 'keuangan')
  // Daftar jaringan akun kpspam sudah tersaring backend ke unit tugasnya.
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)
  const unitId = pilihUnitAwal(units, bacaUnitParam(window.location.search))
  const namaUnit = units.find((u) => u.id === unitId)?.nama

  const dashboard = useQuery({
    queryKey: ['kpspam-dashboard', unitId],
    queryFn: () => fetchDashboardKpspam(unitId!),
    enabled: bolehDasbor && tabAktif === 'ringkasan' && unitId !== null,
  })
  const data = dashboard.data

  // Kelengkapan profil untuk panel Perlu dilengkapi di beranda unit terpilih.
  const kelengkapanProfil = useQuery({
    queryKey: ['profil-ringkas', unitId],
    queryFn: () => fetchKelengkapanProfil(unitId!),
    enabled: bolehProfil && tabAktif === 'ringkasan' && unitId !== null,
  })

  // Saringan daftar aset. Halaman kembali ke 1 setiap saringan atau unit berubah.
  const [cari, setCari] = useState('')
  const [cariTunda, setCariTunda] = useState('')
  const [jenis, setJenis] = useState('')
  const [kondisi, setKondisi] = useState('')
  const [page, setPage] = useState(1)
  const [detailId, setDetailId] = useState<number | null>(null)
  const daftarRef = useRef<HTMLElement>(null)

  useEffect(() => {
    const t = setTimeout(() => setCariTunda(cari.trim()), 300)
    return () => clearTimeout(t)
  }, [cari])
  useEffect(() => {
    setPage(1)
    setDetailId(null)
  }, [unitId, cariTunda, jenis, kondisi])

  const aset = useQuery({
    queryKey: ['kpspam-aset', unitId, cariTunda, jenis, kondisi, page],
    queryFn: () =>
      fetchAsetUnit(unitId!, { q: cariTunda || undefined, jenis: jenis || undefined, kondisi: kondisi || undefined, page, limit: 50 }),
    enabled: bolehDasbor && tabAktif === 'ringkasan' && unitId !== null,
    placeholderData: (prev) => prev,
  })

  function saringDanGulir(ubah: () => void) {
    ubah()
    daftarRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  if (me.isPending || networks.isPending) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-5 p-4 md:p-6">
        <StatusState tipe="memuat" judul="Memuat dasbor KPSPAM" />
      </main>
    )
  }

  if (!boleh) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-5 p-4 md:p-6">
        <StatusState
          tipe="gagal"
          judul="Halaman ini khusus pengelola KPSPAM, editor, bendahara, dan admin"
          deskripsi="Akun ini tidak punya akses ke dasbor unit SPAM."
        />
      </main>
    )
  }

  if (unitId === null) {
    return (
      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-5 p-4 md:p-6">
        <h1 className="text-2xl font-semibold tracking-tight">KPSPAM</h1>
        {kpspamTanpaUnit(user) ? (
          <StatusState
            tipe="kosong"
            judul="Akun belum ditugaskan unit"
            deskripsi="Akun KPSPAM ini belum ditugaskan unit SPAM oleh admin, jadi belum ada jaringan yang ditampilkan. Hubungi admin untuk penugasan unit."
          />
        ) : (
          <StatusState tipe="kosong" judul="Belum ada unit SPAM" deskripsi="Belum ada unit SPAM yang bisa ditampilkan." />
        )}
      </main>
    )
  }

  const totalAset = data?.aset_per_jenis.reduce((s, a) => s + a.jumlah, 0) ?? 0
  const pipaTerpanjang = Math.max(0, ...(data?.pipa_per_diameter.map((p) => p.panjang_m) ?? []))
  const perlu = data?.perlu_dilengkapi
  const totalHalaman = aset.data ? Math.max(1, Math.ceil(aset.data.total / aset.data.limit)) : 1

  return (
    <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-[8px] border border-border bg-card px-4 py-4 md:px-6">
        <div className="grid min-w-0 gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">KPSPAM {data?.nama ?? namaUnit ?? ''}</h1>
          <p className="text-sm text-muted-foreground">
            {user?.role === 'kpspam'
              ? units.length > 1
                ? 'Akun KPSPAM — hanya unit tugas Anda.'
                : 'Akun KPSPAM — hanya unit ini.'
              : 'Dasbor jaringan existing satu unit SPAM.'}
          </p>
        </div>
        <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          {units.length > 1 && (
            <div className="w-full max-w-sm [&_input]:min-h-11">
              <Combobox
                id="kpspam-unit"
                label="Unit SPAM"
                options={units.map((u) => ({ value: String(u.id), label: u.nama }))}
                value={String(unitId)}
                onChange={(v) => navigate(`/kpspam?unit=${v}`)}
                placeholder="Pilih atau cari unit…"
                emptyText="Tidak ada unit yang cocok."
              />
            </div>
          )}
          {bolehDasbor && (
            <>
              <Button asChild variant="outline" className="min-h-11">
                <a href={`/pelanggan?unit=${unitId}`}>Impor / ekspor pelanggan</a>
              </Button>
              <Button asChild className="min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]">
                <a href={tautanPeta(unitId)}>Buka peta jaringan</a>
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Tab KPSPAM">
        {bolehDasbor && (
          <button
            type="button"
            role="tab"
            aria-selected={tabAktif === 'ringkasan'}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              tabAktif === 'ringkasan'
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setTab('ringkasan')}
          >
            Ringkasan Unit
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={tabAktif === 'keuangan'}
          className={`min-h-11 rounded-full border px-4 text-sm ${
            tabAktif === 'keuangan'
              ? 'border-[#b8431f] bg-[#b8431f] text-white'
              : 'border-border bg-card hover:border-[#b8431f]'
          }`}
          onClick={() => setTab('keuangan')}
        >
          Keuangan
        </button>
        {bolehProfil && (
          <button
            type="button"
            role="tab"
            aria-selected={tabAktif === 'profil'}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              tabAktif === 'profil'
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setTab('profil')}
          >
            Profil
          </button>
        )}
        {bolehSimamad && (
          <button
            type="button"
            role="tab"
            aria-selected={tabAktif === 'simamad'}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              tabAktif === 'simamad'
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setTab('simamad')}
          >
            SIMAMAD
          </button>
        )}
        {bolehVerifikasi && (
          <button
            type="button"
            role="tab"
            aria-selected={tabAktif === 'verifikasi'}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              tabAktif === 'verifikasi'
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setTab('verifikasi')}
          >
            Verifikasi
          </button>
        )}
        {bolehLapangan && (
          <button
            type="button"
            role="tab"
            aria-selected={tabAktif === 'lapangan'}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              tabAktif === 'lapangan'
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setTab('lapangan')}
          >
            Lapangan
          </button>
        )}
      </div>

      {tabAktif === 'keuangan' && (
        <KeuanganPanel unitId={unitId} namaUnit={data?.nama ?? namaUnit ?? ''} bolehKelola={canManageKeuangan(user)} />
      )}

      {tabAktif === 'simamad' && bolehSimamad && (
        <SimamadPanel
          unitId={unitId}
          namaUnit={data?.nama ?? namaUnit ?? ''}
          bolehKelola={canManageSimamad(user)}
        />
      )}

      {tabAktif === 'verifikasi' && bolehVerifikasi && (
        <VerifikasiPanel
          unitId={unitId}
          namaUnit={data?.nama ?? namaUnit ?? ''}
          role={user?.role ?? null}
        />
      )}

      {tabAktif === 'lapangan' && bolehLapangan && unitId !== null && (
        <LapanganPanel unitId={unitId} namaUnit={data?.nama ?? namaUnit ?? ''} />
      )}

      {tabAktif === 'profil' && bolehProfil && (
        <ProfilPanel
          unitId={unitId}
          namaUnit={data?.nama ?? namaUnit ?? ''}
          bolehKelola={canManageProfil(user)}
          onBukaKeuangan={() => setTab('keuangan')}
        />
      )}

      {tabAktif === 'ringkasan' && dashboard.isError && (
        <StatusState
          tipe="gagal"
          judul="Dasbor unit gagal dimuat"
          deskripsi={(dashboard.error as Error).message}
          aksi={
            <Button variant="outline" className="min-h-11" onClick={() => dashboard.refetch()} disabled={dashboard.isFetching}>
              {dashboard.isFetching ? 'Memuat…' : 'Coba lagi'}
            </Button>
          }
        />
      )}
      {tabAktif === 'ringkasan' && dashboard.isPending && <StatusState tipe="memuat" judul="Memuat ringkasan unit" />}

      {tabAktif === 'ringkasan' && data && perlu && (
        <>
          <section aria-label="Ringkasan unit" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KartuKpi judul="Panjang pipa existing" nilai={formatKm(data.pipa_panjang_m / 1000)} keterangan={`${formatAngka(data.pipa_jumlah)} ruas pipa`} />
            <KartuKpi judul="SR terpetakan" nilai={formatAngka(data.sr_jumlah)} keterangan="Sambungan rumah di peta" />
            <KartuKpi judul="Pelanggan aktif" nilai={formatAngka(data.pelanggan_aktif)} keterangan={`${formatAngka(data.pelanggan_putus)} pelanggan putus`} />
            <KartuKpi judul="Aset terpetakan" nilai={formatAngka(totalAset)} keterangan={`${formatAngka(data.aset_per_jenis.length)} jenis aset`} />
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card className="min-w-0 gap-3 py-4">
              <CardHeader className="px-4 md:px-6">
                <CardTitle className="text-base">Pipa per diameter</CardTitle>
                <CardDescription>Panjang dan jumlah ruas per diameter</CardDescription>
              </CardHeader>
              <CardContent className="px-4 md:px-6">
                {data.pipa_per_diameter.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Belum ada pipa terpetakan di unit ini.</p>
                ) : (
                  <ul className="grid gap-4 text-sm">
                    {data.pipa_per_diameter.map((p) => (
                      <li key={p.diameter_mm ?? 'tanpa-diameter'} className="grid gap-1.5">
                        <span className="flex flex-wrap items-baseline justify-between gap-2">
                          <span className="font-medium">{labelDiameter(p.diameter_mm)}</span>
                          <span className="tabular-nums text-muted-foreground">
                            {formatKm(p.panjang_m / 1000)} · {formatAngka(p.jumlah)} ruas
                          </span>
                        </span>
                        <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                          <span
                            className="block h-full rounded-full bg-[#b8431f]"
                            style={{ width: `${pipaTerpanjang > 0 ? Math.max(2, (p.panjang_m / pipaTerpanjang) * 100) : 0}%` }}
                          />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>

            <Card className="min-w-0 gap-3 py-4">
              <CardHeader className="px-4 md:px-6">
                <CardTitle className="text-base">Perlu dilengkapi</CardTitle>
                <CardDescription>Data unit yang belum lengkap atau butuh tindak lanjut</CardDescription>
              </CardHeader>
              <CardContent className="px-4 md:px-6">
                <ul className="grid gap-2 text-sm">
                  <BarisPerlu
                    label="SR tanpa pelanggan"
                    jumlah={perlu.sr_tanpa_pelanggan}
                    aksi={<a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href="/pelanggan">Catat pelanggan</a>}
                  />
                  <BarisPerlu
                    label="Pelanggan tanpa nomor meter"
                    jumlah={perlu.pelanggan_tanpa_meter}
                    aksi={<a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href="/pelanggan">Lengkapi meter</a>}
                  />
                  <BarisPerlu
                    label="Aset kondisi rusak / tidak berfungsi"
                    jumlah={perlu.aset_rusak}
                    aksi={
                      <button
                        type="button"
                        className="min-h-11 font-medium text-[#b8431f] underline-offset-2 hover:underline"
                        onClick={() => saringDanGulir(() => setKondisi('rusak'))}
                      >
                        Lihat aset
                      </button>
                    }
                  />
                  <BarisPerlu
                    label="Gangguan terbuka"
                    jumlah={perlu.gangguan_terbuka}
                    aksi={<a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={`/om?unit=${unitId}`}>Tangani gangguan</a>}
                  />
                  {bolehProfil && kelengkapanProfil.data && (
                    <li className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
                      <span>
                        Kelengkapan profil:{' '}
                        <strong className="tabular-nums">{kelengkapanProfil.data.persen}%</strong>
                        {kelengkapanProfil.data.belum_lengkap.length > 0 && (
                          <span className="text-muted-foreground">
                            {' '}— belum: {kelengkapanProfil.data.belum_lengkap.join(', ')}
                          </span>
                        )}
                      </span>
                      {kelengkapanProfil.data.persen < 100 ? (
                        <button
                          type="button"
                          className="min-h-11 font-medium text-[#b8431f] underline-offset-2 hover:underline"
                          onClick={() => setTab('profil')}
                        >
                          Lengkapi profil
                        </button>
                      ) : (
                        <span className="text-muted-foreground">Lengkap</span>
                      )}
                    </li>
                  )}
                </ul>
              </CardContent>
            </Card>
          </div>

          <Card className="min-w-0 gap-3 py-4">
            <CardHeader className="px-4 md:px-6">
              <CardTitle className="text-base">Aset per jenis</CardTitle>
              <CardDescription>Pilih jenis untuk menyaring daftar aset di bawah</CardDescription>
            </CardHeader>
            <CardContent className="px-4 md:px-6">
              {data.aset_per_jenis.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada aset terpetakan di unit ini.</p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {data.aset_per_jenis.map((a) => {
                    const meta = FEATURE_META[a.feature_type as FeatureType]
                    return (
                      <li key={a.feature_type}>
                        <button
                          type="button"
                          className="flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-3 text-sm hover:border-[#b8431f]"
                          onClick={() => saringDanGulir(() => setJenis(a.feature_type))}
                        >
                          <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: ikonHtml(a.feature_type as FeatureType, null, 20) }} />
                          <span>{meta?.label ?? a.feature_type}</span>
                          <strong className="tabular-nums">{formatAngka(a.jumlah)}</strong>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card className="min-w-0 gap-3 py-4">
            <CardHeader className="px-4 md:px-6">
              <CardTitle className="text-base">Gangguan terbaru</CardTitle>
              <CardDescription>
                Laporan terakhir di unit ini.{' '}
                <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={`/om?unit=${unitId}`}>
                  Buka Operasi &amp; Pemeliharaan
                </a>
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4 md:px-6">
              {data.gangguan_terbaru.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada laporan gangguan di unit ini.</p>
              ) : (
                <ul className="grid gap-3 text-sm">
                  {data.gangguan_terbaru.map((g) => (
                    <li key={g.id} className="grid gap-0.5 border-b border-border pb-3 last:border-0 last:pb-0">
                      <span className="flex flex-wrap items-baseline gap-x-2">
                        <strong>{LABEL_JENIS_GANGGUAN[g.jenis] ?? g.jenis}</strong>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{LABEL_STATUS_GANGGUAN[g.status] ?? g.status}</span>
                        <span className="text-muted-foreground">{formatTanggal(g.dilaporkan_pada)}</span>
                      </span>
                      <span className="text-muted-foreground">
                        {g.deskripsi} — {g.pelapor}
                        {g.aset_nama ? ` · Aset: ${g.aset_nama}` : ''}
                      </span>
                      {g.feature_id !== null && (
                        <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={tautanPeta(unitId, g.feature_id)}>
                          Lihat aset di peta
                        </a>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {tabAktif === 'ringkasan' && (
      <section ref={daftarRef} aria-label="Daftar aset unit" className="grid scroll-mt-4 gap-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">Daftar aset</h2>
            <p className="text-sm text-muted-foreground">
              {aset.data ? `${formatAngka(aset.data.total)} aset` : 'Aset jaringan existing unit ini'}
            </p>
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Cari nama atau kode aset</span>
            <input className={KELAS_INPUT} type="search" value={cari} onChange={(e) => setCari(e.target.value)} placeholder="Mis. SB 1 atau kode aset" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Jenis aset</span>
            <select className={KELAS_SELECT} value={jenis} onChange={(e) => setJenis(e.target.value)}>
              <option value="">Semua jenis</option>
              {JENIS_SEMUA.map((j) => (
                <option key={j} value={j}>{LABEL_JENIS[j]}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Kondisi</span>
            <select className={KELAS_SELECT} value={kondisi} onChange={(e) => setKondisi(e.target.value)}>
              <option value="">Semua kondisi</option>
              {KONDISI.map((k) => (
                <option key={k.value} value={k.value}>{k.label}</option>
              ))}
              <option value="rusak">Rusak / tidak berfungsi</option>
              <option value="belum_tercatat">Belum tercatat</option>
            </select>
          </label>
        </div>

        {aset.isError && (
          <StatusState
            tipe="gagal"
            judul="Daftar aset gagal dimuat"
            deskripsi={(aset.error as Error).message}
            aksi={
              <Button variant="outline" className="min-h-11" onClick={() => aset.refetch()} disabled={aset.isFetching}>
                {aset.isFetching ? 'Memuat…' : 'Coba lagi'}
              </Button>
            }
          />
        )}
        {aset.isPending && <StatusState tipe="memuat" judul="Memuat daftar aset" />}
        {aset.data && aset.data.data.length === 0 && (
          <StatusState tipe="kosong" judul="Tidak ada aset yang cocok" deskripsi="Ubah kata pencarian atau saringan jenis dan kondisi." />
        )}

        {aset.data && aset.data.data.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-[8px] border border-border bg-card">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-4 py-3 font-medium">Aset</th>
                    <th className="px-4 py-3 font-medium">Jenis</th>
                    <th className="px-4 py-3 font-medium">Atribut utama</th>
                    <th className="px-4 py-3 font-medium">Kondisi</th>
                    <th className="px-4 py-3 font-medium">Peta</th>
                  </tr>
                </thead>
                <tbody>
                  {aset.data.data.map((a) => (
                    <BarisAset
                      key={a.id}
                      aset={a}
                      unitId={unitId}
                      terbuka={detailId === a.id}
                      bolehKelolaAkurasi={canManageVerifikasi(user)}
                      onToggle={() => setDetailId(detailId === a.id ? null : a.id)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">
                Halaman {formatAngka(page)} dari {formatAngka(totalHalaman)}
              </span>
              <span className="flex gap-2">
                <Button variant="outline" className="min-h-11" disabled={page <= 1 || aset.isFetching} onClick={() => setPage(page - 1)}>
                  Sebelumnya
                </Button>
                <Button variant="outline" className="min-h-11" disabled={page >= totalHalaman || aset.isFetching} onClick={() => setPage(page + 1)}>
                  Berikutnya
                </Button>
              </span>
            </div>
          </>
        )}
      </section>
      )}
    </main>
  )
}

function KartuKpi({ judul, nilai, keterangan }: { judul: string; nilai: string; keterangan: string }) {
  return (
    <Card className="min-w-0 gap-1 py-4">
      <CardContent className="grid gap-1 px-4">
        <p className="text-sm text-muted-foreground">{judul}</p>
        <p className="text-2xl font-semibold tabular-nums tracking-tight">{nilai}</p>
        <p className="text-sm text-muted-foreground">{keterangan}</p>
      </CardContent>
    </Card>
  )
}

function BarisPerlu({ label, jumlah, aksi }: { label: string; jumlah: number; aksi: React.ReactNode }) {
  return (
    <li className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
      <span>
        {label}: <strong className="tabular-nums">{formatAngka(jumlah)}</strong>
      </span>
      {jumlah > 0 ? aksi : <span className="text-muted-foreground">Lengkap</span>}
    </li>
  )
}

function BarisAset({
  aset: a,
  unitId,
  terbuka,
  bolehKelolaAkurasi,
  onToggle,
}: {
  aset: AsetUnit
  unitId: number
  terbuka: boolean
  bolehKelolaAkurasi: boolean
  onToggle: () => void
}) {
  const meta = FEATURE_META[a.feature_type]
  const utama = atributUtamaAset(a)
  return (
    <>
      <tr className="border-b border-border last:border-0">
        <td className="px-4 py-2">
          <button type="button" className="flex min-h-11 items-center gap-2 text-left" onClick={onToggle} aria-expanded={terbuka}>
            <span aria-hidden="true" dangerouslySetInnerHTML={{ __html: ikonHtml(a.feature_type, null, 22) }} />
            <span className="grid">
              <span className="font-medium">{a.nama ?? meta?.label ?? a.feature_type}</span>
              <span className="text-xs text-muted-foreground">{a.kode_aset}</span>
            </span>
          </button>
        </td>
        <td className="px-4 py-2">{meta?.label ?? a.feature_type}</td>
        <td className="px-4 py-2">{utama || 'Belum tercatat'}</td>
        <td className="px-4 py-2">{labelKondisi(a.kondisi)}</td>
        <td className="px-4 py-2">
          <a className="inline-flex min-h-11 items-center font-medium text-[#b8431f] underline-offset-2 hover:underline" href={tautanPeta(unitId, a.id)}>
            Lihat di peta
          </a>
        </td>
      </tr>
      {terbuka && (
        <tr className="border-b border-border bg-muted/40">
          <td colSpan={5} className="px-4 py-3">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
              <Detail label="Status" nilai={a.status} />
              <Detail label="Tahun pasang" nilai={a.tahun_pasang} />
              <Detail label="Tahun bangun" nilai={a.tahun_bangun} />
              <Detail label="Elevasi (m)" nilai={a.elevasi_m} />
              <Detail label="Sumber dana" nilai={a.sumber_dana} />
              {a.feature_type === 'pompa' && (
                <>
                  <Detail label="Head pompa (m)" nilai={a.head_m} />
                  <Detail label="Daya pompa (kW)" nilai={a.daya_kw} />
                </>
              )}
              {a.feature_type === 'sumur_bor' && (
                <>
                  <Detail label="Kedalaman sumur (m)" nilai={a.kedalaman_m} />
                  <Detail label="Jenis pompa" nilai={a.jenis_pompa} />
                </>
              )}
            </dl>
            {a.feature_type !== 'pipa' && (
              <div className="mt-4 border-t border-border pt-3">
                <AkurasiTitikForm featureId={a.id} bolehKelola={bolehKelolaAkurasi} />
              </div>
            )}
          </td>
        </tr>
      )}
    </>
  )
}

function Detail({ label, nilai }: { label: string; nilai: string | number | null }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium">{nilai === null || nilai === '' ? 'Belum tercatat' : nilai}</dd>
    </div>
  )
}
