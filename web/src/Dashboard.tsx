import './preflight.css'
import { useQueries, useQuery } from '@tanstack/react-query'
import { fetchMe, fetchNetworks, kpspamTanpaUnit } from './api'
import { fetchDashboard, type DashboardData } from './dashboardApi'
import { Combobox } from '@/components/Combobox'
import { FeaturesChart } from '@/components/features-chart'
import { ImportsTable } from '@/components/imports-table'
import { KelengkapanCard } from './KelengkapanCard'
import { JatuhTempoCard } from './om/JatuhTempoPanel'
import { bolehCatat } from './om/omLogic'
import { SectionCards } from '@/components/section-cards'
import { StatusState } from '@/components/shared/StatusState'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { FEATURE_META } from './featureIcons'
import type { FeatureType } from './types'
import { navigate, usePathname } from './shell/navigasi'
import { formatKm } from './format'

// Label sumbu grafik yang lebih pendek dari label penuhnya. Tooltip tetap memakai label penuh.
const LABEL_SUMBU: Record<string, string> = {
  intake: 'Intake',
  bak_penahan_tekanan: 'Bak tekanan',
  sr: 'SR',
  valve: 'Katup',
  tapping: 'Tapping',
}

// Unit dibaca dari query string, misalnya /dashboard?unit=3. Tanpa parameter, statistik semua unit.
function readUnitId(): number | null {
  const id = Number(new URLSearchParams(window.location.search).get('unit'))
  return Number.isInteger(id) && id > 0 ? id : null
}

// Menjumlahkan statistik beberapa unit menjadi satu, bentuknya sama dengan satu unit.
function gabung(list: DashboardData[]) {
  const fitur = new Map<string, number>()
  const pipa = new Map<string, { jumlah: number; km: number }>()
  for (const d of list) {
    for (const f of d.fitur) fitur.set(f.feature_type, (fitur.get(f.feature_type) ?? 0) + f.jumlah)
    for (const p of d.pipa) {
      const c = pipa.get(p.fungsi) ?? { jumlah: 0, km: 0 }
      pipa.set(p.fungsi, { jumlah: c.jumlah + p.jumlah, km: c.km + p.km })
    }
  }
  return {
    fitur: [...fitur].map(([feature_type, jumlah]) => ({ feature_type, jumlah })),
    pipa: [...pipa].map(([fungsi, v]) => ({ fungsi, ...v })),
  }
}

/**
 * Halaman dasbor: statistik semua unit SPAM, atau satu unit bila ada ?unit=.
 * Kelengkapan per desa tidak bergantung pada unit dan tampil untuk editor dan admin.
 * Shell (sidebar + header) dipasang AppShell di main.tsx.
 */
