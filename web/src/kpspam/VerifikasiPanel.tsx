import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Role } from '../api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import { formatAngka, formatTanggal } from '../format'
import { DISCLAIMER_LAPORAN } from '../disclaimerLaporan'
import { LABEL_JENIS } from '../asetForm'
import type { FeatureType } from '../types'
import { AkurasiTitikForm } from './AkurasiTitikForm'
import {
  fetchDaftarVerifikasi,
  fetchVerifikasi,
  hapusBeritaAcara,
  tambahBeritaAcara,
  transisiVerifikasi,
  ubahBeritaAcara,
  urlEksporBeritaAcara,
  type BeritaAcara,
  type VerifikasiUnit,
} from './verifikasiApi'
import {
  aksiTersedia,
  catatanWajib,
  LABEL_AKSI,
  LABEL_STATUS_BERITA_ACARA,
  LABEL_STATUS_DATA,
  LABEL_TAHAP,
  penandaBelumTerverifikasi,
  type AksiVerifikasi,
} from './verifikasiLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

/**
 * Tab Verifikasi satu unit (KAK tahap 2): status data dan tahap
 * pemeriksaan berjenjang desa/KPSPAM -> fasilitator/operator -> Dinas,
 * hasil validasi otomatis (galat keras menghalangi penetapan
 * terverifikasi, peringatan hanya ditandai), titik yang metadata
 * akurasinya perlu perhatian, berita acara verifikasi yang dapat
 * diekspor/dicetak, riwayat transisi per putaran, dan penyaring
 * agregat resmi (hanya terverifikasi) untuk tahap 4-6.
 * Bendahara baca-saja; viewer dan kepala desa tidak melihat tab ini.
 */
export function VerifikasiPanel({
  unitId,
  namaUnit,
  role,
}: {
  unitId: number
  namaUnit: string
  role: Role | null
}) {
  const queryClient = useQueryClient()
  const verifikasi = useQuery({
    queryKey: ['verifikasi', unitId],
    queryFn: () => fetchVerifikasi(unitId),
  })
  const segarkan = () => {
    void queryClient.invalidateQueries({ queryKey: ['verifikasi', unitId] })
    void queryClient.invalidateQueries({ queryKey: ['verifikasi-daftar'] })
  }

  if (verifikasi.isPending) return <StatusState tipe="memuat" judul="Memuat data verifikasi" />
  if (verifikasi.isError) {
    return (
      <StatusState
        tipe="gagal"
        judul="Data verifikasi gagal dimuat"
        deskripsi={(verifikasi.error as Error).message}
        aksi={
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => verifikasi.refetch()}
            disabled={verifikasi.isFetching}
          >
            {verifikasi.isFetching ? 'Memuat…' : 'Coba lagi'}
          </Button>
        }
      />
    )
  }

  const data = verifikasi.data
  const bolehKelola = role === 'kpspam' || role === 'editor' || role === 'admin'
  return (
    <div className="grid gap-4">
      {!bolehKelola && (
        <p className="text-sm text-muted-foreground">
          Akun ini membaca status verifikasi {namaUnit} tanpa mengubahnya.
        </p>
      )}
      <BagianStatus key={unitId} unitId={unitId} data={data} role={role} segarkan={segarkan} />
      <BagianValidasi data={data} bolehKelola={bolehKelola} />
      <BagianBeritaAcara
        key={`ba-${unitId}`}
        unitId={unitId}
        data={data}
        bolehKelola={bolehKelola}
        segarkan={segarkan}
      />
      <BagianDaftarResmi />
      <BagianRiwayat data={data} />
    </div>
  )
}

