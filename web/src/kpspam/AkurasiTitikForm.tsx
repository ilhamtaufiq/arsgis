import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { fetchAkurasiTitik, simpanAkurasiTitik, type AkurasiTitik } from './verifikasiApi'
import { desimalAtauNull, LABEL_METODE_AKURASI } from './verifikasiLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'

/**
 * Form metadata akurasi satu titik aset/SR (KAK tahap 2): akurasi meter,
 * metode, alat/aplikasi, waktu ambil, dan foto bercap waktu bila ada.
 * Dipakai di detail aset tab Ringkasan dan daftar titik perhatian tab
 * Verifikasi. Titik SR adalah fitur yang sama dengan sambungan
 * pelanggan, jadi form ini juga metadata SR pelanggan.
 */
export function AkurasiTitikForm({
  featureId,
  bolehKelola,
}: {
  featureId: number
  bolehKelola: boolean
}) {
  const akurasi = useQuery({
    queryKey: ['akurasi-titik', featureId],
    queryFn: () => fetchAkurasiTitik(featureId),
  })
  if (akurasi.isPending) {
    return <p className="text-sm text-muted-foreground">Memuat metadata akurasi…</p>
  }
  if (akurasi.isError) {
    return <p className="text-sm text-red-700">{(akurasi.error as Error).message}</p>
  }
  return (
    <IsiForm
      key={`${featureId}-${akurasi.data.diperbarui_pada ?? 'baru'}`}
      data={akurasi.data}
      bolehKelola={bolehKelola}
    />
  )
}

function IsiForm({ data, bolehKelola }: { data: AkurasiTitik; bolehKelola: boolean }) {
  const queryClient = useQueryClient()
  const [nilai, setNilai] = useState(
    data.akurasi_m === null ? '' : String(data.akurasi_m).replace('.', ','),
  )
  const [metode, setMetode] = useState(data.metode ?? '')
  const [alat, setAlat] = useState(data.alat_aplikasi ?? '')
  const [waktu, setWaktu] = useState(data.waktu_ambil?.slice(0, 16) ?? '')
  const [fotoCap, setFotoCap] = useState(data.foto_bercap_waktu)
  const [fotoRef, setFotoRef] = useState(data.foto_ref ?? '')
  const [catatan, setCatatan] = useState(data.catatan ?? '')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)

  const simpan = useMutation({
    mutationFn: () =>
      simpanAkurasiTitik(data.feature_id, {
        akurasi_m: desimalAtauNull(nilai),
        metode: metode || null,
        alat_aplikasi: alat.trim() || null,
        // Isian waktu setempat Cianjur (WIB).
        waktu_ambil: waktu ? `${waktu}:00+07:00` : null,
        foto_bercap_waktu: fotoCap,
        foto_ref: fotoRef.trim() || null,
        catatan: catatan.trim() || null,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['akurasi-titik', data.feature_id] })
      void queryClient.invalidateQueries({ queryKey: ['verifikasi'] })
    },
  })

  function kirim() {
    const angka = desimalAtauNull(nilai)
    if (nilai.trim() !== '' && (angka === null || angka <= 0)) {
      return setGalatLokal('Akurasi harus angka lebih dari 0 meter, mis. 3,5.')
    }
    setGalatLokal(null)
    simpan.mutate()
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm">
        <span className="font-medium">Metadata akurasi titik</span>{' '}
        <span className="text-muted-foreground">
          ({data.kode_aset}
          {data.batas_akurasi_m !== null
            ? `, batas KAK ${data.batas_akurasi_m} m`
            : ', garis pipa tidak dinilai batas titik'}
          )
        </span>
        {data.melebihi_batas && (
          <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
            Akurasi melebihi batas
          </span>
        )}
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Akurasi (meter)</span>
          <input
            className={KELAS_INPUT}
            inputMode="decimal"
            value={nilai}
            disabled={!bolehKelola}
            placeholder="Mis. 3,5"
            onChange={(e) => setNilai(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Metode pengambilan</span>
          <select
            className={KELAS_INPUT}
            value={metode}
            disabled={!bolehKelola}
            onChange={(e) => setMetode(e.target.value)}
          >
            <option value="">Belum diisi</option>
            {Object.entries(LABEL_METODE_AKURASI).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Alat atau aplikasi</span>
          <input
            className={KELAS_INPUT}
            value={alat}
            disabled={!bolehKelola}
            placeholder="Mis. QField di ponsel"
            onChange={(e) => setAlat(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Waktu ambil (WIB)</span>
          <input
            className={KELAS_INPUT}
            type="datetime-local"
            value={waktu}
            disabled={!bolehKelola}
            onChange={(e) => setWaktu(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Referensi foto bercap waktu</span>
          <input
            className={KELAS_INPUT}
            value={fotoRef}
            disabled={!bolehKelola}
            placeholder="Nama berkas atau lokasi simpan foto"
            onChange={(e) => setFotoRef(e.target.value)}
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Catatan</span>
          <input
            className={KELAS_INPUT}
            value={catatan}
            disabled={!bolehKelola}
            onChange={(e) => setCatatan(e.target.value)}
          />
        </label>
      </div>
      <label className="flex min-h-11 items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-[#b8431f]"
          checked={fotoCap}
          disabled={!bolehKelola}
          onChange={(e) => setFotoCap(e.target.checked)}
        />
        Ada foto bercap waktu untuk titik ini
      </label>
      {bolehKelola && (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            className="min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]"
            disabled={simpan.isPending}
            onClick={kirim}
          >
            {simpan.isPending ? 'Menyimpan…' : 'Simpan metadata akurasi'}
          </Button>
          {galatLokal && <p className="text-sm text-red-700">{galatLokal}</p>}
          {simpan.isError && (
            <p className="text-sm text-red-700">{(simpan.error as Error).message}</p>
          )}
          {simpan.isSuccess && <p className="text-sm text-emerald-700">Tersimpan.</p>}
        </div>
      )}
      {data.diperbarui_oleh && (
        <p className="text-xs text-muted-foreground">
          Terakhir diperbarui {data.diperbarui_oleh}
          {data.diperbarui_pada ? `, ${data.diperbarui_pada}` : ''}.
        </p>
      )}
    </div>
  )
}
