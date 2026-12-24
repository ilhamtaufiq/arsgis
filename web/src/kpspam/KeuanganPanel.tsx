import { Fragment, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Button } from '@/components/ui/button'
import { DISCLAIMER_LAPORAN } from '../disclaimerLaporan'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import {
  batalTagihan,
  fetchBacaan,
  fetchKas,
  fetchLaporan,
  fetchPelangganKeuangan,
  fetchPembayaran,
  fetchPembayaranDetail,
  fetchRingkasan,
  fetchTagihan,
  fetchTagihanDetail,
  fetchTarif,
  imporBacaan,
  pratinjauImporBacaan,
  pratinjauTagihan,
  simpanBacaanMassal,
  tambahKas,
  tambahPembayaran,
  tambahTarif,
  terbitTagihan,
  urlEksporBacaan,
  urlEksporLaporan,
  urlEksporTunggakan,
  voidKas,
  voidPembayaran,
  type HasilBarisCsv,
  type PembayaranDetail,
  type PratinjauTagihan,
  type TarifBaru,
} from './keuanganApi'
import {
  formatAngkaRp,
  formatPersenX10,
  formatRp,
  GOLONGAN_SEMUA,
  KATEGORI_KAS_MANUAL,
  LABEL_GOLONGAN,
  LABEL_KATEGORI_KAS,
  LABEL_METODE,
  LABEL_STATUS_BACAAN,
  LABEL_STATUS_TAGIHAN,
  labelPeriode,
  labelPeriodePendek,
  parseBulatInput,
  parseRupiahInput,
  periodeBerjalan,
} from './keuanganLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

type Bagian = 'ringkasan' | 'tarif' | 'bacaan' | 'tagihan' | 'pembayaran' | 'kas' | 'laporan'
const DAFTAR_BAGIAN: { id: Bagian; label: string }[] = [
  { id: 'ringkasan', label: 'Ringkasan' },
  { id: 'tarif', label: 'Tarif' },
  { id: 'bacaan', label: 'Baca Meter' },
  { id: 'tagihan', label: 'Tagihan' },
  { id: 'pembayaran', label: 'Pembayaran' },
  { id: 'kas', label: 'Buku Kas' },
  { id: 'laporan', label: 'Laporan' },
]

/**
 * Tab Keuangan KPSPAM satu unit: KPI dan grafik kas, tarif berversi, baca
 * meter, tagihan, pembayaran + kwitansi cetak, buku kas, tunggakan, dan
 * laporan bulanan. `bolehKelola` false untuk editor dan bendahara
 * (baca-saja); backend menolak perubahan mereka juga.
 */