function LencanaStatus({ status }: { status: string }) {
  const kelas =
    status === 'terverifikasi'
      ? 'bg-emerald-100 text-emerald-900'
      : status === 'perlu_perbaikan'
        ? 'bg-red-100 text-red-900'
        : status === 'diajukan'
          ? 'bg-amber-100 text-amber-900'
          : 'bg-muted text-muted-foreground'
  return (
    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${kelas}`}>
      {LABEL_STATUS_DATA[status] ?? status}
    </span>
  )
}

function BagianStatus({
  unitId,
  data,
  role,
  segarkan,
}: {
  unitId: number
  data: VerifikasiUnit
  role: Role | null
  segarkan: () => void
}) {
  const s = data.status
  const [catatan, setCatatan] = useState('')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const aksi = aksiTersedia(s.status, s.tahap, role)
  const penanda = penandaBelumTerverifikasi(s.status)

  const transisi = useMutation({
    mutationFn: (a: AksiVerifikasi) =>
      transisiVerifikasi(unitId, a, catatan.trim() || null),
    onSuccess: () => {
      setCatatan('')
      segarkan()
    },
  })

  function jalankan(a: AksiVerifikasi) {
    if (catatanWajib(a) && catatan.trim() === '') {
      return setGalatLokal(
        a === 'kembalikan'
          ? 'Catatan koreksi wajib diisi saat mengembalikan data.'
          : 'Alasan membuka kembali data terverifikasi wajib diisi.',
      )
    }
    setGalatLokal(null)
    transisi.mutate(a)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          Status data {s.nama_unit}
          <LencanaStatus status={s.status} />
          {penanda && (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900">
              {penanda}
            </span>
          )}
        </CardTitle>
        <CardDescription>
          Alur berjenjang: desa/KPSPAM mengajukan, fasilitator/operator memeriksa, Dinas
          menetapkan terverifikasi. Hanya data terverifikasi yang masuk agregat resmi.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
          <Detail label="Tahap pemeriksaan" nilai={LABEL_TAHAP[s.tahap] ?? s.tahap} />
          <Detail label="Putaran pengajuan" nilai={formatAngka(s.putaran)} />
          <Detail
            label="Desa"
            nilai={
              s.desa_nama ? `${s.desa_nama}${s.kecamatan ? `, ${s.kecamatan}` : ''}` : null
            }
          />
          <Detail
            label="Diajukan"
            nilai={s.diajukan_oleh ? `${s.diajukan_oleh}${s.diajukan_pada ? `, ${s.diajukan_pada}` : ''}` : null}
          />
          <Detail
            label="Diperiksa"
            nilai={s.diperiksa_oleh ? `${s.diperiksa_oleh}${s.diperiksa_pada ? `, ${s.diperiksa_pada}` : ''}` : null}
          />
          <Detail
            label="Ditetapkan terverifikasi"
            nilai={s.ditetapkan_oleh ? `${s.ditetapkan_oleh}${s.ditetapkan_pada ? `, ${s.ditetapkan_pada}` : ''}` : null}
          />
        </dl>
        {aksi.length > 0 ? (
          <div className="grid gap-3">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">
                Catatan koreksi / alasan{' '}
                <span className="font-normal text-muted-foreground">
                  (wajib saat mengembalikan atau membuka kembali)
                </span>
              </span>
              <textarea
                className={`${KELAS_INPUT} min-h-20 py-2`}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
                placeholder="Mis. SR mengalir belum cocok dengan daftar pelanggan, periksa triwulan terakhir."
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {aksi.map((a) => (
                <Button
                  key={a}
                  variant={a === 'kembalikan' || a === 'buka_kembali' ? 'outline' : 'default'}
                  className={a === 'kembalikan' || a === 'buka_kembali' ? 'min-h-11' : KELAS_TOMBOL_UTAMA}
                  disabled={transisi.isPending}
                  onClick={() => jalankan(a)}
                >
                  {LABEL_AKSI[a]}
                </Button>
              ))}
              {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
              {transisi.isError && (
                <p className="text-sm text-red-700">{(transisi.error as Error).message}</p>
              )}
              {transisi.isSuccess && <p className="text-sm text-emerald-700">Status diperbarui.</p>}
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Tidak ada tindakan verifikasi untuk peran ini pada status sekarang.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

function BagianValidasi({
  data,
  bolehKelola,
}: {
  data: VerifikasiUnit
  bolehKelola: boolean
}) {
  const [titikTerbuka, setTitikTerbuka] = useState<number | null>(null)
  const r = data.ringkasan
  return (
    <Card>
      <CardHeader>
        <CardTitle>Hasil validasi otomatis</CardTitle>
        <CardDescription>
          Galat keras menghalangi penetapan terverifikasi. Peringatan ditandai agar diperiksa,
          tetapi tidak menghalangi. Batas akurasi KAK: 5 m aset utama, 10 m SR/HU.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm md:grid-cols-4">
          <Detail label="Titik aset/SR" nilai={formatAngka(r.total_titik)} />
          <Detail label="Di luar batas desa" nilai={formatAngka(r.di_luar_batas_desa)} />
          <Detail
            label="Akurasi melebihi batas"
            nilai={`${formatAngka(r.akurasi_melebihi_aset_utama + r.akurasi_melebihi_sr_hu)} titik`}
          />
          <Detail label="Akurasi belum diisi" nilai={`${formatAngka(r.akurasi_belum_diisi)} titik`} />
          <Detail label="KK desa (referensi)" nilai={r.kk_desa === null ? null : formatAngka(r.kk_desa)} />
          <Detail
            label="Batas desa"
            nilai={r.batas_desa_tersedia ? 'Poligon tersedia' : 'Belum tersedia'}
          />
        </dl>
        {data.validasi.length === 0 ? (
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            Tidak ada temuan validasi. Data siap diverifikasi berjenjang.
          </p>
        ) : (
          <ul className="grid gap-2">
            {data.validasi.map((t) => (
              <li
                key={t.kode}
                className={`rounded-lg px-3 py-2 text-sm ${
                  t.tingkat === 'galat'
                    ? 'bg-red-50 text-red-900'
                    : 'bg-amber-50 text-amber-900'
                }`}
              >
                <strong>{t.tingkat === 'galat' ? 'Galat: ' : 'Peringatan: '}</strong>
                {t.pesan}
              </li>
            ))}
          </ul>
        )}
        {data.titik_perhatian.length > 0 && (
          <div className="grid gap-2">
            <h3 className="text-sm font-semibold">
              Titik perlu perhatian (maksimal 50 ditampilkan)
            </h3>
            <div className="overflow-x-auto rounded-[8px] border border-border">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="px-3 py-2 font-medium">Titik</th>
                    <th className="px-3 py-2 font-medium">Jenis</th>
                    <th className="px-3 py-2 font-medium">Akurasi</th>
                    <th className="px-3 py-2 font-medium">Keterangan</th>
                    <th className="px-3 py-2 font-medium">Metadata</th>
                  </tr>
                </thead>
                <tbody>
                  {data.titik_perhatian.map((t) => (
                    <Fragment key={t.feature_id}>
                      <tr className="border-b border-border last:border-0">
                        <td className="px-3 py-2">
                          <span className="font-medium">{t.nama ?? t.kode_aset}</span>
                          <span className="block text-xs text-muted-foreground">{t.kode_aset}</span>
                        </td>
                        <td className="px-3 py-2">
                          {LABEL_JENIS[t.feature_type as FeatureType] ?? t.feature_type}
                        </td>
                        <td className="px-3 py-2 tabular-nums">
                          {t.akurasi_m === null
                            ? 'Belum diisi'
                            : `${String(t.akurasi_m).replace('.', ',')} m (batas ${t.batas_akurasi_m} m)`}
                        </td>
                        <td className="px-3 py-2">
                          {[
                            t.di_luar_batas_desa ? 'Di luar batas desa' : null,
                            t.melebihi_batas ? 'Melebihi batas akurasi' : null,
                            t.akurasi_m === null ? 'Metadata belum diisi' : null,
                          ]
                            .filter(Boolean)
                            .join('; ')}
                        </td>
                        <td className="px-3 py-2">
                          <button
                            type="button"
                            className="min-h-11 font-medium text-[#b8431f] underline-offset-2 hover:underline"
                            aria-expanded={titikTerbuka === t.feature_id}
                            onClick={() =>
                              setTitikTerbuka(titikTerbuka === t.feature_id ? null : t.feature_id)
                            }
                          >
                            {titikTerbuka === t.feature_id ? 'Tutup' : 'Isi metadata'}
                          </button>
                        </td>
                      </tr>
                      {titikTerbuka === t.feature_id && (
                        <tr key={`${t.feature_id}-form`} className="border-b border-border bg-muted/40">
                          <td colSpan={5} className="px-3 py-3">
                            <AkurasiTitikForm featureId={t.feature_id} bolehKelola={bolehKelola} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function BagianBeritaAcara({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: VerifikasiUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [suntingId, setSuntingId] = useState<number | null>(null)
  const [nomor, setNomor] = useState('')
  const [tanggal, setTanggal] = useState('')
  const [tempat, setTempat] = useState('')
  const [kepalaDesa, setKepalaDesa] = useState('')
  const [ketuaPengelola, setKetuaPengelola] = useState('')
  const [status, setStatus] = useState('belum_ditandatangani')
  const [catatan, setCatatan] = useState('')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)

  const isian = () => ({
    nomor: nomor.trim() || null,
    tanggal: tanggal || null,
    tempat: tempat.trim() || null,
    nama_kepala_desa: kepalaDesa.trim() || null,
    nama_ketua_pengelola: ketuaPengelola.trim() || null,
    status,
    catatan: catatan.trim() || null,
  })

  const simpan = useMutation({
    mutationFn: () =>
      suntingId === null
        ? tambahBeritaAcara(unitId, isian())
        : ubahBeritaAcara(suntingId, isian()),
    onSuccess: () => {
      batalSunting()
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusBeritaAcara(id, 'Dihapus dari tab Verifikasi'),
    onSuccess: segarkan,
  })

  function mulaiSunting(ba: BeritaAcara) {
    setSuntingId(ba.id)
    setNomor(ba.nomor ?? '')
    setTanggal(ba.tanggal)
    setTempat(ba.tempat ?? '')
    setKepalaDesa(ba.nama_kepala_desa)
    setKetuaPengelola(ba.nama_ketua_pengelola)
    setStatus(ba.status)
    setCatatan(ba.catatan ?? '')
  }

  function batalSunting() {
    setSuntingId(null)
    setNomor('')
    setTanggal('')
    setTempat('')
    setKepalaDesa('')
    setKetuaPengelola('')
    setStatus('belum_ditandatangani')
    setCatatan('')
  }

  function kirim() {
    if (!tanggal || kepalaDesa.trim() === '' || ketuaPengelola.trim() === '') {
      return setGalatLokal(
        'Tanggal, nama kepala desa, dan nama ketua pengelola wajib diisi.',
      )
    }
    setGalatLokal(null)
    simpan.mutate()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Berita acara verifikasi</CardTitle>
        <CardDescription>
          Penandatangan kepala desa dan ketua pengelola per desa/sistem. Setiap berita acara
          dapat diekspor csv dan dicetak.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {data.berita_acara.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada berita acara verifikasi.</p>
        ) : (
          <ul className="grid gap-3">
            {data.berita_acara.map((ba) => (
              <li key={ba.id} className="rounded-lg border border-border px-3 py-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <strong>{ba.nomor ?? 'Berita acara tanpa nomor'}</strong>
                  <span className="text-muted-foreground">{formatTanggal(ba.tanggal)}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      ba.status === 'ditandatangani'
                        ? 'bg-emerald-100 text-emerald-900'
                        : 'bg-amber-100 text-amber-900'
                    }`}
                  >
                    {LABEL_STATUS_BERITA_ACARA[ba.status] ?? ba.status}
                  </span>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Kepala desa: {ba.nama_kepala_desa} · Ketua pengelola: {ba.nama_ketua_pengelola}
                  {ba.tempat ? ` · ${ba.tempat}` : ''}
                </p>
                {ba.catatan && <p className="mt-1 text-sm">{ba.catatan}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button asChild variant="outline" className="min-h-11">
                    <a href={urlEksporBeritaAcara(ba.id)}>Ekspor csv</a>
                  </Button>
                  <Button variant="outline" className="min-h-11" onClick={() => cetakBeritaAcara(ba, data.status.status)}>
                    Cetak
                  </Button>
                  {bolehKelola && (
                    <>
                      <Button variant="outline" className="min-h-11" onClick={() => mulaiSunting(ba)}>
                        Ubah
                      </Button>
                      <Button
                        variant="outline"
                        className="min-h-11"
                        disabled={hapus.isPending}
                        onClick={() => hapus.mutate(ba.id)}
                      >
                        Hapus
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {hapus.isError && <p className="text-sm text-red-700">{(hapus.error as Error).message}</p>}
        {bolehKelola && (
          <div className="grid gap-3">
            <h3 className="text-sm font-semibold">
              {suntingId === null ? 'Tambah berita acara' : 'Ubah berita acara'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nomor berita acara</span>
                <input className={KELAS_INPUT} value={nomor} onChange={(e) => setNomor(e.target.value)} placeholder="Mis. BA-01/2026" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Tanggal</span>
                <input className={KELAS_INPUT} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Tempat</span>
                <input className={KELAS_INPUT} value={tempat} onChange={(e) => setTempat(e.target.value)} placeholder="Mis. Balai desa" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nama kepala desa</span>
                <input className={KELAS_INPUT} value={kepalaDesa} onChange={(e) => setKepalaDesa(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nama ketua pengelola</span>
                <input className={KELAS_INPUT} value={ketuaPengelola} onChange={(e) => setKetuaPengelola(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Status</span>
                <select className={KELAS_INPUT} value={status} onChange={(e) => setStatus(e.target.value)}>
                  {Object.entries(LABEL_STATUS_BERITA_ACARA).map(([v, label]) => (
                    <option key={v} value={v}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Catatan</span>
              <textarea
                className={`${KELAS_INPUT} min-h-16 py-2`}
                value={catatan}
                onChange={(e) => setCatatan(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                {simpan.isPending ? 'Menyimpan…' : 'Simpan berita acara'}
              </Button>
              {suntingId !== null && (
                <Button variant="outline" className="min-h-11" onClick={batalSunting}>
                  Batal ubah
                </Button>
              )}
              {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
              {simpan.isError && (
                <p className="text-sm text-red-700">{(simpan.error as Error).message}</p>
              )}
              {simpan.isSuccess && <p className="text-sm text-emerald-700">Tersimpan.</p>}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function BagianDaftarResmi() {
  const [hanyaResmi, setHanyaResmi] = useState(false)
  const daftar = useQuery({
    queryKey: ['verifikasi-daftar', hanyaResmi],
    queryFn: () => fetchDaftarVerifikasi(hanyaResmi),
  })
  return (
    <Card>
      <CardHeader>
        <CardTitle>Penanda agregat resmi</CardTitle>
        <CardDescription>
          Penyaring yang dipakai agregat resmi tahap berikutnya: hanya sistem berstatus
          terverifikasi. Sistem lain ditandai belum terverifikasi.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-[#b8431f]"
            checked={hanyaResmi}
            onChange={(e) => setHanyaResmi(e.target.checked)}
          />
          Hanya data terverifikasi (agregat resmi)
        </label>
        {daftar.isPending && <p className="text-sm text-muted-foreground">Memuat daftar…</p>}
        {daftar.isError && (
          <p className="text-sm text-red-700">{(daftar.error as Error).message}</p>
        )}
        {daftar.data && (
          <>
            <p className="text-sm text-muted-foreground">
              {formatAngka(daftar.data.length)} sistem
              {hanyaResmi ? ' terverifikasi' : ''} dalam cakupan akun ini.
            </p>
            <ul className="grid gap-1 text-sm">
              {daftar.data.slice(0, 20).map((s) => (
                <li
                  key={s.network_id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border py-1.5 last:border-0"
                >
                  <span>
                    {s.nama_unit}
                    {s.desa_nama ? (
                      <span className="text-muted-foreground">
                        {' '}
                        — {s.desa_nama}
                        {s.kecamatan ? `, ${s.kecamatan}` : ''}
                      </span>
                    ) : null}
                  </span>
                  <span className="flex items-center gap-2">
                    {!s.masuk_agregat_resmi && (
                      <span className="text-xs font-medium text-amber-800">
                        Belum terverifikasi
                      </span>
                    )}
                    <LencanaStatus status={s.status} />
                  </span>
                </li>
              ))}
            </ul>
            {daftar.data.length > 20 && (
              <p className="text-xs text-muted-foreground">
                Menampilkan 20 pertama dari {formatAngka(daftar.data.length)} sistem.
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function BagianRiwayat({ data }: { data: VerifikasiUnit }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Riwayat transisi</CardTitle>
        <CardDescription>
          Setiap pengajuan, pengembalian dengan catatan koreksi, penerusan, dan penetapan
          tercatat per putaran.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {data.riwayat.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada transisi verifikasi.</p>
        ) : (
          <ul className="grid gap-3">
            {data.riwayat.map((r) => (
              <li key={r.id} className="border-b border-border pb-3 text-sm last:border-0 last:pb-0">
                <p>
                  <strong>{LABEL_AKSI[r.aksi] ?? r.aksi}</strong>{' '}
                  <span className="text-muted-foreground">
                    putaran {formatAngka(r.putaran)} · {r.dibuat_pada} · {r.pelaku} ({r.peran})
                  </span>
                </p>
                <p className="text-muted-foreground">
                  {LABEL_STATUS_DATA[r.status_sebelum] ?? r.status_sebelum} (
                  {LABEL_TAHAP[r.tahap_sebelum] ?? r.tahap_sebelum}) →{' '}
                  {LABEL_STATUS_DATA[r.status_sesudah] ?? r.status_sesudah} (
                  {LABEL_TAHAP[r.tahap_sesudah] ?? r.tahap_sesudah})
                </p>
                {r.catatan && <p className="mt-1">Catatan: {r.catatan}</p>}
                {r.hasil_validasi.length > 0 && (
                  <p className="mt-1 text-muted-foreground">
                    Validasi saat itu:{' '}
                    {r.hasil_validasi
                      .map((t) => `${t.tingkat === 'galat' ? 'Galat' : 'Peringatan'} — ${t.pesan}`)
                      .join(' ')}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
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

function lolosHtml(teks: string): string {
  return teks
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

/** Cetak berita acara di jendela terpisah berisi hanya isi berita acara. */
function cetakBeritaAcara(ba: BeritaAcara, statusData: string) {
  const jendela = window.open('', '_blank')
  if (!jendela) return
  const baris: [string, string][] = [
    ['Nomor berita acara', ba.nomor ?? '-'],
    ['Tanggal', formatTanggal(ba.tanggal)],
    ['Tempat', ba.tempat ?? '-'],
    ['Unit SPAM', ba.nama_unit],
    ['Desa', ba.desa_nama ?? '-'],
    ['Kecamatan', ba.kecamatan ?? '-'],
    ['Status berita acara', LABEL_STATUS_BERITA_ACARA[ba.status] ?? ba.status],
    ['Status data', LABEL_STATUS_DATA[statusData] ?? statusData],
    ['Catatan', ba.catatan ?? '-'],
  ]
  jendela.document.write(`<!doctype html>
<html lang="id"><head><meta charset="utf-8">
<title>Berita Acara Verifikasi Data SPAM</title>
<style>
  body { font-family: Georgia, serif; margin: 48px; color: #111; }
  h1 { font-size: 18px; text-align: center; text-transform: uppercase; }
  table { border-collapse: collapse; margin: 24px 0; }
  td { padding: 4px 16px 4px 0; vertical-align: top; }
  .tanda { display: flex; justify-content: space-between; margin-top: 64px; }
  .tanda div { text-align: center; min-width: 200px; }
  .nama { margin-top: 72px; text-decoration: underline; }
  .kaki { margin-top: 48px; border-top: 1px solid #ccc; padding-top: 8px; font-size: 10px; color: #555; }
</style></head><body>
<h1>Berita Acara Verifikasi Data SPAM</h1>
<table>${baris.map(([k, v]) => `<tr><td>${lolosHtml(k)}</td><td>: ${lolosHtml(v)}</td></tr>`).join('')}</table>
<p>Berita acara ini mencatat verifikasi data sistem penyediaan air minum di atas
oleh kepala desa dan ketua pengelola.</p>
<div class="tanda">
  <div>Kepala Desa<p class="nama">${lolosHtml(ba.nama_kepala_desa)}</p></div>
  <div>Ketua Pengelola<p class="nama">${lolosHtml(ba.nama_ketua_pengelola)}</p></div>
</div>
<div class="kaki">${DISCLAIMER_LAPORAN}</div>
</body></html>`)
  jendela.document.close()
  jendela.focus()
  jendela.print()
}