export function DashboardPage() {
  // Berlangganan perubahan path supaya ?unit= yang ditulis navigate() langsung terbaca ulang.
  usePathname()
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  // Hanya baris jaringan yang merupakan unit SPAM (punya desa dan unit).
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)
  const unitId = readUnitId()
  // Hasilnya bergantung pada peran (sambungan rumah dan impor), jadi peran ikut kunci cache.
  const role = me.data?.role ?? 'anon'

  const satuUnit = useQuery({
    queryKey: ['dashboard', unitId, role],
    queryFn: () => fetchDashboard(unitId!),
    enabled: unitId !== null && !me.isPending,
  })

  // Tanpa ?unit, ambil statistik tiap unit.
  const semuaUnit = useQueries({
    queries: units.map((u) => ({
      queryKey: ['dashboard', u.id, role],
      queryFn: () => fetchDashboard(u.id),
      enabled: unitId === null && !me.isPending,
    })),
  })

  const sumber: DashboardData[] =
    unitId === null
      ? semuaUnit.flatMap((q) => (q.data ? [q.data] : []))
      : satuUnit.data
        ? [satuUnit.data]
        : []
  const agregat = gabung(sumber)
  const fitur = agregat.fitur
  const totalFitur = fitur.reduce((sum, f) => sum + f.jumlah, 0)
  const totalSr = fitur.find((f) => f.feature_type === 'sr')?.jumlah ?? 0
  const totalKm = agregat.pipa.reduce((sum, p) => sum + p.km, 0)
  const bisaSr = sumber.some((d) => d.bisa_melihat_sr)
  // KPI hanya boleh tampil sebagai angka setelah data tiba; sebelum itu skeleton.
  const memuat =
    me.isPending ||
    networks.isPending ||
    (unitId === null ? semuaUnit.some((q) => q.isPending) : satuUnit.isPending)
  const bisaKelengkapan = me.data?.role === 'editor' || me.data?.role === 'admin'
  const namaUnit =
    unitId === null ? null : (satuUnit.data?.jaringan ?? units.find((u) => u.id === unitId)?.nama ?? null)

  const gagalSatuUnit = unitId !== null && satuUnit.isError
  const gagalSemuaUnit =
    unitId === null && units.length > 0 && semuaUnit.every((q) => q.isError)
  const gagal = networks.isError || gagalSatuUnit || gagalSemuaUnit
  const kosong = !memuat && !gagal && sumber.length === 0

  // Palet grafik selaras identitas krem/ink/oranye bakar, bukan warna fitur peta.
  const PALET_GRAFIK = ['#b8431f', '#1f2937', '#c98a5e', '#7a8b6f', '#d9c7a7', '#8a5a44', '#5b6470', '#a9714b']
  const chartData = fitur.map((f, i) => {
    const meta = FEATURE_META[f.feature_type as FeatureType]
    const label = meta?.label ?? f.feature_type
    return {
      label,
      labelSumbu: LABEL_SUMBU[f.feature_type] ?? label,
      jumlah: f.jumlah,
      color: PALET_GRAFIK[i % PALET_GRAFIK.length],
    }
  })
  const kmTerpanjang = Math.max(0, ...agregat.pipa.map((p) => p.km))

  return (
    <main className="mx-auto flex w-full max-w-[1400px] flex-1 flex-col gap-5 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-[8px] border border-border bg-card px-4 py-4 md:px-6">
        <div className="grid gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Dasbor</h1>
          <p className="text-sm text-muted-foreground">
            {unitId === null
              ? me.data?.role === 'kpspam'
                ? 'Ringkasan jaringan unit SPAM tugas Anda.'
                : 'Ringkasan jaringan semua unit SPAM.'
              : namaUnit
                ? `Ringkasan jaringan unit SPAM ${namaUnit}.`
                : 'Ringkasan jaringan unit SPAM terpilih.'}
          </p>
        </div>
        <div className="w-full max-w-sm [&_input]:min-h-11">
          <Combobox
            id="pemilih-unit"
            label="Unit SPAM"
            options={[
              { value: '', label: me.data?.role === 'kpspam' ? 'Semua unit tugas' : 'Semua unit SPAM' },
              ...units.map((u) => ({ value: String(u.id), label: u.nama })),
            ]}
            value={unitId === null ? '' : String(unitId)}
            onChange={(v) => navigate(v === '' ? '/dashboard' : `/dashboard?unit=${v}`)}
            placeholder="Pilih atau cari unit…"
            disabled={networks.isPending}
            emptyText="Tidak ada unit yang cocok."
          />
        </div>
      </div>

      {networks.isError && (
        <StatusState
          tipe="gagal"
          judul="Daftar unit gagal dimuat"
          deskripsi={(networks.error as Error).message}
          aksi={
            <Button variant="outline" onClick={() => networks.refetch()} disabled={networks.isFetching}>
              {networks.isFetching ? 'Memuat…' : 'Coba lagi'}
            </Button>
          }
        />
      )}
      {gagalSatuUnit && (
        <StatusState
          tipe="gagal"
          judul="Statistik unit gagal dimuat"
          deskripsi={(satuUnit.error as Error).message}
          aksi={
            <Button variant="outline" onClick={() => satuUnit.refetch()} disabled={satuUnit.isFetching}>
              {satuUnit.isFetching ? 'Memuat…' : 'Coba lagi'}
            </Button>
          }
        />
      )}
      {gagalSemuaUnit && (
        <StatusState
          tipe="gagal"
          judul="Statistik semua unit gagal dimuat"
          deskripsi={(semuaUnit[0].error as Error).message}
          aksi={
            <Button
              variant="outline"
              onClick={() => semuaUnit.forEach((q) => q.refetch())}
              disabled={semuaUnit.some((q) => q.isFetching)}
            >
              {semuaUnit.some((q) => q.isFetching) ? 'Memuat…' : 'Coba lagi'}
            </Button>
          }
        />
      )}

      {unitId === null && !gagalSemuaUnit && sumber.length > 0 && semuaUnit.some((q) => q.isError) && (
        <p className="text-sm text-muted-foreground" role="status">
          Sebagian unit gagal dimuat; angka di bawah hanya dari {sumber.length} dari {units.length} unit.
        </p>
      )}

      {kosong && kpspamTanpaUnit(me.data ?? null) && (
        <StatusState
          tipe="kosong"
          judul="Akun belum ditugaskan unit"
          deskripsi="Akun KPSPAM ini belum ditugaskan unit SPAM oleh admin, jadi belum ada data yang bisa ditampilkan. Hubungi admin untuk penugasan unit."
        />
      )}
      {kosong && !kpspamTanpaUnit(me.data ?? null) && (
        <StatusState
          tipe="kosong"
          judul="Belum ada data jaringan"
          deskripsi={
            unitId === null
              ? 'Belum ada unit SPAM dengan data jaringan yang bisa diringkas.'
              : 'Unit ini belum punya data jaringan yang bisa diringkas.'
          }
          aksi={
            bisaKelengkapan ? (
              <Button variant="outline" onClick={() => navigate('/impor')}>
                Impor data
              </Button>
            ) : undefined
          }
        />
      )}

      {(sumber.length > 0 || memuat) && (
        <SectionCards memuat={memuat && sumber.length === 0} totalFitur={totalFitur} totalKm={totalKm} jenis={fitur.length} bisaSr={bisaSr} totalSr={totalSr} />
      )}

      {sumber.length > 0 && (
        <>
          <FeaturesChart data={chartData} />
          <Card className="min-w-0 gap-3 py-4">
            <CardHeader className="px-4 md:px-6">
              <CardTitle className="text-base">Pipa per fungsi</CardTitle>
              <CardDescription>Panjang dan jumlah ruas</CardDescription>
            </CardHeader>
            <CardContent className="px-4 md:px-6">
              {agregat.pipa.length === 0 ? (
                <p className="text-sm text-muted-foreground">Belum ada pipa.</p>
              ) : (
                <ul className="grid gap-x-10 gap-y-4 text-sm md:grid-cols-2">
                  {agregat.pipa.map((p) => (
                    <li key={p.fungsi} className="grid gap-1.5">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className="font-medium capitalize">{p.fungsi}</span>
                        <span className="tabular-nums text-muted-foreground">
                          {formatKm(p.km)} · {p.jumlah} ruas
                        </span>
                      </span>
                      <span className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <span
                          className="block h-full rounded-full bg-[#b8431f]"
                          style={{ width: `${kmTerpanjang > 0 ? Math.max(2, (p.km / kmTerpanjang) * 100) : 0}%` }}
                        />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </>
      )}

      {unitId !== null && bisaSr && <ImportsTable rows={satuUnit.data?.impor_terakhir ?? []} />}

      {bisaKelengkapan && <KelengkapanCard />}
      {unitId !== null && me.data && <JatuhTempoCard networkId={unitId} bisaCatat={bolehCatat(me.data.role)} />}
    </main>
  )
}
