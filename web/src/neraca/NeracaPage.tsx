import '../preflight.css'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { canManageTargetNeraca, canReadNeraca, fetchMe } from '../api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  fetchDasborNeraca,
  fetchPengaturanNeraca,
  fetchSistemNeraca,
  fetchTargetCapaian,
  hapusTargetCapaian,
  simpanPengaturanNeraca,
  tambahTargetCapaian,
  ubahTargetCapaian,
  urlEksporNeraca,
  type AsumsiNeraca,
  type IsianTarget,
  type PilihanNeraca,
  type Rekap,
  type TargetCapaian,
} from './neracaApi'
import {
  LABEL_CAKUPAN_TARGET,
  LABEL_CARA_PEMETAAN,
  LABEL_KEBERFUNGSIAN,
  LABEL_PENANDA,
  LABEL_STATUS_NERACA,
  LABEL_STATUS_VERIFIKASI,
  LABEL_SUMBER_TARGET,
  LABEL_WILAYAH_SASARAN,
  bacaAngka,
  formatBilangan,
  formatDesimal,
  formatPersenSatuDesimal,
  judulRekonsiliasi,
  keteranganTarget,
  teksAngka,
  validasiAsumsi,
} from './neracaLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

function IsianAngka({
  label,
  nilai,
  ubah,
  keterangan,
}: {
  label: string
  nilai: string
  ubah: (v: string) => void
  keterangan?: string
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input
        className={KELAS_INPUT}
        inputMode="decimal"
        value={nilai}
        onChange={(e) => ubah(e.target.value)}
      />
      {keterangan ? <span className="text-xs text-muted-foreground">{keterangan}</span> : null}
    </label>
  )
}

function BarisRekap({ label, rekap, tebal }: { label: string; rekap: Rekap; tebal?: boolean }) {
  const kelas = tebal ? 'font-semibold' : ''
  return (
    <tr className="border-t border-border">
      <td className={`px-3 py-2 ${kelas}`}>{label}</td>
      <td className={`px-3 py-2 text-right ${kelas}`}>{formatBilangan(rekap.jumlah_sistem)}</td>
      <td className="px-3 py-2 text-right">
        {formatBilangan(rekap.sr_mengalir)} / {formatBilangan(rekap.sr_terpasang)}
      </td>
      <td className="px-3 py-2 text-right">{formatBilangan(rekap.jiwa_terlayani)}</td>
      <td className="px-3 py-2 text-right">
        {rekap.berfungsi_baik} / {rekap.berfungsi_sebagian} / {rekap.tidak_berfungsi} /{' '}
        {rekap.keberfungsian_belum_dinilai}
      </td>
      <td className="px-3 py-2 text-right">
        {rekap.neraca_cukup} / {rekap.neraca_kekurangan_air} / {rekap.neraca_belum_cukup_data}
      </td>
      <td className="px-3 py-2 text-right">{formatBilangan(rekap.potensi_tambah_sr)}</td>
      <td className="px-3 py-2 text-right">{formatBilangan(rekap.jumlah_belum_terverifikasi)}</td>
    </tr>
  )
}

const TARGET_KOSONG: IsianTarget = {
  sumber: 'jakstrada',
  tahun: 2027,
  cakupan_wilayah: 'sasaran',
  kecamatan: null,
  kode_kemendagri_desa: null,
  target_persen: null,
  target_jiwa: null,
  target_sr: null,
  keterangan: null,
}

/**
 * Dasbor internal neraca air dan target (KAK tahap 4). Agregat resmi
 * hanya data terverifikasi; mode internal menampilkan semua sistem
 * dengan penanda belum terverifikasi. Bukan dasbor publik (tahap 6).
 */
