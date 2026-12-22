import { useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import { formatAngka } from '../format'
import { LABEL_JENIS } from '../asetForm'
import type { FeatureType } from '../types'
import {
  batalImporLapangan,
  commitImporLapangan,
  fetchDaftarImporLapangan,
  fetchDetailImporLapangan,
  unggahImporLapangan,
  urlPaketLapangan,
  type DetailBatchLapangan,
} from './lapanganApi'
import {
  berkasLapanganDiterima,
  jumlahDiterapkan,
  LABEL_KLASIFIKASI,
  LABEL_LAYER,
  LABEL_STATUS_BATCH,
  peringatanCommit,
} from './lapanganLogika'
import { LABEL_STATUS_DATA } from './verifikasiLogika'

const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

function labelKlasifikasi(klasifikasi: string): string {
  return LABEL_KLASIFIKASI[klasifikasi] ?? klasifikasi
}

function kelasKlasifikasi(klasifikasi: string): string {
  switch (klasifikasi) {
    case 'baru':
      return 'bg-emerald-100 text-emerald-900'
    case 'berubah':
      return 'bg-sky-100 text-sky-900'
    case 'duplikat':
      return 'bg-amber-100 text-amber-900'
    case 'konflik':
      return 'bg-red-100 text-red-900'
    default:
      return 'bg-muted text-muted-foreground'
  }
}

/**
 * Tab Lapangan satu unit (KAK tahap 3): unduh paket QField/QGIS
 * offline (GeoPackage berisi layer aset, pipa, SR, hidran umum, batas
 * desa, dan keterangan paket), unggah hasil lapangan masuk staging,
 * pratinjau perbedaan (baru/berubah/duplikat/konflik/tidak berubah),
 * lalu commit atau batal. Commit hanya menerapkan baris baru/berubah;
 * perubahan yang diterapkan membuat data perlu verifikasi ulang.
 * Paket berisi titik SR: hanya editor, admin, dan kpspam unit tugas.
 */
export function LapanganPanel({ unitId, namaUnit }: { unitId: number; namaUnit: string }) {
  const queryClient = useQueryClient()
  const berkasRef = useRef<HTMLInputElement>(null)
  const [detail, setDetail] = useState<DetailBatchLapangan | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)
  const [galat, setGalat] = useState<string | null>(null)

  const daftar = useQuery({
    queryKey: ['lapangan-impor', unitId],
    queryFn: () => fetchDaftarImporLapangan(unitId),
  })
  const segarkan = () => {
    void queryClient.invalidateQueries({ queryKey: ['lapangan-impor', unitId] })
    void queryClient.invalidateQueries({ queryKey: ['verifikasi', unitId] })
  }

  const unggah = useMutation({
    mutationFn: (berkas: File) => unggahImporLapangan(unitId, berkas),
    onSuccess: (hasil) => {
      setDetail(hasil)
      setGalat(null)
      setPesan(
        `Hasil lapangan masuk staging: ${formatAngka(hasil.batch.ringkasan.total ?? 0)} baris, ` +
          `${formatAngka(jumlahDiterapkan(hasil.batch.ringkasan))} akan diterapkan saat commit. ` +
          'Periksa pratinjau di bawah sebelum commit.',
      )
      segarkan()
    },
    onError: (e: Error) => {
      setGalat(e.message)
      setPesan(null)
    },
  })

  const commit = useMutation({
    mutationFn: (id: number) => commitImporLapangan(id),
    onSuccess: async (hasil) => {
      setGalat(null)
      setPesan(
        `Commit selesai: ${formatAngka(hasil.diterapkan)} baris diterapkan, ` +
          `${formatAngka(hasil.dilewati)} dilewati. Status verifikasi: ` +
          `${LABEL_STATUS_DATA[hasil.status_verifikasi_sebelum] ?? hasil.status_verifikasi_sebelum} ` +
          `menjadi ${LABEL_STATUS_DATA[hasil.status_verifikasi_sesudah] ?? hasil.status_verifikasi_sesudah}.`,
      )
      setDetail(await fetchDetailImporLapangan(hasil.batch.id))
      segarkan()
    },
    onError: (e: Error) => setGalat(e.message),
  })

  const batal = useMutation({
    mutationFn: (id: number) => batalImporLapangan(id),
    onSuccess: async (batch) => {
      setGalat(null)
      setPesan('Batch impor lapangan dibatalkan; tidak ada data yang diubah.')
      setDetail(await fetchDetailImporLapangan(batch.id))
      segarkan()
    },
    onError: (e: Error) => setGalat(e.message),
  })

  const bukaDetail = useMutation({
    mutationFn: (id: number) => fetchDetailImporLapangan(id),
    onSuccess: (hasil) => {
      setDetail(hasil)
      setGalat(null)
    },
    onError: (e: Error) => setGalat(e.message),
  })

  const pilihBerkas = (berkas: File | undefined) => {
    if (!berkas) return
    if (!berkasLapanganDiterima(berkas.name)) {
      setGalat('Berkas harus GeoPackage (.gpkg) atau GeoJSON (.geojson) hasil paket lapangan.')
      setPesan(null)
      return
    }
    unggah.mutate(berkas)
  }

  const ringkasan = detail?.batch.ringkasan
  const peringatan = ringkasan ? peringatanCommit(ringkasan) : null

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Paket lapangan QField/QGIS — {namaUnit}</CardTitle>
          <CardDescription>
            Unduh paket sebelum berangkat, isi tanpa sinyal di QField atau QGIS, lalu unggah
            hasilnya di sini. Paket berisi layer aset, pipa, SR, hidran umum, batas desa
            (acuan), dan keterangan paket, lengkap dengan metadata akurasi dan batas akurasi
            (5 m aset utama, 10 m SR/HU). Paket berisi titik SR, jadi jangan disebar ke pihak
            yang tidak berwenang. Data pelanggan perorangan tidak ikut paket.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            <Button asChild className={KELAS_TOMBOL_UTAMA}>
              <a href={urlPaketLapangan(unitId, 'gpkg')}>Unduh paket GeoPackage (.gpkg)</a>
            </Button>
            <Button asChild variant="outline" className="min-h-11">
              <a href={urlPaketLapangan(unitId, 'geojson')}>Unduh GeoJSON</a>
            </Button>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
            <li>Buka paket di QField (atau QGIS untuk menyiapkan proyek QFieldCloud).</li>
            <li>
              Periksa dan lengkapi titik/garis di lapangan; jangan mengubah{' '}
              <code>arsgis_id</code>, <code>kode_aset</code>, dan <code>sidik_ekspor</code>.
              Fitur baru dibuat di layer yang sesuai dengan atribut wajibnya.
            </li>
            <li>
              Isi <code>akurasi_m</code> dari GNSS, <code>waktu_ambil</code>, dan nama berkas
              foto geotag di <code>foto_baru</code> (foto sendiri disimpan terpisah, yang
              tercatat di sini nama/jalurnya).
            </li>
            <li>Unggah berkas hasil (.gpkg/.geojson) di bawah, periksa pratinjau, lalu commit.</li>
          </ol>
          <p className="text-sm text-muted-foreground">
            Jalur QFieldCloud dan transfer berkas manual, termasuk keberlanjutan setelah
            langganan QFieldCloud berakhir, didokumentasikan di{' '}
            <code>docs/panduan-qfield-lapangan.md</code> pada repo arsgis.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Unggah hasil lapangan</CardTitle>
          <CardDescription>
            Hasil unggahan masuk staging dan diklasifikasikan per baris. Data existing tidak
            berubah sampai commit, dan commit hanya menerapkan baris baru/berubah — duplikat
            dan konflik dilewati, tidak menimpa data terverifikasi secara diam-diam.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <input
            ref={berkasRef}
            type="file"
            accept=".gpkg,.geojson,.json"
            className="hidden"
            aria-label="Berkas hasil lapangan"
            onChange={(e) => {
              pilihBerkas(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <div>
            <Button
              className={KELAS_TOMBOL_UTAMA}
              disabled={unggah.isPending}
              onClick={() => berkasRef.current?.click()}
            >
              {unggah.isPending ? 'Mengunggah…' : 'Pilih berkas hasil lapangan'}
            </Button>
          </div>
          {pesan && (
            <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" role="status">
              {pesan}
            </p>
          )}
          {galat && (
            <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-900" role="alert">
              {galat}
            </p>
          )}
        </CardContent>
      </Card>

      {detail && ringkasan && (
        <Card>
          <CardHeader>
            <CardTitle>
              Pratinjau batch #{detail.batch.id} — {detail.batch.nama_file}
            </CardTitle>
            <CardDescription>
              {LABEL_STATUS_BATCH[detail.batch.status] ?? detail.batch.status} ·{' '}
              {formatAngka(ringkasan.total ?? 0)} baris: {formatAngka(ringkasan.baru ?? 0)} baru,{' '}
              {formatAngka(ringkasan.berubah ?? 0)} berubah,{' '}
              {formatAngka(ringkasan.duplikat ?? 0)} duplikat,{' '}
              {formatAngka(ringkasan.konflik ?? 0)} konflik,{' '}
              {formatAngka(ringkasan.tidak_berubah ?? 0)} tidak berubah
              {(ringkasan.batas_desa_diabaikan ?? 0) > 0 &&
                `; ${formatAngka(ringkasan.batas_desa_diabaikan ?? 0)} baris batas desa diabaikan (acuan baca-saja)`}
              .
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            {peringatan && detail.batch.status === 'staged' && (
              <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
                Sebelum commit: {peringatan}
              </p>
            )}
            {detail.batch.status === 'staged' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  className={KELAS_TOMBOL_UTAMA}
                  disabled={commit.isPending || jumlahDiterapkan(ringkasan) === 0}
                  onClick={() => commit.mutate(detail.batch.id)}
                >
                  {commit.isPending
                    ? 'Menerapkan…'
                    : `Commit ${formatAngka(jumlahDiterapkan(ringkasan))} baris baru/berubah`}
                </Button>
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={batal.isPending}
                  onClick={() => batal.mutate(detail.batch.id)}
                >
                  Batalkan batch
                </Button>
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Klasifikasi</th>
                    <th className="py-2 pr-3 font-medium">Layer / jenis</th>
                    <th className="py-2 pr-3 font-medium">Nama / kode aset</th>
                    <th className="py-2 pr-3 font-medium">Perubahan</th>
                    <th className="py-2 font-medium">Alasan / peringatan / hasil</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.baris.map((baris) => (
                    <tr key={baris.id} className="border-b border-border/60 align-top">
                      <td className="py-2 pr-3">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${kelasKlasifikasi(baris.klasifikasi)}`}
                        >
                          {labelKlasifikasi(baris.klasifikasi)}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {LABEL_LAYER[baris.layer] ?? baris.layer} ·{' '}
                        {LABEL_JENIS[baris.feature_type as FeatureType] ?? baris.feature_type}
                      </td>
                      <td className="py-2 pr-3">
                        {baris.nama ?? '—'}
                        {baris.kode_aset && (
                          <span className="block text-xs text-muted-foreground">
                            {baris.kode_aset}
                          </span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {baris.perubahan.length ? baris.perubahan.join(', ') : '—'}
                      </td>
                      <td className="py-2">
                        {[...baris.alasan, ...baris.peringatan].join(' ') || '—'}
                        {baris.hasil_commit && (
                          <span className="block text-xs text-muted-foreground">
                            Hasil commit: {baris.hasil_commit}
                            {baris.hasil_alasan ? ` — ${baris.hasil_alasan}` : ''}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {detail.baris_dipotong && (
              <p className="text-sm text-muted-foreground">
                Daftar baris dipotong untuk tampilan; ringkasan di atas tetap utuh.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Riwayat impor lapangan unit ini</CardTitle>
        </CardHeader>
        <CardContent>
          {daftar.isPending && <StatusState tipe="memuat" judul="Memuat riwayat impor" />}
          {daftar.isError && (
            <StatusState
              tipe="gagal"
              judul="Riwayat impor gagal dimuat"
              deskripsi={(daftar.error as Error).message}
            />
          )}
          {daftar.data && daftar.data.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Belum ada hasil lapangan yang diunggah untuk unit ini.
            </p>
          )}
          {daftar.data && daftar.data.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Berkas</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Ringkasan</th>
                    <th className="py-2 pr-3 font-medium">Diunggah</th>
                    <th className="py-2 font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {daftar.data.map((batch) => (
                    <tr key={batch.id} className="border-b border-border/60 align-top">
                      <td className="py-2 pr-3">
                        {batch.nama_file}
                        <span className="block text-xs text-muted-foreground">
                          {batch.format === 'geopackage' ? 'GeoPackage' : 'GeoJSON'} · #
                          {batch.id}
                        </span>
                      </td>
                      <td className="py-2 pr-3">
                        {LABEL_STATUS_BATCH[batch.status] ?? batch.status}
                      </td>
                      <td className="py-2 pr-3">
                        {formatAngka(batch.ringkasan.baru ?? 0)} baru ·{' '}
                        {formatAngka(batch.ringkasan.berubah ?? 0)} berubah ·{' '}
                        {formatAngka(batch.ringkasan.duplikat ?? 0)} duplikat ·{' '}
                        {formatAngka(batch.ringkasan.konflik ?? 0)} konflik
                      </td>
                      <td className="py-2 pr-3">
                        {batch.dibuat_pada}
                        <span className="block text-xs text-muted-foreground">
                          oleh {batch.dibuat_oleh}
                        </span>
                      </td>
                      <td className="py-2">
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={bukaDetail.isPending}
                          onClick={() => bukaDetail.mutate(batch.id)}
                        >
                          Pratinjau
                        </Button>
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
