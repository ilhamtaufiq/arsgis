import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import { formatAngka, formatRupiah } from '../format'
import { angkaAtauNull } from './profilLogika'
import {
  fetchSimamad,
  hapusKualitasAir,
  hapusSumberAir,
  simpanKinerja,
  simpanSistem,
  tambahKualitasAir,
  tambahSumberAir,
  ubahKualitasAir,
  ubahSumberAir,
  type KinerjaTriwulan,
  type KualitasAir,
  type SimamadUnit,
  type SumberAir,
} from './simamadApi'
import {
  desimalAtauNull,
  formatPersenSatuDesimal,
  gabungKinerjaTurunan,
  galatKinerja,
  kodeKemendagriValid,
  LABEL_BENTUK_PENGELOLA,
  LABEL_HASIL_KUALITAS,
  LABEL_JENIS_SUMBER,
  LABEL_KEBERFUNGSIAN,
  LABEL_STATUS_IZIN,
  LABEL_STATUS_KEAKTIFAN,
  ringkasRiwayat,
  statusKeberfungsian,
} from './simamadLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

type Bagian = 'sistem' | 'kinerja' | 'kualitas' | 'sumber' | 'riwayat'
const DAFTAR_BAGIAN: { id: Bagian; label: string }[] = [
  { id: 'sistem', label: 'Identitas Sistem' },
  { id: 'kinerja', label: 'Kinerja Triwulan' },
  { id: 'kualitas', label: 'Kualitas Air' },
  { id: 'sumber', label: 'Sumber Air' },
  { id: 'riwayat', label: 'Riwayat Perubahan' },
]

/**
 * Tab SIMAMAD satu unit: identitas SIMSPAM/Kemendagri dan bentuk pengelola,
 * kinerja per triwulan dengan status keberfungsian ambang KAK, agregat
 * iuran dan biaya O/M manual berdampingan turunan keuangan transaksional,
 * pemeriksaan kualitas air, debit sumber air, dan riwayat perubahan.
 * `bolehKelola` false untuk bendahara (baca-saja); backend menolak
 * perubahan bendahara juga. Viewer dan kepala desa tidak melihat tab ini.
 */