export function KeuanganPanel({
  unitId,
  namaUnit,
  bolehKelola,
}: {
  unitId: number
  namaUnit: string
  bolehKelola: boolean
}) {
  const [bagian, setBagian] = useState<Bagian>('ringkasan')
  const [periode, setPeriode] = useState(periodeBerjalan())
  const queryClient = useQueryClient()
  const segarkan = () =>
    queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'keuangan' })

  return (
    <section aria-label="Keuangan KPSPAM" className="grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">Keuangan {namaUnit}</h2>
          <p className="text-sm text-muted-foreground">
            {bolehKelola
              ? 'Tarif, baca meter, tagihan, pembayaran, dan kas unit ini.'
              : 'Baca-saja untuk peran Anda; perubahan dilakukan pengelola KPSPAM unit atau admin.'}
          </p>
        </div>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Periode</span>
          <input
            className={KELAS_INPUT}
            type="month"
            value={periode}
            onChange={(e) => e.target.value && setPeriode(e.target.value)}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Bagian keuangan">
        {DAFTAR_BAGIAN.map((b) => (
          <button
            key={b.id}
            type="button"
            role="tab"
            aria-selected={bagian === b.id}
            className={`min-h-11 rounded-full border px-4 text-sm ${
              bagian === b.id
                ? 'border-[#b8431f] bg-[#b8431f] text-white'
                : 'border-border bg-card hover:border-[#b8431f]'
            }`}
            onClick={() => setBagian(b.id)}
          >
            {b.label}
          </button>
        ))}
      </div>

      {bagian === 'ringkasan' && <BagianRingkasan unitId={unitId} periode={periode} />}
      {bagian === 'tarif' && (
        <BagianTarif unitId={unitId} periode={periode} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'bacaan' && (
        <BagianBacaan unitId={unitId} periode={periode} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'tagihan' && (
        <BagianTagihan unitId={unitId} periode={periode} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'pembayaran' && (
        <BagianPembayaran unitId={unitId} periode={periode} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'kas' && (
        <BagianKas unitId={unitId} periode={periode} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'laporan' && <BagianLaporan unitId={unitId} periode={periode} />}
    </section>
  )
}

function PesanGalat({ galat }: { galat: unknown }) {
  if (!galat) return null
  return <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">{(galat as Error).message}</p>
}

function PesanSukses({ pesan }: { pesan: string | null }) {
  if (!pesan) return null
  return <p className="rounded-lg border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900">{pesan}</p>
}

function KartuKpi({ judul, nilai, keterangan }: { judul: string; nilai: string; keterangan: string }) {
  return (
    <Card className="min-w-0 gap-1 py-4">
      <CardContent className="grid gap-1 px-4">
        <p className="text-sm text-muted-foreground">{judul}</p>
        <p className="text-xl font-semibold tabular-nums tracking-tight md:text-2xl">{nilai}</p>
        <p className="text-sm text-muted-foreground">{keterangan}</p>
      </CardContent>
    </Card>
  )
}

function BagianRingkasan({ unitId, periode }: { unitId: number; periode: string }) {
  const ringkasan = useQuery({
    queryKey: ['keuangan', unitId, 'ringkasan', periode],
    queryFn: () => fetchRingkasan(unitId, periode),
  })
  if (ringkasan.isPending) return <StatusState tipe="memuat" judul="Memuat ringkasan keuangan" />
  if (ringkasan.isError)
    return <StatusState tipe="gagal" judul="Ringkasan keuangan gagal dimuat" deskripsi={(ringkasan.error as Error).message} />
  const d = ringkasan.data
  const grafik = d.grafik_kas_6_bulan.map((g) => ({
    periode: labelPeriodePendek(g.periode),
    masuk: g.masuk_rp,
    keluar: g.keluar_rp,
  }))
  return (
    <div className="grid gap-4">
      <section aria-label="KPI keuangan" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <KartuKpi
          judul={`Tagihan diterbitkan ${labelPeriode(periode)}`}
          nilai={formatRp(d.laporan.diterbitkan_rp)}
          keterangan={`${d.laporan.pelanggan_tertagih} pelanggan tertagih · ${d.laporan.total_pemakaian_m3} m³`}
        />
        <KartuKpi
          judul="Terbayar untuk periode ini"
          nilai={formatRp(d.laporan.terbayar_rp)}
          keterangan={`Kolektibilitas ${formatPersenX10(d.laporan.kolektibilitas_persen_x10)} dari tagihan periode ini`}
        />
        <KartuKpi
          judul="Tunggakan periode sebelumnya"
          nilai={formatRp(d.tunggakan_total_rp)}
          keterangan={`Total belum lunas termasuk periode ini ${formatRp(d.total_belum_lunas_rp)}`}
        />
        <KartuKpi judul="Saldo kas" nilai={formatRp(d.saldo_kas_rp)} keterangan="Dari semua baris kas aktif unit ini" />
        <KartuKpi
          judul="Pembayaran diterima bulan ini"
          nilai={formatRp(d.laporan.pembayaran_diterima_rp)}
          keterangan={`Kas masuk ${formatRp(d.laporan.kas_masuk_rp)} · keluar ${formatRp(d.laporan.kas_keluar_rp)}`}
        />
        <KartuKpi
          judul="Tunggakan akhir periode"
          nilai={formatRp(d.laporan.tunggakan_akhir_rp)}
          keterangan="Sisa tagihan sampai periode ini"
        />
      </section>

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Kas masuk dan keluar 6 bulan</CardTitle>
          <CardDescription>Sampai {labelPeriode(periode)}, baris kas yang tidak di-void</CardDescription>
        </CardHeader>
        <CardContent className="px-4 md:px-6">
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={grafik}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="periode" />
                <YAxis tickFormatter={(v: number) => formatAngkaRp(v)} width={90} />
                <Tooltip formatter={(v) => formatRp(Number(v))} />
                <Legend />
                <Bar dataKey="masuk" name="Masuk" fill="#b8431f" />
                <Bar dataKey="keluar" name="Keluar" fill="#78716c" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Tunggakan terbesar</CardTitle>
            <CardDescription>
              Sisa tagihan periode sebelum {labelPeriode(periode)}.{' '}
              <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={urlEksporTunggakan(unitId, periode)}>
                Ekspor CSV tunggakan
              </a>
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 md:px-6">
            {d.tunggakan.length === 0 ? (
              <p className="text-sm text-muted-foreground">Tidak ada tunggakan periode sebelumnya.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {d.tunggakan.slice(0, 10).map((t) => (
                  <li key={t.pelanggan_id} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <span>
                      <strong>{t.nama}</strong>
                      <span className="text-muted-foreground">
                        {' '}· {t.dusun ?? 'dusun belum tercatat'} · sejak {labelPeriode(t.periode_tertertua)} · {t.bulan_menunggak} bulan
                      </span>
                    </span>
                    <strong className="tabular-nums">{formatRp(t.jumlah_rp)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Tunggakan per dusun</CardTitle>
            <CardDescription>Periode sebelum {labelPeriode(periode)}</CardDescription>
          </CardHeader>
          <CardContent className="px-4 md:px-6">
            {d.tunggakan_per_dusun.length === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada tunggakan.</p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {d.tunggakan_per_dusun.map((t) => (
                  <li key={t.dusun} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                    <span>{t.dusun} <span className="text-muted-foreground">· {t.pelanggan} pelanggan</span></span>
                    <strong className="tabular-nums">{formatRp(t.jumlah_rp)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function BagianTarif({
  unitId,
  periode,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  periode: string
  bolehKelola: boolean
  segarkan: () => void
}) {
  const tarif = useQuery({
    queryKey: ['keuangan', unitId, 'tarif', periode],
    queryFn: () => fetchTarif(unitId, periode),
  })
  const [pesan, setPesan] = useState<string | null>(null)
  const [form, setForm] = useState({
    golongan_tarif: 'rumah_tangga',
    berlaku_mulai: periode,
    abonemen_rp: '',
    batas_blok1_m3: '10',
    tarif_blok1_rp_per_m3: '',
    tarif_blok2_rp_per_m3: '',
    pemakaian_minimum_m3: '0',
    denda_jenis: 'none',
    denda_nilai: '0',
    tanggal_jatuh_tempo: '20',
  })
  const simpan = useMutation({
    mutationFn: (isian: TarifBaru) => tambahTarif(unitId, isian),
    onSuccess: () => {
      setPesan('Versi tarif baru tersimpan. Tagihan yang sudah terbit tidak berubah.')
      segarkan()
    },
  })
  if (tarif.isPending) return <StatusState tipe="memuat" judul="Memuat tarif" />
  if (tarif.isError) return <StatusState tipe="gagal" judul="Tarif gagal dimuat" deskripsi={(tarif.error as Error).message} />
  const berlakuPerGolongan = new Map(tarif.data.berlaku.map((t) => [t.golongan_tarif, t]))

  function kirimForm() {
    const angka = (s: string) => parseRupiahInput(s)
    const isian: TarifBaru = {
      golongan_tarif: form.golongan_tarif,
      berlaku_mulai: form.berlaku_mulai,
      abonemen_rp: angka(form.abonemen_rp) ?? -1,
      batas_blok1_m3: parseBulatInput(form.batas_blok1_m3) ?? -1,
      tarif_blok1_rp_per_m3: angka(form.tarif_blok1_rp_per_m3) ?? -1,
      tarif_blok2_rp_per_m3: angka(form.tarif_blok2_rp_per_m3) ?? -1,
      pemakaian_minimum_m3: parseBulatInput(form.pemakaian_minimum_m3) ?? -1,
      denda_jenis: form.denda_jenis,
      denda_nilai: angka(form.denda_nilai) ?? -1,
      tanggal_jatuh_tempo: parseBulatInput(form.tanggal_jatuh_tempo) ?? -1,
    }
    setPesan(null)
    simpan.mutate(isian)
  }

  const kolom = (label: string, kunci: keyof typeof form, inputMode: 'numeric' | 'text' = 'numeric') => (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input
        className={KELAS_INPUT}
        inputMode={inputMode}
        value={form[kunci]}
        onChange={(e) => setForm({ ...form, [kunci]: e.target.value })}
      />
    </label>
  )

  return (
    <div className="grid gap-4">
      <PesanSukses pesan={pesan} />
      <PesanGalat galat={simpan.error} />
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Tarif berlaku {labelPeriode(periode)}</CardTitle>
          <CardDescription>
            Tagihan = abonemen + blok 1 (m³ pertama sampai batas) + blok 2 (kelebihannya), paling sedikit
            pemakaian minimum. Pelanggan tanpa meter dikenai abonemen + minimum × blok 1. Jatuh tempo tanggal
            tersebut pada bulan sesudah periode.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-4 md:px-6">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Golongan</th>
                <th className="py-2 pr-3 font-medium">Berlaku mulai</th>
                <th className="py-2 pr-3 font-medium">Abonemen</th>
                <th className="py-2 pr-3 font-medium">Blok 1</th>
                <th className="py-2 pr-3 font-medium">Blok 2</th>
                <th className="py-2 pr-3 font-medium">Minimum</th>
                <th className="py-2 font-medium">Denda · jatuh tempo</th>
              </tr>
            </thead>
            <tbody>
              {GOLONGAN_SEMUA.map((g) => {
                const t = berlakuPerGolongan.get(g)
                return (
                  <tr key={g} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3 font-medium">{LABEL_GOLONGAN[g]}</td>
                    {t ? (
                      <>
                        <td className="py-2 pr-3">{labelPeriode(t.berlaku_mulai)}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatRp(t.abonemen_rp)}</td>
                        <td className="py-2 pr-3 tabular-nums">{t.batas_blok1_m3} m³ × {formatRp(t.tarif_blok1_rp_per_m3)}</td>
                        <td className="py-2 pr-3 tabular-nums">{formatRp(t.tarif_blok2_rp_per_m3)}/m³</td>
                        <td className="py-2 pr-3 tabular-nums">{t.pemakaian_minimum_m3} m³</td>
                        <td className="py-2 tabular-nums">
                          {t.denda_jenis === 'none'
                            ? 'Tanpa denda'
                            : t.denda_jenis === 'tetap'
                              ? formatRp(t.denda_nilai)
                              : `${t.denda_nilai}%`}{' '}
                          · tgl {t.tanggal_jatuh_tempo}
                        </td>
                      </>
                    ) : (
                      <td className="py-2 text-muted-foreground" colSpan={6}>Belum diatur</td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {bolehKelola && (
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Versi tarif baru</CardTitle>
            <CardDescription>
              Mengubah tarif berarti menambah versi baru yang berlaku mulai periode tertentu. Versi lama dan
              tagihan lama tidak diubah.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 md:grid-cols-3 md:px-6">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Golongan</span>
              <select
                className={KELAS_INPUT}
                value={form.golongan_tarif}
                onChange={(e) => setForm({ ...form, golongan_tarif: e.target.value })}
              >
                {GOLONGAN_SEMUA.map((g) => (
                  <option key={g} value={g}>{LABEL_GOLONGAN[g]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Berlaku mulai periode</span>
              <input
                className={KELAS_INPUT}
                type="month"
                value={form.berlaku_mulai}
                onChange={(e) => setForm({ ...form, berlaku_mulai: e.target.value })}
              />
            </label>
            {kolom('Abonemen (Rp)', 'abonemen_rp')}
            {kolom('Batas blok 1 (m³)', 'batas_blok1_m3')}
            {kolom('Tarif blok 1 (Rp/m³)', 'tarif_blok1_rp_per_m3')}
            {kolom('Tarif blok 2 (Rp/m³)', 'tarif_blok2_rp_per_m3')}
            {kolom('Pemakaian minimum (m³)', 'pemakaian_minimum_m3')}
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jenis denda</span>
              <select
                className={KELAS_INPUT}
                value={form.denda_jenis}
                onChange={(e) => setForm({ ...form, denda_jenis: e.target.value })}
              >
                <option value="none">Tanpa denda</option>
                <option value="tetap">Tetap (Rp)</option>
                <option value="persen">Persen dari pokok (%)</option>
              </select>
            </label>
            {kolom('Nilai denda', 'denda_nilai')}
            {kolom('Tanggal jatuh tempo (1–28)', 'tanggal_jatuh_tempo')}
            <div className="flex items-end">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirimForm}>
                {simpan.isPending ? 'Menyimpan…' : 'Simpan versi tarif'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Riwayat versi tarif</CardTitle>
          <CardDescription>{tarif.data.riwayat.length} versi tercatat</CardDescription>
        </CardHeader>
        <CardContent className="px-4 md:px-6">
          {tarif.data.riwayat.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada tarif. Atur versi pertama di atas.</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {tarif.data.riwayat.map((t) => (
                <li key={t.id} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0">
                  <span>
                    <strong>{LABEL_GOLONGAN[t.golongan_tarif] ?? t.golongan_tarif}</strong> mulai {labelPeriode(t.berlaku_mulai)}
                    <span className="text-muted-foreground"> · oleh {t.dibuat_oleh} · {t.dibuat_pada}</span>
                  </span>
                  <span className="tabular-nums">
                    {formatRp(t.abonemen_rp)} + {t.batas_blok1_m3} m³ × {formatRp(t.tarif_blok1_rp_per_m3)} ·{' '}
                    {formatRp(t.tarif_blok2_rp_per_m3)}/m³
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BagianBacaan({
  unitId,
  periode,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  periode: string
  bolehKelola: boolean
  segarkan: () => void
}) {
  const bacaan = useQuery({
    queryKey: ['keuangan', unitId, 'bacaan', periode],
    queryFn: () => fetchBacaan(unitId, periode),
  })
  const [isian, setIsian] = useState<Record<number, { awal: string; akhir: string; koreksi: string }>>({})
  const [pesan, setPesan] = useState<string | null>(null)
  const [hasilCsv, setHasilCsv] = useState<HasilBarisCsv[] | null>(null)
  const [csvTeks, setCsvTeks] = useState('')
  const simpan = useMutation({
    mutationFn: () => {
      const baris = (bacaan.data ?? [])
        .filter((b) => b.nomor_meter !== null && isian[b.pelanggan_id]?.akhir.trim())
        .map((b) => ({
          pelanggan_id: b.pelanggan_id,
          stand_awal: b.ada_bacaan_sebelumnya
            ? b.stand_awal
            : (parseBulatInput(isian[b.pelanggan_id]?.awal ?? String(b.stand_awal)) ?? b.stand_awal),
          stand_akhir: parseBulatInput(isian[b.pelanggan_id].akhir) ?? -1,
          koreksi_alasan: isian[b.pelanggan_id]?.koreksi.trim() || undefined,
        }))
      return simpanBacaanMassal(unitId, periode, baris)
    },
    onSuccess: (hasil) => {
      const gagal = hasil.data.filter((h) => !h.valid)
      setPesan(
        `${hasil.meta.tersimpan} bacaan tersimpan.` +
          (gagal.length ? ` Gagal: ${gagal.map((g) => g.alasan.join('; ')).join(' | ')}` : ''),
      )
      setIsian({})
      segarkan()
    },
  })
  const pratinjauCsv = useMutation({
    mutationFn: () => pratinjauImporBacaan(unitId, periode, csvTeks),
    onSuccess: (hasil) => setHasilCsv(hasil.data),
  })
  const imporCsv = useMutation({
    mutationFn: () => imporBacaan(unitId, periode, csvTeks),
    onSuccess: (hasil) => {
      setHasilCsv(hasil.data)
      setPesan(`${hasil.meta.tersimpan} bacaan dari CSV tersimpan.`)
      segarkan()
    },
  })
  if (bacaan.isPending) return <StatusState tipe="memuat" judul="Memuat bacaan meter" />
  if (bacaan.isError) return <StatusState tipe="gagal" judul="Bacaan gagal dimuat" deskripsi={(bacaan.error as Error).message} />
  const belum = bacaan.data.filter((b) => b.status === 'belum_dibaca').length

  return (
    <div className="grid gap-4">
      <PesanSukses pesan={pesan} />
      <PesanGalat galat={simpan.error ?? pratinjauCsv.error ?? imporCsv.error} />
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Bacaan meter {labelPeriode(periode)}</CardTitle>
          <CardDescription>
            {belum} pelanggan belum dibaca. Stand awal mengikuti stand akhir periode sebelumnya; bacaan pertama
            stand awalnya diisi manual. Stand akhir di bawah stand awal ditolak. Anomali: pemakaian 0, di atas
            50 m³, atau lonjakan lebih dari 3 kali sebelumnya.{' '}
            <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={urlEksporBacaan(unitId, periode)}>
              Ekspor CSV bacaan
            </a>
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-4 md:px-6">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-3 font-medium">Pelanggan</th>
                <th className="py-2 pr-3 font-medium">Stand awal</th>
                <th className="py-2 pr-3 font-medium">Stand akhir (m³ bulat)</th>
                <th className="py-2 pr-3 font-medium">Pemakaian</th>
                <th className="py-2 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {bacaan.data.map((b) => {
                const nilai = isian[b.pelanggan_id] ?? { awal: '', akhir: '', koreksi: '' }
                const akhirBaru = parseBulatInput(nilai.akhir)
                const pemakaianTampil =
                  akhirBaru !== null ? akhirBaru - b.stand_awal : b.pemakaian_m3
                return (
                  <tr key={b.pelanggan_id} className="border-b border-border align-top last:border-0">
                    <td className="py-2 pr-3">
                      <strong>{b.nama}</strong>
                      <div className="text-muted-foreground">
                        {b.nomor_meter ?? 'tanpa meter'} · {b.dusun ?? 'dusun belum tercatat'} · {LABEL_GOLONGAN[b.golongan_tarif] ?? b.golongan_tarif}
                      </div>
                      {b.anomali_alasan && <div className="text-amber-700">Anomali: {b.anomali_alasan}</div>}
                      {b.koreksi_alasan && (
                        <div className="text-muted-foreground">Koreksi oleh {b.dikoreksi_oleh}: {b.koreksi_alasan}</div>
                      )}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {b.nomor_meter === null ? (
                        '—'
                      ) : bolehKelola && !b.ada_bacaan_sebelumnya && b.bacaan_id === null ? (
                        <input
                          className={`${KELAS_INPUT} max-w-28`}
                          inputMode="numeric"
                          placeholder="awal manual"
                          value={nilai.awal}
                          onChange={(e) =>
                            setIsian({ ...isian, [b.pelanggan_id]: { ...nilai, awal: e.target.value } })
                          }
                        />
                      ) : (
                        b.stand_awal
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {b.nomor_meter === null ? (
                        <span className="text-muted-foreground">Iuran tetap (abonemen + minimum)</span>
                      ) : bolehKelola && !b.tagihan_sudah_terbit ? (
                        <div className="grid gap-1">
                          <input
                            className={`${KELAS_INPUT} max-w-32`}
                            inputMode="numeric"
                            placeholder={b.stand_akhir !== null ? String(b.stand_akhir) : 'belum dibaca'}
                            value={nilai.akhir}
                            onChange={(e) =>
                              setIsian({ ...isian, [b.pelanggan_id]: { ...nilai, akhir: e.target.value } })
                            }
                          />
                          {b.stand_akhir !== null && (
                            <input
                              className={`${KELAS_INPUT} max-w-56`}
                              placeholder="Alasan koreksi (bila diubah)"
                              value={nilai.koreksi}
                              onChange={(e) =>
                                setIsian({ ...isian, [b.pelanggan_id]: { ...nilai, koreksi: e.target.value } })
                              }
                            />
                          )}
                        </div>
                      ) : (
                        <span className="tabular-nums">{b.stand_akhir ?? 'belum dibaca'}</span>
                      )}
                    </td>
                    <td className="py-2 pr-3 tabular-nums">
                      {pemakaianTampil !== null && pemakaianTampil !== undefined ? `${pemakaianTampil} m³` : '—'}
                      {b.pemakaian_sebelumnya_m3 !== null && (
                        <div className="text-muted-foreground">sebelumnya {b.pemakaian_sebelumnya_m3} m³</div>
                      )}
                    </td>
                    <td className="py-2">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs ${
                          b.status === 'anomali'
                            ? 'bg-amber-100 text-amber-900'
                            : b.status === 'belum_dibaca'
                              ? 'bg-red-100 text-red-900'
                              : 'bg-muted'
                        }`}
                      >
                        {LABEL_STATUS_BACAAN[b.status] ?? b.status}
                      </span>
                      {b.tagihan_sudah_terbit && <div className="text-muted-foreground">tagihan terbit</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {bolehKelola && (
            <Button className={`${KELAS_TOMBOL_UTAMA} mt-3`} disabled={simpan.isPending} onClick={() => simpan.mutate()}>
              {simpan.isPending ? 'Menyimpan…' : 'Simpan bacaan terisi'}
            </Button>
          )}
        </CardContent>
      </Card>

      {bolehKelola && (
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Impor CSV bacaan</CardTitle>
            <CardDescription>
              Kolom nomor_meter (atau nama) dan stand_akhir; titik-koma dan BOM seperti ekspor. Pratinjau dulu,
              hanya baris valid yang disimpan.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 md:px-6">
            <input
              type="file"
              accept=".csv,text/csv"
              className="min-h-11 text-sm"
              onChange={async (e) => {
                const berkas = e.target.files?.[0]
                if (berkas) setCsvTeks(await berkas.text())
              }}
            />
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" disabled={!csvTeks || pratinjauCsv.isPending} onClick={() => pratinjauCsv.mutate()}>
                Pratinjau impor
              </Button>
              <Button className={KELAS_TOMBOL_UTAMA} disabled={!csvTeks || imporCsv.isPending} onClick={() => imporCsv.mutate()}>
                Impor baris valid
              </Button>
            </div>
            {hasilCsv && (
              <ul className="grid gap-1 text-sm">
                {hasilCsv.map((h) => (
                  <li key={h.nomor_baris} className={h.valid ? 'text-green-800' : 'text-red-800'}>
                    Baris {h.nomor_baris}: {h.nomor_meter ?? h.nama ?? '-'} stand akhir {h.stand_akhir ?? '-'} —{' '}
                    {h.valid ? 'valid' : h.alasan.join('; ')}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function BagianTagihan({
  unitId,
  periode,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  periode: string
  bolehKelola: boolean
  segarkan: () => void
}) {
  const tagihan = useQuery({
    queryKey: ['keuangan', unitId, 'tagihan', periode],
    queryFn: () => fetchTagihan(unitId, periode),
  })
  const [pratinjau, setPratinjau] = useState<PratinjauTagihan[] | null>(null)
  const [detailId, setDetailId] = useState<number | null>(null)
  const [alasanBatal, setAlasanBatal] = useState('')
  const [pesan, setPesan] = useState<string | null>(null)
  const detail = useQuery({
    queryKey: ['keuangan', unitId, 'tagihan-detail', detailId],
    queryFn: () => fetchTagihanDetail(detailId!),
    enabled: detailId !== null,
  })
  const buatPratinjau = useMutation({
    mutationFn: () => pratinjauTagihan(unitId, periode),
    onSuccess: (hasil) => setPratinjau(hasil.data),
  })
  const terbit = useMutation({
    mutationFn: () => terbitTagihan(unitId, periode),
    onSuccess: (hasil) => {
      setPesan(
        `${hasil.diterbitkan.length} tagihan diterbitkan (${formatRp(hasil.total_diterbitkan_rp)}), ` +
          `${hasil.dilewati.length} dilewati.`,
      )
      setPratinjau(null)
      segarkan()
    },
  })
  const batal = useMutation({
    mutationFn: (id: number) => batalTagihan(id, alasanBatal),
    onSuccess: () => {
      setPesan('Tagihan dibatalkan. Alokasi kembali menjadi saldo kredit; generate pengganti dimungkinkan.')
      setAlasanBatal('')
      segarkan()
    },
  })
  if (tagihan.isPending) return <StatusState tipe="memuat" judul="Memuat tagihan" />
  if (tagihan.isError) return <StatusState tipe="gagal" judul="Tagihan gagal dimuat" deskripsi={(tagihan.error as Error).message} />

  return (
    <div className="grid gap-4">
      <PesanSukses pesan={pesan} />
      <PesanGalat galat={buatPratinjau.error ?? terbit.error ?? batal.error} />
      {bolehKelola && (
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Generate tagihan {labelPeriode(periode)}</CardTitle>
            <CardDescription>
              Pratinjau dulu: pelanggan tanpa tarif atau tanpa bacaan dilewati dengan alasan. Generate ulang
              periode yang sama tidak membuat tagihan dobel. Denda dikenai sekali sebagai komponen tercatat
              sesudah jatuh tempo bila belum lunas.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 md:px-6">
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" disabled={buatPratinjau.isPending} onClick={() => buatPratinjau.mutate()}>
                Pratinjau generate
              </Button>
              <Button className={KELAS_TOMBOL_UTAMA} disabled={terbit.isPending} onClick={() => terbit.mutate()}>
                {terbit.isPending ? 'Menerbitkan…' : 'Terbitkan tagihan siap'}
              </Button>
            </div>
            {pratinjau && (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="py-2 pr-3 font-medium">Pelanggan</th>
                      <th className="py-2 pr-3 font-medium">Pemakaian</th>
                      <th className="py-2 pr-3 font-medium">Rincian</th>
                      <th className="py-2 pr-3 font-medium">Total</th>
                      <th className="py-2 font-medium">Keadaan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pratinjau.map((p) => (
                      <tr key={p.pelanggan_id} className="border-b border-border last:border-0">
                        <td className="py-2 pr-3"><strong>{p.nama}</strong><div className="text-muted-foreground">{p.dusun ?? ''}</div></td>
                        <td className="py-2 pr-3 tabular-nums">
                          {p.pemakaian_m3 !== null ? `${p.pemakaian_m3} m³ (ditagih ${p.pemakaian_ditagih_m3} m³)` : '—'}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">
                          {p.total_rp !== null
                            ? `${formatRp(p.abonemen_rp)} + ${p.blok1_m3}×blok1 ${formatRp(p.blok1_rp)} + ${p.blok2_m3}×blok2 ${formatRp(p.blok2_rp)}`
                            : '—'}
                          {p.saldo_kredit_rp > 0 && <div className="text-muted-foreground">saldo kredit {formatRp(p.saldo_kredit_rp)}</div>}
                        </td>
                        <td className="py-2 pr-3 tabular-nums">{formatRp(p.total_rp)}</td>
                        <td className="py-2">{p.status === 'siap' ? 'Siap' : `Dilewati: ${p.alasan}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Tagihan {labelPeriode(periode)}</CardTitle>
          <CardDescription>{tagihan.data.length} tagihan tercatat termasuk yang batal</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-4 md:px-6">
          {tagihan.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada tagihan periode ini.</p>
          ) : (
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Pelanggan</th>
                  <th className="py-2 pr-3 font-medium">Pemakaian</th>
                  <th className="py-2 pr-3 font-medium">Total</th>
                  <th className="py-2 pr-3 font-medium">Terbayar · sisa</th>
                  <th className="py-2 pr-3 font-medium">Jatuh tempo</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {tagihan.data.map((t) => (
                  <Fragment key={t.id}>
                    <tr key={t.id} className="border-b border-border last:border-0">
                      <td className="py-2 pr-3">
                        <button type="button" className="min-h-11 text-left font-medium" onClick={() => setDetailId(detailId === t.id ? null : t.id)}>
                          {t.nama}
                        </button>
                        <div className="text-muted-foreground">{t.dusun ?? ''} · {LABEL_GOLONGAN[t.golongan_tarif] ?? t.golongan_tarif}</div>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{t.pemakaian_m3} m³ (ditagih {t.pemakaian_ditagih_m3} m³)</td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatRp(t.total_rp)}
                        {t.denda_rp > 0 && <div className="text-amber-700">termasuk denda {formatRp(t.denda_rp)}</div>}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{formatRp(t.terbayar_rp)} · sisa {formatRp(t.sisa_rp)}</td>
                      <td className="py-2 pr-3">{t.tanggal_jatuh_tempo}</td>
                      <td className="py-2">
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{LABEL_STATUS_TAGIHAN[t.status] ?? t.status}</span>
                        {t.status === 'batal' && <div className="text-muted-foreground">{t.batal_alasan} — {t.dibatalkan_oleh}</div>}
                      </td>
                    </tr>
                    {detailId === t.id && (
                      <tr key={`${t.id}-detail`} className="border-b border-border bg-muted/40">
                        <td colSpan={6} className="px-3 py-3">
                          {detail.isPending ? (
                            'Memuat rincian…'
                          ) : detail.data ? (
                            <div className="grid gap-2">
                              <p className="tabular-nums">
                                Abonemen {formatRp(detail.data.abonemen_rp)} · Blok 1 {detail.data.blok1_m3} m³ ×{' '}
                                {formatRp(detail.data.tarif_blok1_rp_per_m3)} = {formatRp(detail.data.blok1_rp)} · Blok 2{' '}
                                {detail.data.blok2_m3} m³ × {formatRp(detail.data.tarif_blok2_rp_per_m3)} ={' '}
                                {formatRp(detail.data.blok2_rp)}
                                {detail.data.denda_dikenai_pada
                                  ? ` · Denda ${formatRp(detail.data.denda_rp)} dikenai ${detail.data.denda_dikenai_pada}`
                                  : ''}
                              </p>
                              {detail.data.alokasi.length > 0 && (
                                <ul className="grid gap-1">
                                  {detail.data.alokasi.map((a) => (
                                    <li key={a.id}>
                                      {a.nomor_kwitansi} · {a.tanggal_pembayaran} · {formatRp(a.jumlah_rp)} · {a.status}
                                    </li>
                                  ))}
                                </ul>
                              )}
                              {bolehKelola && t.status !== 'batal' && (
                                <div className="flex flex-wrap gap-2">
                                  <input
                                    className={`${KELAS_INPUT} max-w-sm`}
                                    placeholder="Alasan pembatalan tagihan"
                                    value={alasanBatal}
                                    onChange={(e) => setAlasanBatal(e.target.value)}
                                  />
                                  <Button variant="outline" className="min-h-11" disabled={batal.isPending || alasanBatal.trim().length < 3} onClick={() => batal.mutate(t.id)}>
                                    Batalkan tagihan
                                  </Button>
                                </div>
                              )}
                            </div>
                          ) : (
                            'Rincian gagal dimuat.'
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BagianPembayaran({
  unitId,
  periode,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  periode: string
  bolehKelola: boolean
  segarkan: () => void
}) {
  const pelanggan = useQuery({
    queryKey: ['keuangan', unitId, 'pelanggan'],
    queryFn: () => fetchPelangganKeuangan(unitId),
  })
  const pembayaran = useQuery({
    queryKey: ['keuangan', unitId, 'pembayaran', periode],
    queryFn: () => fetchPembayaran(unitId, periode),
  })
  const [form, setForm] = useState({
    pelanggan_id: '',
    tanggal: new Date().toISOString().slice(0, 10),
    jumlah_rp: '',
    metode: 'tunai',
    penerima: '',
  })
  const [kwitansi, setKwitansi] = useState<PembayaranDetail | null>(null)
  const [alasanVoid, setAlasanVoid] = useState('')
  const [pesan, setPesan] = useState<string | null>(null)
  const catat = useMutation({
    mutationFn: () =>
      tambahPembayaran(unitId, {
        pelanggan_id: Number(form.pelanggan_id),
        tanggal: form.tanggal,
        jumlah_rp: parseRupiahInput(form.jumlah_rp) ?? -1,
        metode: form.metode,
        penerima: form.penerima.trim() || undefined,
      }),
    onSuccess: (hasil) => {
      setKwitansi(hasil)
      setPesan(`Pembayaran tercatat, kwitansi ${hasil.nomor_kwitansi}.`)
      segarkan()
    },
  })
  const bukaKwitansi = useMutation({
    mutationFn: (id: number) => fetchPembayaranDetail(id),
    onSuccess: setKwitansi,
  })
  const voidBayar = useMutation({
    mutationFn: (id: number) => voidPembayaran(id, alasanVoid),
    onSuccess: (hasil) => {
      setKwitansi(hasil)
      setPesan('Pembayaran di-void; alokasi, status tagihan, dan kas kembali. Nomor kwitansi tidak dipakai ulang.')
      setAlasanVoid('')
      segarkan()
    },
  })
  const pelangganTerpilih = useMemo(
    () => pelanggan.data?.find((p) => p.id === Number(form.pelanggan_id)),
    [pelanggan.data, form.pelanggan_id],
  )

  return (
    <div className="grid gap-4">
      <PesanSukses pesan={pesan} />
      <PesanGalat galat={catat.error ?? voidBayar.error ?? bukaKwitansi.error} />
      {bolehKelola && (
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Catat pembayaran</CardTitle>
            <CardDescription>
              Dialokasikan ke tagihan belum lunas tertua; sebagian boleh. Kelebihan menjadi saldo kredit untuk
              tagihan berikutnya. Baris kas iuran dibuat otomatis.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 md:grid-cols-3 md:px-6">
            <label className="grid gap-1 text-sm md:col-span-2">
              <span className="font-medium">Pelanggan</span>
              <select
                className={KELAS_INPUT}
                value={form.pelanggan_id}
                onChange={(e) => setForm({ ...form, pelanggan_id: e.target.value })}
              >
                <option value="">Pilih pelanggan…</option>
                {(pelanggan.data ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nama} — sisa {formatRp(p.sisa_tagihan_rp)}
                    {p.saldo_kredit_rp > 0 ? ` · kredit ${formatRp(p.saldo_kredit_rp)}` : ''}
                    {p.status !== 'aktif' ? ' · putus' : ''}
                  </option>
                ))}
              </select>
              {pelangganTerpilih && (
                <span className="text-muted-foreground">
                  Sisa tagihan {formatRp(pelangganTerpilih.sisa_tagihan_rp)} · saldo kredit{' '}
                  {formatRp(pelangganTerpilih.saldo_kredit_rp)}
                </span>
              )}
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Tanggal</span>
              <input className={KELAS_INPUT} type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jumlah (Rp)</span>
              <input className={KELAS_INPUT} inputMode="numeric" value={form.jumlah_rp} onChange={(e) => setForm({ ...form, jumlah_rp: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Metode</span>
              <select className={KELAS_INPUT} value={form.metode} onChange={(e) => setForm({ ...form, metode: e.target.value })}>
                {Object.entries(LABEL_METODE).map(([nilai, label]) => (
                  <option key={nilai} value={nilai}>{label}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Penerima (opsional)</span>
              <input className={KELAS_INPUT} value={form.penerima} onChange={(e) => setForm({ ...form, penerima: e.target.value })} placeholder="Nama penerima di loket" />
            </label>
            <div className="flex items-end">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={catat.isPending || !form.pelanggan_id} onClick={() => catat.mutate()}>
                {catat.isPending ? 'Mencatat…' : 'Catat pembayaran'}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {kwitansi && (
        <Card className="min-w-0 gap-3 py-4">
          <CardContent className="grid gap-3 px-4 md:px-6">
            <div id="kwitansi-cetak" className="grid gap-2 rounded-lg border border-border bg-white p-4 text-black">
              <style>{`@media print { body * { visibility: hidden; } #kwitansi-cetak, #kwitansi-cetak * { visibility: visible; } #kwitansi-cetak { position: absolute; inset: 0; border: none; } }`}</style>
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <p className="text-lg font-semibold">Kwitansi Pembayaran Iuran</p>
                  <p>KPSPAM {kwitansi.network_nama}</p>
                </div>
                <div className="text-right">
                  <p className="font-semibold">{kwitansi.nomor_kwitansi}</p>
                  <p>{kwitansi.tanggal}</p>
                  {kwitansi.divoid_pada && <p className="font-bold text-red-700">BATAL (VOID)</p>}
                </div>
              </div>
              <p>
                Diterima dari <strong>{kwitansi.nama}</strong>
                {kwitansi.dusun ? ` (${kwitansi.dusun})` : ''}
                {kwitansi.nomor_meter ? ` · meter ${kwitansi.nomor_meter}` : ''}
              </p>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-neutral-300">
                    <th className="py-1 font-medium">Alokasi tagihan periode</th>
                    <th className="py-1 text-right font-medium">Jumlah</th>
                  </tr>
                </thead>
                <tbody>
                  {kwitansi.alokasi.filter((a) => a.status === 'aktif').map((a) => (
                    <tr key={a.id} className="border-b border-neutral-200">
                      <td className="py-1">{labelPeriode(a.periode_tagihan)}</td>
                      <td className="py-1 text-right tabular-nums">{formatRp(a.jumlah_rp)}</td>
                    </tr>
                  ))}
                  {kwitansi.sisa_kredit_rp > 0 && (
                    <tr className="border-b border-neutral-200">
                      <td className="py-1">Saldo kredit untuk tagihan berikutnya</td>
                      <td className="py-1 text-right tabular-nums">{formatRp(kwitansi.sisa_kredit_rp)}</td>
                    </tr>
                  )}
                  <tr>
                    <td className="py-1 font-semibold">Total diterima ({LABEL_METODE[kwitansi.metode] ?? kwitansi.metode})</td>
                    <td className="py-1 text-right font-semibold tabular-nums">{formatRp(kwitansi.jumlah_rp)}</td>
                  </tr>
                </tbody>
              </table>
              <p className="text-sm">
                Penerima: {kwitansi.penerima ?? kwitansi.dicatat_oleh} · dicatat oleh {kwitansi.dicatat_oleh} ·{' '}
                {kwitansi.dicatat_pada}
                {kwitansi.divoid_pada
                  ? ` · di-void oleh ${kwitansi.divoid_oleh}: ${kwitansi.void_alasan}`
                  : ''}
              </p>
              <p className="border-t border-neutral-300 pt-2 text-xs text-neutral-600">
                {DISCLAIMER_LAPORAN}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" onClick={() => window.print()}>
                Cetak kwitansi
              </Button>
              {bolehKelola && !kwitansi.divoid_pada && (
                <>
                  <input
                    className={`${KELAS_INPUT} max-w-sm`}
                    placeholder="Alasan void pembayaran"
                    value={alasanVoid}
                    onChange={(e) => setAlasanVoid(e.target.value)}
                  />
                  <Button
                    variant="outline"
                    className="min-h-11"
                    disabled={voidBayar.isPending || alasanVoid.trim().length < 3}
                    onClick={() => voidBayar.mutate(kwitansi.id)}
                  >
                    Void pembayaran
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Pembayaran {labelPeriode(periode)}</CardTitle>
          <CardDescription>Berdasarkan tanggal pembayaran</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto px-4 md:px-6">
          {pembayaran.isPending ? (
            'Memuat pembayaran…'
          ) : pembayaran.data && pembayaran.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada pembayaran bulan ini.</p>
          ) : (
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-2 pr-3 font-medium">Kwitansi</th>
                  <th className="py-2 pr-3 font-medium">Pelanggan</th>
                  <th className="py-2 pr-3 font-medium">Tanggal · metode</th>
                  <th className="py-2 pr-3 font-medium">Jumlah</th>
                  <th className="py-2 font-medium">Keadaan</th>
                </tr>
              </thead>
              <tbody>
                {(pembayaran.data ?? []).map((p) => (
                  <tr key={p.id} className="border-b border-border last:border-0">
                    <td className="py-2 pr-3">
                      <button type="button" className="min-h-11 font-medium text-[#b8431f]" onClick={() => bukaKwitansi.mutate(p.id)}>
                        {p.nomor_kwitansi}
                      </button>
                    </td>
                    <td className="py-2 pr-3">{p.nama}<div className="text-muted-foreground">{p.dusun ?? ''}</div></td>
                    <td className="py-2 pr-3">{p.tanggal} · {LABEL_METODE[p.metode] ?? p.metode}</td>
                    <td className="py-2 pr-3 tabular-nums">{formatRp(p.jumlah_rp)}</td>
                    <td className="py-2">
                      {p.divoid_pada ? (
                        <span className="text-red-700">Void: {p.void_alasan}</span>
                      ) : p.sisa_kredit_rp > 0 ? (
                        `Kredit ${formatRp(p.sisa_kredit_rp)}`
                      ) : (
                        'Teralokasi'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BagianKas({
  unitId,
  periode,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  periode: string
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [kategori, setKategori] = useState('')
  const kas = useQuery({
    queryKey: ['keuangan', unitId, 'kas', periode, kategori],
    queryFn: () => fetchKas(unitId, periode, kategori || undefined),
  })
  const [form, setForm] = useState({
    tanggal: new Date().toISOString().slice(0, 10),
    jenis: 'keluar',
    kategori: 'listrik_pompa',
    jumlah_rp: '',
    keterangan: '',
  })
  const [alasanVoid, setAlasanVoid] = useState<Record<number, string>>({})
  const [pesan, setPesan] = useState<string | null>(null)
  const tambah = useMutation({
    mutationFn: () =>
      tambahKas(unitId, { ...form, jumlah_rp: parseRupiahInput(form.jumlah_rp) ?? -1 }),
    onSuccess: () => {
      setPesan('Baris kas tercatat.')
      setForm({ ...form, jumlah_rp: '', keterangan: '' })
      segarkan()
    },
  })
  const voidBaris = useMutation({
    mutationFn: (id: number) => voidKas(id, alasanVoid[id] ?? ''),
    onSuccess: () => {
      setPesan('Baris kas di-void. Koreksi lanjutan lewat transaksi pembalik tercatat.')
      segarkan()
    },
  })

  return (
    <div className="grid gap-4">
      <PesanSukses pesan={pesan} />
      <PesanGalat galat={tambah.error ?? voidBaris.error} />
      {bolehKelola && (
        <Card className="min-w-0 gap-3 py-4">
          <CardHeader className="px-4 md:px-6">
            <CardTitle className="text-base">Pemasukan lain / pengeluaran</CardTitle>
            <CardDescription>
              Iuran pelanggan masuk otomatis dari pembayaran dan tidak dicatat manual di sini. Koreksi lewat void
              beralasan atau transaksi pembalik, bukan edit/hapus.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 md:grid-cols-3 md:px-6">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Tanggal</span>
              <input className={KELAS_INPUT} type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jenis</span>
              <select className={KELAS_INPUT} value={form.jenis} onChange={(e) => setForm({ ...form, jenis: e.target.value })}>
                <option value="masuk">Pemasukan</option>
                <option value="keluar">Pengeluaran</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Kategori</span>
              <select className={KELAS_INPUT} value={form.kategori} onChange={(e) => setForm({ ...form, kategori: e.target.value })}>
                {KATEGORI_KAS_MANUAL.map((k) => (
                  <option key={k} value={k}>{LABEL_KATEGORI_KAS[k]}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jumlah (Rp)</span>
              <input className={KELAS_INPUT} inputMode="numeric" value={form.jumlah_rp} onChange={(e) => setForm({ ...form, jumlah_rp: e.target.value })} />
            </label>
            <label className="grid gap-1 text-sm md:col-span-2">
              <span className="font-medium">Keterangan</span>
              <input className={KELAS_INPUT} value={form.keterangan} onChange={(e) => setForm({ ...form, keterangan: e.target.value })} />
            </label>
            <div className="flex items-end">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={tambah.isPending} onClick={() => tambah.mutate()}>
                Catat kas
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">
            Buku kas {labelPeriode(periode)} · saldo {formatRp(kas.data?.meta.saldo_rp)}
          </CardTitle>
          <CardDescription>Saldo berjalan dari semua baris kas aktif unit ini</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:px-6">
          <label className="grid max-w-sm gap-1 text-sm">
            <span className="font-medium">Saring kategori</span>
            <select className={KELAS_INPUT} value={kategori} onChange={(e) => setKategori(e.target.value)}>
              <option value="">Semua kategori</option>
              {Object.entries(LABEL_KATEGORI_KAS).map(([nilai, label]) => (
                <option key={nilai} value={nilai}>{label}</option>
              ))}
            </select>
          </label>
          {kas.isPending ? (
            'Memuat buku kas…'
          ) : kas.data && kas.data.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada baris kas pada saringan ini.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Tanggal</th>
                    <th className="py-2 pr-3 font-medium">Kategori · keterangan</th>
                    <th className="py-2 pr-3 font-medium">Masuk</th>
                    <th className="py-2 pr-3 font-medium">Keluar</th>
                    <th className="py-2 font-medium">Keadaan</th>
                  </tr>
                </thead>
                <tbody>
                  {(kas.data?.data ?? []).map((k) => (
                    <tr key={k.id} className="border-b border-border align-top last:border-0">
                      <td className="py-2 pr-3">{k.tanggal}</td>
                      <td className="py-2 pr-3">
                        <strong>{LABEL_KATEGORI_KAS[k.kategori] ?? k.kategori}</strong> · {k.keterangan}
                        <div className="text-muted-foreground">oleh {k.dibuat_oleh}</div>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{k.jenis === 'masuk' ? formatRp(k.jumlah_rp) : '—'}</td>
                      <td className="py-2 pr-3 tabular-nums">{k.jenis === 'keluar' ? formatRp(k.jumlah_rp) : '—'}</td>
                      <td className="py-2">
                        {k.divoid_pada ? (
                          <span className="text-red-700">Void: {k.void_alasan} — {k.divoid_oleh}</span>
                        ) : k.pembayaran_id !== null ? (
                          <span className="text-muted-foreground">Otomatis dari {k.nomor_kwitansi}</span>
                        ) : bolehKelola ? (
                          <span className="flex flex-wrap gap-2">
                            <input
                              className={`${KELAS_INPUT} max-w-44`}
                              placeholder="Alasan void"
                              value={alasanVoid[k.id] ?? ''}
                              onChange={(e) => setAlasanVoid({ ...alasanVoid, [k.id]: e.target.value })}
                            />
                            <Button
                              variant="outline"
                              className="min-h-11"
                              disabled={voidBaris.isPending || (alasanVoid[k.id] ?? '').trim().length < 3}
                              onClick={() => voidBaris.mutate(k.id)}
                            >
                              Void
                            </Button>
                          </span>
                        ) : (
                          'Aktif'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BagianLaporan({ unitId, periode }: { unitId: number; periode: string }) {
  const laporan = useQuery({
    queryKey: ['keuangan', unitId, 'laporan', periode],
    queryFn: () => fetchLaporan(unitId, periode),
  })
  if (laporan.isPending) return <StatusState tipe="memuat" judul="Memuat laporan bulanan" />
  if (laporan.isError) return <StatusState tipe="gagal" judul="Laporan gagal dimuat" deskripsi={(laporan.error as Error).message} />
  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Laporan bulanan 12 bulan</CardTitle>
        <CardDescription>
          Terbayar adalah alokasi ke tagihan periode itu; kolektibilitas = terbayar ÷ diterbitkan periode yang
          sama.{' '}
          <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={urlEksporLaporan(unitId, periode)}>
            Ekspor CSV laporan
          </a>{' '}
          ·{' '}
          <a className="font-medium text-[#b8431f] underline-offset-2 hover:underline" href={urlEksporTunggakan(unitId, periode)}>
            Ekspor CSV tunggakan
          </a>
        </CardDescription>
      </CardHeader>
      <CardContent className="overflow-x-auto px-4 md:px-6">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead>
            <tr className="border-b border-border text-muted-foreground">
              <th className="py-2 pr-3 font-medium">Periode</th>
              <th className="py-2 pr-3 font-medium">Diterbitkan</th>
              <th className="py-2 pr-3 font-medium">Terbayar</th>
              <th className="py-2 pr-3 font-medium">Kolektibilitas</th>
              <th className="py-2 pr-3 font-medium">Tunggakan akhir</th>
              <th className="py-2 pr-3 font-medium">Kas masuk · keluar</th>
              <th className="py-2 pr-3 font-medium">Saldo kas akhir</th>
              <th className="py-2 font-medium">Pemakaian · tertagih</th>
            </tr>
          </thead>
          <tbody>
            {[...laporan.data].reverse().map((l) => (
              <tr key={l.periode} className="border-b border-border last:border-0">
                <td className="py-2 pr-3 font-medium">{labelPeriode(l.periode)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRp(l.diterbitkan_rp)}</td>
                <td className="py-2 pr-3 tabular-nums">
                  {formatRp(l.terbayar_rp)}
                  <div className="text-muted-foreground">diterima {formatRp(l.pembayaran_diterima_rp)}</div>
                </td>
                <td className="py-2 pr-3 tabular-nums">{formatPersenX10(l.kolektibilitas_persen_x10)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRp(l.tunggakan_akhir_rp)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRp(l.kas_masuk_rp)} · {formatRp(l.kas_keluar_rp)}</td>
                <td className="py-2 pr-3 tabular-nums">{formatRp(l.saldo_kas_akhir_rp)}</td>
                <td className="py-2 tabular-nums">{l.total_pemakaian_m3} m³ · {l.pelanggan_tertagih} pelanggan</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  )
}