export function NeracaPage() {
  const queryClient = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const bolehBaca = canReadNeraca(me.data ?? null)
  const bolehKelola = canManageTargetNeraca(me.data ?? null)

  const [hanyaResmi, setHanyaResmi] = useState(true)
  const [asumsiSementara, setAsumsiSementara] = useState<AsumsiNeraca | null>(null)
  const pilihan: PilihanNeraca = { hanyaResmi, asumsiSementara }

  const dasbor = useQuery({
    queryKey: ['neraca-dasbor', pilihan],
    queryFn: () => fetchDasborNeraca(pilihan),
    enabled: bolehBaca,
  })
  const sistem = useQuery({
    queryKey: ['neraca-sistem', pilihan],
    queryFn: () => fetchSistemNeraca(pilihan),
    enabled: bolehBaca,
  })
  const pengaturan = useQuery({
    queryKey: ['neraca-pengaturan'],
    queryFn: fetchPengaturanNeraca,
    enabled: bolehBaca,
  })
  const target = useQuery({
    queryKey: ['neraca-target'],
    queryFn: fetchTargetCapaian,
    enabled: bolehBaca,
  })

  // Formulir asumsi mengikuti asumsi tersimpan/bawaan sampai diubah.
  const [standar, setStandar] = useState('')
  const [kehilangan, setKehilangan] = useState('')
  const [jiwaPerSr, setJiwaPerSr] = useState('')
  const [pesanAsumsi, setPesanAsumsi] = useState<string | null>(null)
  useEffect(() => {
    if (pengaturan.data && standar === '') {
      setStandar(teksAngka(pengaturan.data.asumsi.standar_liter_per_orang_hari))
      setKehilangan(teksAngka(pengaturan.data.asumsi.kehilangan_persen))
      setJiwaPerSr(teksAngka(pengaturan.data.asumsi.jiwa_per_sr))
    }
  }, [pengaturan.data, standar])

  const bacaAsumsiForm = (): AsumsiNeraca | null => {
    const asumsi: AsumsiNeraca = {
      standar_liter_per_orang_hari: bacaAngka(standar) ?? Number.NaN,
      kehilangan_persen: bacaAngka(kehilangan) ?? Number.NaN,
      jiwa_per_sr: bacaAngka(jiwaPerSr) ?? Number.NaN,
    }
    const galat = validasiAsumsi(asumsi)
    if (galat) {
      setPesanAsumsi(galat)
      return null
    }
    setPesanAsumsi(null)
    return asumsi
  }

  const simpanAsumsi = useMutation({
    mutationFn: simpanPengaturanNeraca,
    onSuccess: () => {
      setAsumsiSementara(null)
      void queryClient.invalidateQueries({ queryKey: ['neraca-pengaturan'] })
      void queryClient.invalidateQueries({ queryKey: ['neraca-dasbor'] })
      void queryClient.invalidateQueries({ queryKey: ['neraca-sistem'] })
    },
    onError: (e) => setPesanAsumsi((e as Error).message),
  })

  const [saringStatus, setSaringStatus] = useState('semua')
  const daftarSistem = (sistem.data?.data ?? []).filter(
    (s) => saringStatus === 'semua' || s.neraca.status === saringStatus,
  )

  // Formulir target (admin).
  const [isianTarget, setIsianTarget] = useState<IsianTarget>(TARGET_KOSONG)
  const [targetDiubah, setTargetDiubah] = useState<TargetCapaian | null>(null)
  const [pesanTarget, setPesanTarget] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState('')
  const segarkanTarget = () => {
    void queryClient.invalidateQueries({ queryKey: ['neraca-target'] })
    void queryClient.invalidateQueries({ queryKey: ['neraca-dasbor'] })
  }
  const simpanTarget = useMutation({
    mutationFn: () =>
      targetDiubah
        ? ubahTargetCapaian(targetDiubah.id, isianTarget)
        : tambahTargetCapaian(isianTarget),
    onSuccess: () => {
      setIsianTarget(TARGET_KOSONG)
      setTargetDiubah(null)
      setPesanTarget(null)
      segarkanTarget()
    },
    onError: (e) => setPesanTarget((e as Error).message),
  })
  const hapusTarget = useMutation({
    mutationFn: (id: number) => hapusTargetCapaian(id, alasanHapus.trim()),
    onSuccess: () => {
      setAlasanHapus('')
      setPesanTarget(null)
      segarkanTarget()
    },
    onError: (e) => setPesanTarget((e as Error).message),
  })

  if (me.isPending) return <p className="p-4 text-sm text-muted-foreground">Memuat…</p>
  if (!bolehBaca) {
    return (
      <div className="grid gap-4 p-4">
        <Card>
          <CardHeader>
            <CardTitle>Neraca Air &amp; Target</CardTitle>
            <CardDescription>
              Dasbor internal ini untuk editor, admin, bendahara (baca-saja), dan pengelola
              KPSPAM (unit tugasnya). Peran Anda tidak punya akses; ringkasan publik agregat
              disiapkan sebagai tahap berikutnya.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  const data = dasbor.data?.data
  const meta = dasbor.data?.meta
  const wilayah = data ? (hanyaResmi ? data.wilayah_resmi : data.wilayah_internal) : null

  return (
    <div className="grid gap-4 p-4">
      <div className="grid gap-2">
        <h1 className="text-xl font-semibold">Neraca Air &amp; Target</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Neraca air per sistem dari debit andal musim kemarau, kebutuhan jiwa terlayani, dan
          kehilangan air perkiraan, beserta potensi penambahan SR dan rekonsiliasi capaian
          terhadap target. Wilayah sasaran adalah 179 desa/kelurahan Lampiran 1 KAK (Cianjur
          Utara dan Tengah), dipisahkan dari seluruh kabupaten agar capaian tidak bias oleh
          wilayah di luar lingkup. Data kurang ditampilkan sebagai belum cukup data, bukan
          angka karangan.
        </p>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Mode agregat">
          <Button
            variant={hanyaResmi ? 'default' : 'outline'}
            className={`min-h-11 ${hanyaResmi ? KELAS_TOMBOL_UTAMA : ''}`}
            onClick={() => setHanyaResmi(true)}
          >
            Agregat resmi (terverifikasi)
          </Button>
          <Button
            variant={!hanyaResmi ? 'default' : 'outline'}
            className={`min-h-11 ${!hanyaResmi ? KELAS_TOMBOL_UTAMA : ''}`}
            onClick={() => setHanyaResmi(false)}
          >
            Internal (semua, berpenanda)
          </Button>
          <a className="min-h-11 content-center rounded-lg border border-border px-4 text-sm" href={urlEksporNeraca('csv', pilihan)}>
            Ekspor CSV
          </a>
          <a className="min-h-11 content-center rounded-lg border border-border px-4 text-sm" href={urlEksporNeraca('xlsx', pilihan)}>
            Ekspor XLSX
          </a>
        </div>
        {data?.scope_terbatas_unit ? (
          <p className="text-sm text-muted-foreground">
            Akun KPSPAM: rekap dan rincian terbatas pada unit tugas Anda.
          </p>
        ) : null}
        {!hanyaResmi && data ? (
          <p className="text-sm text-amber-700">
            Mode internal memasukkan {formatBilangan(data.wilayah_internal.seluruh_kabupaten.jumlah_belum_terverifikasi)}{' '}
            sistem yang belum terverifikasi; angka resmi hanya pada mode agregat resmi.
          </p>
        ) : null}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Asumsi neraca</CardTitle>
          <CardDescription>
            Standar bawaan 60 liter/orang/hari adalah batas bawah kebutuhan pokok SPM.
            Kehilangan air dan jiwa per SR adalah asumsi yang dapat diatur dan selalu tampil
            di sini. {meta?.rumus}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <IsianAngka label="Standar (liter/orang/hari)" nilai={standar} ubah={setStandar} />
            <IsianAngka
              label="Kehilangan air perkiraan (%)"
              nilai={kehilangan}
              ubah={setKehilangan}
              keterangan="Persen dari air yang diproduksi."
            />
            <IsianAngka
              label="Asumsi jiwa per SR"
              nilai={jiwaPerSr}
              ubah={setJiwaPerSr}
              keterangan="Dipakai bila jiwa/SR sistem belum tercatat."
            />
          </div>
          {meta?.standar_di_bawah_spm ? (
            <p className="text-sm text-amber-700">
              Standar yang dipakai di bawah batas bawah SPM 60 liter/orang/hari.
            </p>
          ) : null}
          {pesanAsumsi ? <p className="text-sm text-red-700">{pesanAsumsi}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button
              className={KELAS_TOMBOL_UTAMA}
              onClick={() => {
                const asumsi = bacaAsumsiForm()
                if (asumsi) setAsumsiSementara(asumsi)
              }}
            >
              Hitung dengan asumsi ini
            </Button>
            {asumsiSementara ? (
              <Button variant="outline" className="min-h-11" onClick={() => setAsumsiSementara(null)}>
                Kembali ke asumsi tersimpan
              </Button>
            ) : null}
            {bolehKelola ? (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={simpanAsumsi.isPending}
                onClick={() => {
                  const asumsi = bacaAsumsiForm()
                  if (asumsi) simpanAsumsi.mutate(asumsi)
                }}
              >
                Simpan sebagai asumsi resmi (admin)
              </Button>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">
            {pengaturan.data?.tersimpan
              ? `Asumsi tersimpan oleh ${pengaturan.data.diperbarui_oleh ?? '-'} pada ${pengaturan.data.diperbarui_pada ?? '-'}.`
              : 'Asumsi tersimpan belum diatur admin; yang dipakai adalah bawaan aplikasi.'}
            {asumsiSementara ? ' Perhitungan saat ini memakai asumsi sementara dari formulir.' : ''}
          </p>
        </CardContent>
      </Card>

      {dasbor.isPending ? <p className="text-sm text-muted-foreground">Memuat dasbor…</p> : null}
      {dasbor.isError ? (
        <p className="text-sm text-red-700">{(dasbor.error as Error).message}</p>
      ) : null}

      {data && wilayah ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Rekap wilayah ({hanyaResmi ? 'agregat resmi' : 'internal'})
              </CardTitle>
              <CardDescription>
                Desa sasaran menurut {data.sasaran_kak.sumber}: {data.sasaran_kak.jumlah_desa}{' '}
                desa ({data.sasaran_kak.cianjur_utara} Cianjur Utara,{' '}
                {data.sasaran_kak.cianjur_tengah} Cianjur Tengah). Sistem belum terpetakan
                tidak dihitung sebagai sasaran maupun luar sasaran.
              </CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Wilayah</th>
                    <th className="px-3 py-2 text-right font-medium">Sistem</th>
                    <th className="px-3 py-2 text-right font-medium">SR mengalir / terpasang</th>
                    <th className="px-3 py-2 text-right font-medium">Jiwa terlayani</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Keberfungsian baik / sebagian / tidak / belum dinilai
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Neraca cukup / kekurangan / belum cukup data
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Potensi tambah SR</th>
                    <th className="px-3 py-2 text-right font-medium">Belum terverifikasi</th>
                  </tr>
                </thead>
                <tbody>
                  <BarisRekap label="179 desa sasaran" rekap={wilayah.sasaran} tebal />
                  <BarisRekap label="Bukan desa sasaran" rekap={wilayah.bukan_sasaran} />
                  <BarisRekap label="Belum terpetakan" rekap={wilayah.belum_terpetakan} />
                  <BarisRekap label="Seluruh kabupaten" rekap={wilayah.seluruh_kabupaten} tebal />
                </tbody>
              </table>
              <p className="mt-2 text-xs text-muted-foreground">
                Data SPM hasil sinkron APIAMIS (baca saja, tidak dicampur ke agregat resmi):{' '}
                {formatBilangan(data.spm_sinkron.jumlah_desa)} desa,{' '}
                {formatBilangan(data.spm_sinkron.sr)} SR, {formatBilangan(data.spm_sinkron.jiwa)}{' '}
                jiwa.
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Rekonsiliasi capaian terhadap target</CardTitle>
              <CardDescription>
                Capaian mengikuti mode {hanyaResmi ? 'agregat resmi (terverifikasi)' : 'internal'}.
                Target kosong ditampilkan belum diatur.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid gap-3">
              {data.rekonsiliasi.map((baris, i) => (
                <div key={i} className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-medium">{judulRekonsiliasi(baris)}</p>
                  <p className="text-muted-foreground">{keteranganTarget(baris)}</p>
                  <p>
                    Capaian {formatBilangan(baris.hasil.capaian_jiwa)} jiwa,{' '}
                    {formatBilangan(baris.hasil.capaian_sr_mengalir)} SR mengalir
                    {baris.hasil.persen_terhadap_target_jiwa !== null
                      ? ` — ${formatPersenSatuDesimal(baris.hasil.persen_terhadap_target_jiwa)} dari target jiwa (selisih ${formatBilangan(baris.hasil.selisih_jiwa)})`
                      : ''}
                    {baris.hasil.persen_terhadap_target_sr !== null
                      ? ` — ${formatPersenSatuDesimal(baris.hasil.persen_terhadap_target_sr)} dari target SR (selisih ${formatBilangan(baris.hasil.selisih_sr)})`
                      : ''}
                    .
                  </p>
                  {baris.target?.keterangan ? (
                    <p className="text-muted-foreground">{baris.target.keterangan}</p>
                  ) : null}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Rekap per kecamatan</CardTitle>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Kecamatan</th>
                    <th className="px-3 py-2 text-right font-medium">Sistem</th>
                    <th className="px-3 py-2 text-right font-medium">SR mengalir / terpasang</th>
                    <th className="px-3 py-2 text-right font-medium">Jiwa terlayani</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Keberfungsian baik / sebagian / tidak / belum dinilai
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Neraca cukup / kekurangan / belum cukup data
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Potensi tambah SR</th>
                    <th className="px-3 py-2 text-right font-medium">Belum terverifikasi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.per_kecamatan.map((k) => (
                    <BarisRekap
                      key={k.kecamatan}
                      label={`${k.kecamatan} (${k.sistem_sasaran} sasaran${k.sistem_belum_terpetakan ? `, ${k.sistem_belum_terpetakan} belum terpetakan` : ''})`}
                      rekap={k.rekap}
                    />
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <details className="rounded-xl border border-border bg-card p-4">
            <summary className="min-h-11 cursor-pointer content-center text-sm font-semibold">
              Rekap per desa ({data.per_desa.length} desa dengan sistem terdaftar)
            </summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="text-left text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Desa</th>
                    <th className="px-3 py-2 text-right font-medium">Sistem</th>
                    <th className="px-3 py-2 text-right font-medium">SR mengalir / terpasang</th>
                    <th className="px-3 py-2 text-right font-medium">Jiwa terlayani</th>
                    <th className="px-3 py-2 text-right font-medium">
                      Keberfungsian baik / sebagian / tidak / belum dinilai
                    </th>
                    <th className="px-3 py-2 text-right font-medium">
                      Neraca cukup / kekurangan / belum cukup data
                    </th>
                    <th className="px-3 py-2 text-right font-medium">Potensi tambah SR</th>
                    <th className="px-3 py-2 text-right font-medium">Belum terverifikasi</th>
                  </tr>
                </thead>
                <tbody>
                  {data.per_desa.map((d) => (
                    <BarisRekap
                      key={`${d.kecamatan}-${d.desa}`}
                      label={`${d.desa}, ${d.kecamatan} — ${LABEL_WILAYAH_SASARAN[d.wilayah_sasaran ?? ''] ?? 'Belum terpetakan'}`}
                      rekap={d.rekap}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Neraca per sistem</CardTitle>
          <CardDescription>
            Penanda kekurangan air, tidak berfungsi, dan berfungsi sebagian beserta rekomendasi
            berbasis aturan. Potensi SR adalah kapasitas air saja; jangkauan jaringan dan
            kepadatan permukiman belum dimodelkan.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <label className="grid max-w-xs gap-1 text-sm">
            <span className="font-medium">Saring status neraca</span>
            <select
              className={KELAS_INPUT}
              value={saringStatus}
              onChange={(e) => setSaringStatus(e.target.value)}
            >
              <option value="semua">Semua status</option>
              <option value="cukup">Cukup</option>
              <option value="kekurangan_air">Kekurangan air</option>
              <option value="belum_cukup_data">Belum cukup data</option>
            </select>
          </label>
          {sistem.isPending ? <p className="text-sm text-muted-foreground">Memuat sistem…</p> : null}
          {sistem.isError ? (
            <p className="text-sm text-red-700">{(sistem.error as Error).message}</p>
          ) : null}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Sistem</th>
                  <th className="px-3 py-2 font-medium">Wilayah</th>
                  <th className="px-3 py-2 font-medium">Verifikasi</th>
                  <th className="px-3 py-2 text-right font-medium">Debit andal (lps)</th>
                  <th className="px-3 py-2 text-right font-medium">Kebutuhan total (liter/hari)</th>
                  <th className="px-3 py-2 text-right font-medium">Sisa (liter/hari)</th>
                  <th className="px-3 py-2 text-right font-medium">Pemanfaatan</th>
                  <th className="px-3 py-2 text-right font-medium">Potensi SR</th>
                  <th className="px-3 py-2 font-medium">Penanda &amp; rekomendasi</th>
                </tr>
              </thead>
              <tbody>
                {daftarSistem.map((s) => (
                  <tr key={s.network_id} className="border-t border-border align-top">
                    <td className="px-3 py-2">
                      <span className="font-medium">{s.nama_sistem}</span>
                      <span className="block text-xs text-muted-foreground">
                        {s.desa ?? 'Desa belum tercatat'}, {s.kecamatan ?? 'kecamatan belum tercatat'} ·{' '}
                        {LABEL_KEBERFUNGSIAN[s.status_keberfungsian] ?? s.status_keberfungsian} · SR{' '}
                        {formatBilangan(s.sr_mengalir)}/{formatBilangan(s.sr_terpasang)}
                        {s.kinerja_tahun
                          ? ` · kinerja ${s.kinerja_tahun} triwulan ${s.kinerja_triwulan}`
                          : ' · kinerja belum diisi'}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {LABEL_WILAYAH_SASARAN[s.wilayah_sasaran] ?? s.wilayah_sasaran}
                      <span className="block text-xs text-muted-foreground">
                        {s.wilayah ? `${s.wilayah} · ` : ''}
                        {LABEL_CARA_PEMETAAN[s.cara_pemetaan] ?? s.cara_pemetaan}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {LABEL_STATUS_VERIFIKASI[s.status_verifikasi] ?? s.status_verifikasi}
                      {!s.masuk_agregat_resmi ? (
                        <span className="block text-xs text-amber-700">belum masuk agregat resmi</span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 text-right">{formatDesimal(s.neraca.debit_andal_lps)}</td>
                    <td className="px-3 py-2 text-right">
                      {formatBilangan(s.neraca.kebutuhan_total_liter_per_hari)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatBilangan(s.neraca.sisa_liter_per_hari)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatPersenSatuDesimal(s.neraca.tingkat_pemanfaatan_persen)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {s.neraca.potensi_tambah_sr === null
                        ? 'belum cukup data'
                        : formatBilangan(s.neraca.potensi_tambah_sr)}
                    </td>
                    <td className="px-3 py-2">
                      <span className="font-medium">
                        {LABEL_STATUS_NERACA[s.neraca.status] ?? s.neraca.status}
                      </span>
                      {s.neraca.penanda.length ? (
                        <span className="block text-xs text-amber-700">
                          {s.neraca.penanda.map((p) => LABEL_PENANDA[p] ?? p).join(', ')}
                        </span>
                      ) : null}
                      {s.neraca.alasan_belum_cukup.map((a) => (
                        <span key={a} className="block text-xs text-muted-foreground">
                          {a}
                        </span>
                      ))}
                      {s.neraca.jiwa_estimasi ? (
                        <span className="block text-xs text-muted-foreground">
                          Jiwa terlayani estimasi dari SR mengalir.
                        </span>
                      ) : null}
                      <details>
                        <summary className="cursor-pointer text-xs text-muted-foreground">
                          Rekomendasi
                        </summary>
                        <ul className="mt-1 list-disc pl-4 text-xs">
                          {s.neraca.rekomendasi.map((r) => (
                            <li key={r}>{r}</li>
                          ))}
                        </ul>
                      </details>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {daftarSistem.length === 0 && !sistem.isPending ? (
            <p className="text-sm text-muted-foreground">
              Tidak ada sistem pada mode dan saringan ini.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Target capaian</CardTitle>
          <CardDescription>
            Target Jakstrada, SPM RPJMD, dan RISPAM diatur admin dengan sumber dan tahun
            tertulis. Target yang belum diatur tidak dikarang angkanya.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {(target.data ?? []).map((t) => (
            <div key={t.id} className="rounded-lg border border-border p-3 text-sm">
              <p className="font-medium">
                {LABEL_SUMBER_TARGET[t.sumber] ?? t.sumber} {t.tahun} —{' '}
                {t.cakupan_wilayah === 'kecamatan'
                  ? `Kecamatan ${t.kecamatan}`
                  : t.cakupan_wilayah === 'desa'
                    ? `Desa ${t.desa_sasaran ?? t.kode_kemendagri_desa}`
                    : (LABEL_CAKUPAN_TARGET[t.cakupan_wilayah] ?? t.cakupan_wilayah)}
              </p>
              <p className="text-muted-foreground">
                {[
                  t.target_persen !== null ? `${formatDesimal(t.target_persen)}%` : null,
                  t.target_jiwa !== null ? `${formatBilangan(t.target_jiwa)} jiwa` : null,
                  t.target_sr !== null ? `${formatBilangan(t.target_sr)} SR` : null,
                ]
                  .filter(Boolean)
                  .join(', ')}
                {t.keterangan ? ` — ${t.keterangan}` : ''} · diperbarui {t.diperbarui_oleh}{' '}
                {t.diperbarui_pada}
              </p>
              {bolehKelola ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => {
                      setTargetDiubah(t)
                      setIsianTarget({
                        sumber: t.sumber,
                        tahun: t.tahun,
                        cakupan_wilayah: t.cakupan_wilayah,
                        kecamatan: t.kecamatan,
                        kode_kemendagri_desa: t.kode_kemendagri_desa,
                        target_persen: t.target_persen,
                        target_jiwa: t.target_jiwa,
                        target_sr: t.target_sr,
                        keterangan: t.keterangan,
                      })
                    }}
                  >
                    Ubah
                  </Button>
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={!alasanHapus.trim() || hapusTarget.isPending}
                    onClick={() => hapusTarget.mutate(t.id)}
                  >
                    Hapus (beralasan di bawah)
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
          {(target.data ?? []).length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada target yang diatur.</p>
          ) : null}

          {bolehKelola ? (
            <div className="grid gap-3 rounded-lg border border-border p-3">
              <p className="text-sm font-semibold">
                {targetDiubah ? `Ubah target #${targetDiubah.id}` : 'Tambah target'} (admin)
              </p>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Sumber target</span>
                  <select
                    className={KELAS_INPUT}
                    value={isianTarget.sumber ?? 'jakstrada'}
                    onChange={(e) => setIsianTarget({ ...isianTarget, sumber: e.target.value })}
                  >
                    {Object.entries(LABEL_SUMBER_TARGET).map(([nilai, label]) => (
                      <option key={nilai} value={nilai}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <IsianAngka
                  label="Tahun target"
                  nilai={teksAngka(isianTarget.tahun)}
                  ubah={(v) => setIsianTarget({ ...isianTarget, tahun: bacaAngka(v) })}
                />
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Cakupan wilayah</span>
                  <select
                    className={KELAS_INPUT}
                    value={isianTarget.cakupan_wilayah ?? 'sasaran'}
                    onChange={(e) =>
                      setIsianTarget({ ...isianTarget, cakupan_wilayah: e.target.value })
                    }
                  >
                    {Object.entries(LABEL_CAKUPAN_TARGET).map(([nilai, label]) => (
                      <option key={nilai} value={nilai}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {isianTarget.cakupan_wilayah === 'kecamatan' ? (
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Kecamatan</span>
                    <input
                      className={KELAS_INPUT}
                      value={isianTarget.kecamatan ?? ''}
                      onChange={(e) =>
                        setIsianTarget({ ...isianTarget, kecamatan: e.target.value || null })
                      }
                    />
                  </label>
                ) : null}
                {isianTarget.cakupan_wilayah === 'desa' ? (
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Kode Kemendagri desa</span>
                    <input
                      className={KELAS_INPUT}
                      placeholder="32.03.09.2009"
                      value={isianTarget.kode_kemendagri_desa ?? ''}
                      onChange={(e) =>
                        setIsianTarget({
                          ...isianTarget,
                          kode_kemendagri_desa: e.target.value || null,
                        })
                      }
                    />
                  </label>
                ) : null}
                <IsianAngka
                  label="Target persen (boleh kosong)"
                  nilai={teksAngka(isianTarget.target_persen)}
                  ubah={(v) => setIsianTarget({ ...isianTarget, target_persen: bacaAngka(v) })}
                />
                <IsianAngka
                  label="Target jiwa (boleh kosong)"
                  nilai={teksAngka(isianTarget.target_jiwa)}
                  ubah={(v) => setIsianTarget({ ...isianTarget, target_jiwa: bacaAngka(v) })}
                />
                <IsianAngka
                  label="Target SR (boleh kosong)"
                  nilai={teksAngka(isianTarget.target_sr)}
                  ubah={(v) => setIsianTarget({ ...isianTarget, target_sr: bacaAngka(v) })}
                />
              </div>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Keterangan sumber dokumen</span>
                <input
                  className={KELAS_INPUT}
                  value={isianTarget.keterangan ?? ''}
                  onChange={(e) =>
                    setIsianTarget({ ...isianTarget, keterangan: e.target.value || null })
                  }
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Alasan menghapus target (untuk tombol Hapus)</span>
                <input
                  className={KELAS_INPUT}
                  value={alasanHapus}
                  onChange={(e) => setAlasanHapus(e.target.value)}
                />
              </label>
              {pesanTarget ? <p className="text-sm text-red-700">{pesanTarget}</p> : null}
              <div className="flex flex-wrap gap-2">
                <Button
                  className={KELAS_TOMBOL_UTAMA}
                  disabled={simpanTarget.isPending}
                  onClick={() => simpanTarget.mutate()}
                >
                  {targetDiubah ? 'Simpan perubahan target' : 'Tambah target'}
                </Button>
                {targetDiubah ? (
                  <Button
                    variant="outline"
                    className="min-h-11"
                    onClick={() => {
                      setTargetDiubah(null)
                      setIsianTarget(TARGET_KOSONG)
                    }}
                  >
                    Batal ubah
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Mengatur target dan asumsi resmi hanya untuk admin.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