export function SimamadPanel({
  unitId,
  namaUnit,
  bolehKelola,
}: {
  unitId: number
  namaUnit: string
  bolehKelola: boolean
}) {
  const [bagian, setBagian] = useState<Bagian>('sistem')
  const queryClient = useQueryClient()
  const simamad = useQuery({
    queryKey: ['simamad', unitId],
    queryFn: () => fetchSimamad(unitId),
  })
  const segarkan = () => {
    void queryClient.invalidateQueries({ queryKey: ['simamad', unitId] })
  }

  if (simamad.isPending) return <StatusState tipe="memuat" judul="Memuat data SIMAMAD" />
  if (simamad.isError) {
    return (
      <StatusState
        tipe="gagal"
        judul="Data SIMAMAD gagal dimuat"
        deskripsi={(simamad.error as Error).message}
        aksi={
          <Button variant="outline" className="min-h-11" onClick={() => simamad.refetch()} disabled={simamad.isFetching}>
            {simamad.isFetching ? 'Memuat…' : 'Coba lagi'}
          </Button>
        }
      />
    )
  }

  const data = simamad.data
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Bagian SIMAMAD">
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
      {!bolehKelola && (
        <p className="text-sm text-muted-foreground">
          Akun ini membaca data SIMAMAD {namaUnit} tanpa mengubahnya.
        </p>
      )}
      {bagian === 'sistem' && (
        <BagianSistem key={unitId} unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'kinerja' && (
        <BagianKinerja key={unitId} unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'kualitas' && (
        <BagianKualitas key={unitId} unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'sumber' && (
        <BagianSumber key={unitId} unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
      )}
      {bagian === 'riwayat' && <BagianRiwayat data={data} />}
    </div>
  )
}

function PesanHasil({ sukses, galat }: { sukses: boolean; galat: unknown }) {
  if (galat) return <p className="text-sm text-red-700">{(galat as Error).message}</p>
  if (sukses) return <p className="text-sm text-emerald-700">Tersimpan.</p>
  return null
}

function IsianAngka({
  label,
  nilai,
  ubah,
  bolehKelola,
  placeholder,
}: {
  label: string
  nilai: string
  ubah: (v: string) => void
  bolehKelola: boolean
  placeholder?: string
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input
        className={KELAS_INPUT}
        inputMode="numeric"
        value={nilai}
        disabled={!bolehKelola}
        placeholder={placeholder}
        onChange={(e) => ubah(e.target.value)}
      />
    </label>
  )
}

const teksAngka = (n: number | null | undefined) => (n === null || n === undefined ? '' : String(n))
const teksDesimal = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : String(n).replace('.', ',')

// ---------------------------------------------------------------------------
// Identitas sistem
// ---------------------------------------------------------------------------

function BagianSistem({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: SimamadUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const s = data.sistem
  const [kodeSimspam, setKodeSimspam] = useState(s?.kode_simspam ?? '')
  const [kodeKemendagri, setKodeKemendagri] = useState(s?.kode_kemendagri_desa ?? '')
  const [bentukPengelola, setBentukPengelola] = useState(s?.bentuk_pengelola ?? '')
  const [dasarPembentukan, setDasarPembentukan] = useState(s?.dasar_pembentukan ?? '')
  const [tahunPembentukan, setTahunPembentukan] = useState(teksAngka(s?.tahun_pembentukan))
  const [statusKeaktifan, setStatusKeaktifan] = useState(s?.status_keaktifan ?? '')
  const [catatan, setCatatan] = useState(s?.catatan ?? '')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)

  const simpan = useMutation({
    mutationFn: () =>
      simpanSistem(unitId, {
        kode_simspam: kodeSimspam.trim() || null,
        kode_kemendagri_desa: kodeKemendagri.trim() || null,
        bentuk_pengelola: bentukPengelola || null,
        dasar_pembentukan: dasarPembentukan.trim() || null,
        tahun_pembentukan: angkaAtauNull(tahunPembentukan),
        status_keaktifan: statusKeaktifan || null,
        catatan: catatan.trim() || null,
      }),
    onSuccess: segarkan,
  })

  function kirim() {
    if (kodeKemendagri.trim() !== '' && !kodeKemendagriValid(kodeKemendagri)) {
      return setGalatLokal(
        'Kode wilayah Kemendagri harus berformat provinsi.kabupaten.kecamatan.desa, contoh 32.03.01.2001.',
      )
    }
    setGalatLokal(null)
    simpan.mutate()
  }

  const u = data.unit
  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Identitas Sistem</CardTitle>
        <CardDescription>
          Kode SIMSPAM, pemetaan kode wilayah Kemendagri, bentuk pengelola, dasar pembentukan, dan
          status keaktifan sistem ini.
          {u.desa_nama ? ` Desa layanan tercatat: ${u.desa_nama}${u.kecamatan ? `, Kecamatan ${u.kecamatan}` : ''}.` : ''}
          {u.kode_bps ? ` Kode BPS existing: ${u.kode_bps}.` : ''}
          {u.is_simspam !== null ? ` Penanda SIMSPAM hasil sinkron: ${u.is_simspam ? 'ya' : 'tidak'}.` : ''}
          {s
            ? ` Terakhir diperbarui oleh ${s.diperbarui_oleh} pada ${s.diperbarui_pada}.`
            : ' Identitas sistem belum pernah disimpan.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4 md:px-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Kode / ID SIMSPAM</span>
            <input
              className={KELAS_INPUT}
              value={kodeSimspam}
              disabled={!bolehKelola}
              placeholder="Kode sistem di SIMSPAM"
              onChange={(e) => setKodeSimspam(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Kode wilayah Kemendagri desa</span>
            <input
              className={KELAS_INPUT}
              value={kodeKemendagri}
              disabled={!bolehKelola}
              placeholder="32.03.01.2001"
              onChange={(e) => setKodeKemendagri(e.target.value)}
            />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Bentuk pengelola</span>
            <select
              className={KELAS_INPUT}
              value={bentukPengelola}
              disabled={!bolehKelola}
              onChange={(e) => setBentukPengelola(e.target.value)}
            >
              <option value="">Belum diisi</option>
              {Object.entries(LABEL_BENTUK_PENGELOLA).map(([nilai, label]) => (
                <option key={nilai} value={nilai}>{label}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Status keaktifan</span>
            <select
              className={KELAS_INPUT}
              value={statusKeaktifan}
              disabled={!bolehKelola}
              onChange={(e) => setStatusKeaktifan(e.target.value)}
            >
              <option value="">Belum diisi</option>
              {Object.entries(LABEL_STATUS_KEAKTIFAN).map(([nilai, label]) => (
                <option key={nilai} value={nilai}>{label}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Dasar pembentukan</span>
            <input
              className={KELAS_INPUT}
              value={dasarPembentukan}
              disabled={!bolehKelola}
              placeholder="Mis. Perdes atau SK pembentukan pengelola"
              onChange={(e) => setDasarPembentukan(e.target.value)}
            />
          </label>
          <IsianAngka
            label="Tahun pembentukan"
            nilai={tahunPembentukan}
            ubah={setTahunPembentukan}
            bolehKelola={bolehKelola}
            placeholder="Mis. 2019"
          />
        </div>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Catatan</span>
          <textarea
            className={`${KELAS_INPUT} min-h-20 py-2`}
            value={catatan}
            disabled={!bolehKelola}
            onChange={(e) => setCatatan(e.target.value)}
          />
        </label>
        {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
        <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />
        {bolehKelola && (
          <div>
            <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
              {simpan.isPending ? 'Menyimpan…' : 'Simpan identitas sistem'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Kinerja triwulan
// ---------------------------------------------------------------------------

type FormulirKinerja = Record<string, string>

function formulirDariKinerja(k: KinerjaTriwulan | null): FormulirKinerja {
  return {
    srTerpasang: teksAngka(k?.sr_terpasang),
    srMengalir: teksAngka(k?.sr_mengalir),
    huTerpasang: teksAngka(k?.hu_terpasang),
    huMengalir: teksAngka(k?.hu_mengalir),
    kuTerpasang: teksAngka(k?.ku_terpasang),
    kuMengalir: teksAngka(k?.ku_mengalir),
    kkSr: teksAngka(k?.kk_sr),
    jiwaSr: teksAngka(k?.jiwa_sr),
    kkNonSr: teksAngka(k?.kk_non_sr),
    jiwaNonSr: teksAngka(k?.jiwa_non_sr),
    kontinuitas: teksDesimal(k?.kontinuitas_jam_per_hari),
    iuran: teksAngka(k?.iuran_terkumpul_rp),
    biayaOm: teksAngka(k?.biaya_om_rp),
    jumlahPembayar: teksAngka(k?.jumlah_pembayar),
    catatan: k?.catatan ?? '',
  }
}

function BagianKinerja({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: SimamadUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const sekarang = new Date()
  const [tahun, setTahun] = useState(String(sekarang.getFullYear()))
  const [triwulan, setTriwulan] = useState(String(Math.floor(sekarang.getMonth() / 3) + 1))
  const [formulir, setFormulir] = useState<FormulirKinerja>(() => formulirDariKinerja(null))
  const [galatLokal, setGalatLokal] = useState<string | null>(null)

  const ubah = (kunci: string) => (v: string) => setFormulir({ ...formulir, [kunci]: v })

  function muatPeriode(t: number, tw: number) {
    const baris = data.kinerja.find((k) => k.tahun === t && k.triwulan === tw) ?? null
    setTahun(String(t))
    setTriwulan(String(tw))
    setFormulir(formulirDariKinerja(baris))
    setGalatLokal(null)
  }

  const simpan = useMutation({
    mutationFn: () =>
      simpanKinerja(unitId, {
        tahun: angkaAtauNull(tahun) ?? 0,
        triwulan: angkaAtauNull(triwulan) ?? 0,
        sr_terpasang: angkaAtauNull(formulir.srTerpasang),
        sr_mengalir: angkaAtauNull(formulir.srMengalir),
        hu_terpasang: angkaAtauNull(formulir.huTerpasang),
        hu_mengalir: angkaAtauNull(formulir.huMengalir),
        ku_terpasang: angkaAtauNull(formulir.kuTerpasang),
        ku_mengalir: angkaAtauNull(formulir.kuMengalir),
        kk_sr: angkaAtauNull(formulir.kkSr),
        jiwa_sr: angkaAtauNull(formulir.jiwaSr),
        kk_non_sr: angkaAtauNull(formulir.kkNonSr),
        jiwa_non_sr: angkaAtauNull(formulir.jiwaNonSr),
        kontinuitas_jam_per_hari: desimalAtauNull(formulir.kontinuitas),
        iuran_terkumpul_rp: angkaAtauNull(formulir.iuran),
        biaya_om_rp: angkaAtauNull(formulir.biayaOm),
        jumlah_pembayar: angkaAtauNull(formulir.jumlahPembayar),
        catatan: formulir.catatan.trim() || null,
      }),
    onSuccess: segarkan,
  })

  function kirim() {
    const galat = galatKinerja({
      tahun,
      triwulan,
      srTerpasang: formulir.srTerpasang,
      srMengalir: formulir.srMengalir,
      huTerpasang: formulir.huTerpasang,
      huMengalir: formulir.huMengalir,
      kuTerpasang: formulir.kuTerpasang,
      kuMengalir: formulir.kuMengalir,
      kontinuitas: formulir.kontinuitas,
      jumlahPembayar: formulir.jumlahPembayar,
    })
    if (galat) return setGalatLokal(galat)
    setGalatLokal(null)
    simpan.mutate()
  }

  const pratinjau = statusKeberfungsian(
    angkaAtauNull(formulir.srMengalir),
    angkaAtauNull(formulir.srTerpasang),
  )
  const gabungan = gabungKinerjaTurunan(data.kinerja, data.turunan_keuangan)

  return (
    <div className="grid gap-4">
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Kinerja per Triwulan</CardTitle>
          <CardDescription>
            SR dan HU/KU terpasang dan mengalir, KK dan jiwa terlayani SR dan non-SR, kontinuitas,
            serta agregat iuran dan biaya operasi dan pemeliharaan (O/M) manual untuk data historis.
            Status keberfungsian terhitung ambang KAK: di bawah 40% tidak berfungsi, 40–80%
            berfungsi sebagian, di atas 80% berfungsi baik, dari SR mengalir terhadap SR terpasang
            (HU/KU bila sistem tidak punya SR).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-4 md:px-6">
          {gabungan.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada kinerja triwulan dan belum ada transaksi keuangan untuk unit ini.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Periode</th>
                    <th className="py-2 pr-3 font-medium">Keberfungsian</th>
                    <th className="py-2 pr-3 font-medium">SR mengalir / terpasang</th>
                    <th className="py-2 pr-3 font-medium">Jiwa SR / non-SR</th>
                    <th className="py-2 pr-3 font-medium">Iuran manual / turunan</th>
                    <th className="py-2 pr-3 font-medium">Biaya O/M manual / turunan</th>
                    <th className="py-2 font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {gabungan.map((b) => (
                    <tr key={`${b.tahun}-${b.triwulan}`} className="border-b border-border last:border-0">
                      <td className="py-2 pr-3 font-medium">Triwulan {b.triwulan} {b.tahun}</td>
                      <td className="py-2 pr-3">
                        {b.kinerja
                          ? `${LABEL_KEBERFUNGSIAN[b.kinerja.status_keberfungsian] ?? b.kinerja.status_keberfungsian} (${formatPersenSatuDesimal(b.kinerja.persen_keberfungsian)}${b.kinerja.dasar_keberfungsian === 'hu_ku' ? ', dasar HU/KU' : ''})`
                          : 'Kinerja belum diisi'}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {b.kinerja
                          ? `${b.kinerja.sr_mengalir ?? '–'} / ${b.kinerja.sr_terpasang ?? '–'}`
                          : '–'}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {b.kinerja ? `${b.kinerja.jiwa_sr ?? '–'} / ${b.kinerja.jiwa_non_sr ?? '–'}` : '–'}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatRupiah(b.kinerja?.iuran_terkumpul_rp)} /{' '}
                        {b.turunan ? formatRupiah(b.turunan.iuran_rp) : 'belum ada transaksi'}
                      </td>
                      <td className="py-2 pr-3 tabular-nums">
                        {formatRupiah(b.kinerja?.biaya_om_rp)} /{' '}
                        {b.turunan ? formatRupiah(b.turunan.biaya_om_rp) : 'belum ada transaksi'}
                      </td>
                      <td className="py-2">
                        <Button
                          variant="outline"
                          className="min-h-11"
                          onClick={() => muatPeriode(b.tahun, b.triwulan)}
                        >
                          {bolehKelola ? 'Ubah' : 'Lihat'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-sm text-muted-foreground">
            Kolom turunan dihitung dari keuangan transaksional existing (kas iuran, kas keluar, dan
            pembayaran) dan tidak ditulis ulang ke kinerja manual. Isi kolom manual hanya untuk
            periode historis sebelum keuangan transaksional dipakai, supaya tidak dobel catat.
          </p>
        </CardContent>
      </Card>

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">
            {bolehKelola ? 'Isi / ubah kinerja triwulan' : 'Rincian kinerja triwulan'}
          </CardTitle>
          <CardDescription>
            Pilih tahun dan triwulan, lalu muat periode itu. Pratinjau keberfungsian dari SR: {' '}
            {LABEL_KEBERFUNGSIAN[pratinjau]}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:px-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <IsianAngka label="Tahun" nilai={tahun} ubah={setTahun} bolehKelola />
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Triwulan</span>
              <select className={KELAS_INPUT} value={triwulan} onChange={(e) => setTriwulan(e.target.value)}>
                <option value="1">Triwulan 1</option>
                <option value="2">Triwulan 2</option>
                <option value="3">Triwulan 3</option>
                <option value="4">Triwulan 4</option>
              </select>
            </label>
            <div className="flex items-end">
              <Button
                variant="outline"
                className="min-h-11"
                onClick={() => muatPeriode(angkaAtauNull(tahun) ?? sekarang.getFullYear(), angkaAtauNull(triwulan) ?? 1)}
              >
                Muat periode ini
              </Button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <IsianAngka label="SR terpasang" nilai={formulir.srTerpasang} ubah={ubah('srTerpasang')} bolehKelola={bolehKelola} />
            <IsianAngka label="SR mengalir" nilai={formulir.srMengalir} ubah={ubah('srMengalir')} bolehKelola={bolehKelola} />
            <IsianAngka label="Kontinuitas (jam/hari)" nilai={formulir.kontinuitas} ubah={ubah('kontinuitas')} bolehKelola={bolehKelola} placeholder="Mis. 12,5" />
            <IsianAngka label="HU terpasang" nilai={formulir.huTerpasang} ubah={ubah('huTerpasang')} bolehKelola={bolehKelola} />
            <IsianAngka label="HU mengalir" nilai={formulir.huMengalir} ubah={ubah('huMengalir')} bolehKelola={bolehKelola} />
            <IsianAngka label="KU terpasang" nilai={formulir.kuTerpasang} ubah={ubah('kuTerpasang')} bolehKelola={bolehKelola} />
            <IsianAngka label="KU mengalir" nilai={formulir.kuMengalir} ubah={ubah('kuMengalir')} bolehKelola={bolehKelola} />
            <IsianAngka label="KK terlayani SR" nilai={formulir.kkSr} ubah={ubah('kkSr')} bolehKelola={bolehKelola} />
            <IsianAngka label="Jiwa terlayani SR" nilai={formulir.jiwaSr} ubah={ubah('jiwaSr')} bolehKelola={bolehKelola} />
            <IsianAngka label="KK terlayani non-SR" nilai={formulir.kkNonSr} ubah={ubah('kkNonSr')} bolehKelola={bolehKelola} />
            <IsianAngka label="Jiwa terlayani non-SR" nilai={formulir.jiwaNonSr} ubah={ubah('jiwaNonSr')} bolehKelola={bolehKelola} />
            <IsianAngka label="Jumlah pembayar" nilai={formulir.jumlahPembayar} ubah={ubah('jumlahPembayar')} bolehKelola={bolehKelola} />
            <IsianAngka label="Iuran terkumpul manual (Rp)" nilai={formulir.iuran} ubah={ubah('iuran')} bolehKelola={bolehKelola} placeholder="Data historis" />
            <IsianAngka label="Biaya O/M manual (Rp)" nilai={formulir.biayaOm} ubah={ubah('biayaOm')} bolehKelola={bolehKelola} placeholder="Data historis" />
          </div>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Catatan</span>
            <textarea
              className={`${KELAS_INPUT} min-h-20 py-2`}
              value={formulir.catatan}
              disabled={!bolehKelola}
              onChange={(e) => ubah('catatan')(e.target.value)}
            />
          </label>
          {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
          <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />
          {bolehKelola && (
            <div>
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                {simpan.isPending ? 'Menyimpan…' : 'Simpan kinerja triwulan'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Kualitas air
// ---------------------------------------------------------------------------

function BagianKualitas({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: SimamadUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [editId, setEditId] = useState<number | null>(null)
  const [tanggal, setTanggal] = useState('')
  const [hasil, setHasil] = useState('belum_diuji')
  const [parameter, setParameter] = useState('')
  const [catatan, setCatatan] = useState('')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})

  const isian = () => ({
    tanggal_pemeriksaan: tanggal,
    hasil,
    parameter_tidak_memenuhi: hasil === 'tidak_memenuhi' ? parameter.trim() || null : null,
    catatan: catatan.trim() || null,
  })
  const simpan = useMutation({
    mutationFn: () => (editId === null ? tambahKualitasAir(unitId, isian()) : ubahKualitasAir(editId, isian())),
    onSuccess: () => {
      setEditId(null)
      setTanggal('')
      setParameter('')
      setCatatan('')
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusKualitasAir(id, alasanHapus[id] ?? ''),
    onSuccess: segarkan,
  })

  function kirim() {
    if (!tanggal) return setGalatLokal('Tanggal pemeriksaan wajib diisi.')
    if (hasil === 'tidak_memenuhi' && parameter.trim() === '')
      return setGalatLokal('Parameter yang tidak memenuhi wajib diisi bila hasil tidak memenuhi.')
    setGalatLokal(null)
    simpan.mutate()
  }

  function muat(k: KualitasAir) {
    setEditId(k.id)
    setTanggal(k.tanggal_pemeriksaan)
    setHasil(k.hasil)
    setParameter(k.parameter_tidak_memenuhi ?? '')
    setCatatan(k.catatan ?? '')
  }

  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Pemeriksaan Kualitas Air</CardTitle>
        <CardDescription>
          Tanggal pemeriksaan, hasil memenuhi atau tidak memenuhi syarat, dan parameter yang tidak
          memenuhi. Penghapusan lunak beralasan tercatat.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 px-4 md:px-6">
        {data.kualitas_air.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada pemeriksaan kualitas air tercatat.</p>
        ) : (
          <ul className="grid gap-3 text-sm">
            {data.kualitas_air.map((k) => (
              <li key={k.id} className="grid gap-1 border-b border-border pb-3 last:border-0 last:pb-0">
                <span className="font-medium">
                  {k.tanggal_pemeriksaan} · {LABEL_HASIL_KUALITAS[k.hasil] ?? k.hasil}
                </span>
                <span className="text-muted-foreground">
                  {k.parameter_tidak_memenuhi ? `Parameter tidak memenuhi: ${k.parameter_tidak_memenuhi}. ` : ''}
                  {k.catatan ? `${k.catatan}. ` : ''}
                  Diperbarui oleh {k.diperbarui_oleh} pada {k.diperbarui_pada}.
                </span>
                {bolehKelola && (
                  <span className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" className="min-h-11" onClick={() => muat(k)}>Ubah</Button>
                    <input
                      className={`${KELAS_INPUT} max-w-xs`}
                      placeholder="Alasan hapus"
                      value={alasanHapus[k.id] ?? ''}
                      onChange={(e) => setAlasanHapus({ ...alasanHapus, [k.id]: e.target.value })}
                    />
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={hapus.isPending || (alasanHapus[k.id] ?? '').trim() === ''}
                      onClick={() => hapus.mutate(k.id)}
                    >
                      Hapus
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {bolehKelola && (
          <div className="grid gap-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">
              {editId === null ? 'Tambah pemeriksaan' : 'Ubah pemeriksaan'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Tanggal pemeriksaan</span>
                <input type="date" className={KELAS_INPUT} value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Hasil</span>
                <select className={KELAS_INPUT} value={hasil} onChange={(e) => setHasil(e.target.value)}>
                  {Object.entries(LABEL_HASIL_KUALITAS).map(([nilai, label]) => (
                    <option key={nilai} value={nilai}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
            {hasil === 'tidak_memenuhi' && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Parameter yang tidak memenuhi</span>
                <input
                  className={KELAS_INPUT}
                  value={parameter}
                  placeholder="Mis. E. coli, kekeruhan"
                  onChange={(e) => setParameter(e.target.value)}
                />
              </label>
            )}
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Catatan</span>
              <input className={KELAS_INPUT} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            </label>
            {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
            <PesanHasil sukses={simpan.isSuccess} galat={simpan.error ?? hapus.error} />
            <div className="flex flex-wrap gap-3">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                {simpan.isPending ? 'Menyimpan…' : editId === null ? 'Tambah pemeriksaan' : 'Simpan perubahan'}
              </Button>
              {editId !== null && (
                <Button variant="outline" className="min-h-11" onClick={() => setEditId(null)}>
                  Batal ubah
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Sumber air
// ---------------------------------------------------------------------------

function BagianSumber({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: SimamadUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [editId, setEditId] = useState<number | null>(null)
  const [nama, setNama] = useState('')
  const [jenis, setJenis] = useState('')
  const [debitHujan, setDebitHujan] = useState('')
  const [debitKemarau, setDebitKemarau] = useState('')
  const [metode, setMetode] = useState('')
  const [tanggal, setTanggal] = useState('')
  const [statusIzin, setStatusIzin] = useState('')
  const [adaKonflik, setAdaKonflik] = useState(false)
  const [keteranganKonflik, setKeteranganKonflik] = useState('')
  const [catatan, setCatatan] = useState('')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})

  const isian = () => ({
    nama_sumber: nama.trim(),
    jenis_sumber: jenis || null,
    debit_hujan_lps: desimalAtauNull(debitHujan),
    debit_kemarau_lps: desimalAtauNull(debitKemarau),
    metode_pengukuran: metode.trim() || null,
    tanggal_pengukuran: tanggal || null,
    status_izin: statusIzin || null,
    ada_konflik: adaKonflik,
    keterangan_konflik: adaKonflik ? keteranganKonflik.trim() || null : null,
    catatan: catatan.trim() || null,
  })
  const simpan = useMutation({
    mutationFn: () => (editId === null ? tambahSumberAir(unitId, isian()) : ubahSumberAir(editId, isian())),
    onSuccess: () => {
      setEditId(null)
      setNama('')
      setDebitHujan('')
      setDebitKemarau('')
      setMetode('')
      setTanggal('')
      setAdaKonflik(false)
      setKeteranganKonflik('')
      setCatatan('')
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusSumberAir(id, alasanHapus[id] ?? ''),
    onSuccess: segarkan,
  })

  function kirim() {
    if (nama.trim() === '') return setGalatLokal('Nama sumber wajib diisi.')
    const adaDebit = desimalAtauNull(debitHujan) !== null || desimalAtauNull(debitKemarau) !== null
    if ((debitHujan.trim() !== '' && desimalAtauNull(debitHujan) === null) ||
        (debitKemarau.trim() !== '' && desimalAtauNull(debitKemarau) === null))
      return setGalatLokal('Debit harus angka, mis. 2,5 liter per detik.')
    if (adaDebit && (metode.trim() === '' || !tanggal))
      return setGalatLokal('Debit sumber wajib disertai metode dan tanggal pengukuran.')
    if (adaKonflik && keteranganKonflik.trim() === '')
      return setGalatLokal('Keterangan konflik pemanfaatan wajib diisi bila ada konflik.')
    setGalatLokal(null)
    simpan.mutate()
  }

  function muat(s: SumberAir) {
    setEditId(s.id)
    setNama(s.nama_sumber)
    setJenis(s.jenis_sumber ?? '')
    setDebitHujan(teksDesimal(s.debit_hujan_lps))
    setDebitKemarau(teksDesimal(s.debit_kemarau_lps))
    setMetode(s.metode_pengukuran ?? '')
    setTanggal(s.tanggal_pengukuran ?? '')
    setStatusIzin(s.status_izin ?? '')
    setAdaKonflik(s.ada_konflik)
    setKeteranganKonflik(s.keterangan_konflik ?? '')
    setCatatan(s.catatan ?? '')
  }

  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Sumber Air</CardTitle>
        <CardDescription>
          Debit musim hujan dan kemarau beserta metode dan tanggal pengukuran, status izin, dan
          konflik pemanfaatan. Satu sistem boleh punya lebih dari satu sumber. Penghapusan lunak
          beralasan tercatat.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 px-4 md:px-6">
        {data.sumber_air.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada sumber air tercatat.</p>
        ) : (
          <ul className="grid gap-3 text-sm">
            {data.sumber_air.map((s) => (
              <li key={s.id} className="grid gap-1 border-b border-border pb-3 last:border-0 last:pb-0">
                <span className="font-medium">
                  {s.nama_sumber}
                  {s.jenis_sumber ? ` · ${LABEL_JENIS_SUMBER[s.jenis_sumber] ?? s.jenis_sumber}` : ''}
                </span>
                <span className="text-muted-foreground">
                  Debit hujan {s.debit_hujan_lps === null ? 'belum diukur' : `${formatAngka(s.debit_hujan_lps)} L/detik`},
                  kemarau {s.debit_kemarau_lps === null ? 'belum diukur' : `${formatAngka(s.debit_kemarau_lps)} L/detik`}
                  {s.metode_pengukuran ? ` · metode ${s.metode_pengukuran}` : ''}
                  {s.tanggal_pengukuran ? ` · ${s.tanggal_pengukuran}` : ''}
                  {s.status_izin ? ` · izin: ${LABEL_STATUS_IZIN[s.status_izin] ?? s.status_izin}` : ''}
                  {s.ada_konflik ? ` · konflik: ${s.keterangan_konflik ?? ''}` : ' · tidak ada konflik tercatat'}
                  {s.catatan ? `. ${s.catatan}` : ''}
                </span>
                {bolehKelola && (
                  <span className="flex flex-wrap items-center gap-3">
                    <Button variant="outline" className="min-h-11" onClick={() => muat(s)}>Ubah</Button>
                    <input
                      className={`${KELAS_INPUT} max-w-xs`}
                      placeholder="Alasan hapus"
                      value={alasanHapus[s.id] ?? ''}
                      onChange={(e) => setAlasanHapus({ ...alasanHapus, [s.id]: e.target.value })}
                    />
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={hapus.isPending || (alasanHapus[s.id] ?? '').trim() === ''}
                      onClick={() => hapus.mutate(s.id)}
                    >
                      Hapus
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {bolehKelola && (
          <div className="grid gap-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">{editId === null ? 'Tambah sumber air' : 'Ubah sumber air'}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nama sumber</span>
                <input className={KELAS_INPUT} value={nama} placeholder="Mis. Mata Air Cikole" onChange={(e) => setNama(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Jenis sumber</span>
                <select className={KELAS_INPUT} value={jenis} onChange={(e) => setJenis(e.target.value)}>
                  <option value="">Belum diisi</option>
                  {Object.entries(LABEL_JENIS_SUMBER).map(([nilai, label]) => (
                    <option key={nilai} value={nilai}>{label}</option>
                  ))}
                </select>
              </label>
              <IsianAngka label="Debit musim hujan (L/detik)" nilai={debitHujan} ubah={setDebitHujan} bolehKelola placeholder="Mis. 5,2" />
              <IsianAngka label="Debit musim kemarau (L/detik)" nilai={debitKemarau} ubah={setDebitKemarau} bolehKelola placeholder="Mis. 2,5" />
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Metode pengukuran</span>
                <input className={KELAS_INPUT} value={metode} placeholder="Mis. current meter, volumetrik" onChange={(e) => setMetode(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Tanggal pengukuran</span>
                <input type="date" className={KELAS_INPUT} value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Status izin</span>
                <select className={KELAS_INPUT} value={statusIzin} onChange={(e) => setStatusIzin(e.target.value)}>
                  <option value="">Belum diisi</option>
                  {Object.entries(LABEL_STATUS_IZIN).map(([nilai, label]) => (
                    <option key={nilai} value={nilai}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[#b8431f]"
                  checked={adaKonflik}
                  onChange={(e) => setAdaKonflik(e.target.checked)}
                />
                <span className="font-medium">Ada konflik pemanfaatan</span>
              </label>
            </div>
            {adaKonflik && (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Keterangan konflik</span>
                <input
                  className={KELAS_INPUT}
                  value={keteranganKonflik}
                  placeholder="Mis. dipakai juga untuk irigasi"
                  onChange={(e) => setKeteranganKonflik(e.target.value)}
                />
              </label>
            )}
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Catatan</span>
              <input className={KELAS_INPUT} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            </label>
            {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
            <PesanHasil sukses={simpan.isSuccess} galat={simpan.error ?? hapus.error} />
            <div className="flex flex-wrap gap-3">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                {simpan.isPending ? 'Menyimpan…' : editId === null ? 'Tambah sumber air' : 'Simpan perubahan'}
              </Button>
              {editId !== null && (
                <Button variant="outline" className="min-h-11" onClick={() => setEditId(null)}>
                  Batal ubah
                </Button>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Riwayat
// ---------------------------------------------------------------------------

function BagianRiwayat({ data }: { data: SimamadUnit }) {
  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Riwayat Perubahan</CardTitle>
        <CardDescription>
          Setiap perubahan identitas sistem, kinerja, kualitas air, dan sumber air tercatat beserta
          pelaku dan waktunya. Menampilkan 50 perubahan terakhir.
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 md:px-6">
        {data.riwayat.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada perubahan tercatat.</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {data.riwayat.map((r) => (
              <li key={r.id} className="flex flex-wrap justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
                <span className="font-medium">{ringkasRiwayat(r.bagian, r.sebelum)}</span>
                <span className="text-muted-foreground">
                  {r.diubah_oleh} · {r.diubah_pada}
                </span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
