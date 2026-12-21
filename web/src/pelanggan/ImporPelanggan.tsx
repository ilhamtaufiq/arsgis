import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { fetchNetworks, type User } from '../api'
import { toastGalat, toastSukses } from '../components/shared/toast'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  commitImporPelanggan,
  eksporPelangganUnit,
  pratinjauImporPelanggan,
  unduhTemplatImpor,
  type HasilImpor,
  type PratinjauImpor,
} from './pelangganApi'
import { ringkasanPratinjau } from './pelangganLogika'

const KELAS_SELECT =
  'h-11 rounded-lg border border-[#ddd6cb] bg-white px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:cursor-not-allowed disabled:bg-[#fbfaf8] disabled:text-[#5b6470]'
const KELAS_TOMBOL_UTAMA = 'h-11 bg-[#b8431f] px-4 text-white hover:bg-[#9c3818]'
const KELAS_TOMBOL = 'h-11 rounded-lg border-[#ddd6cb] bg-white'

/**
 * Impor dan ekspor CSV pelanggan per unit. Ekspor untuk peran yang boleh
 * membaca pelanggan (termasuk bendahara); impor hanya pengelola pelanggan.
 * Akun kpspam hanya memilih unit tugasnya (daftar jaringan sudah tersaring
 * backend) dan pilihannya terkunci bila unit tugasnya satu.
 */
export function ImporEksporPelanggan({
  user,
  bolehKelola,
  unitAwal,
}: {
  user: User | null
  bolehKelola: boolean
  unitAwal: number | null
}) {
  const qc = useQueryClient()
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)
  const [pilihUnit, setPilihUnit] = useState<number | null>(null)
  const unitId =
    pilihUnit !== null && units.some((u) => u.id === pilihUnit)
      ? pilihUnit
      : unitAwal !== null && units.some((u) => u.id === unitAwal)
        ? unitAwal
        : (units[0]?.id ?? null)
  const terkunci = user?.role === 'kpspam' && units.length <= 1

  const [berkas, setBerkas] = useState<File | null>(null)
  const [pratinjau, setPratinjau] = useState<PratinjauImpor | null>(null)
  const [hasil, setHasil] = useState<HasilImpor | null>(null)

  const unduh = useMutation({
    mutationFn: (aksi: 'templat' | 'ekspor') =>
      aksi === 'templat' ? unduhTemplatImpor() : eksporPelangganUnit(unitId as number),
    onError: (err) => toastGalat(err),
  })
  const mintaPratinjau = useMutation({
    mutationFn: () => pratinjauImporPelanggan(unitId as number, berkas as File),
    onSuccess: (data) => {
      setPratinjau(data)
      setHasil(null)
    },
    onError: (err) => toastGalat(err),
  })
  const commit = useMutation({
    mutationFn: () => commitImporPelanggan(unitId as number, berkas as File),
    onSuccess: (data) => {
      setHasil(data)
      qc.invalidateQueries({ queryKey: ['pelanggan'] })
      qc.invalidateQueries({ queryKey: ['cakupan'] })
      qc.invalidateQueries({ queryKey: ['features'] })
      if (data.ringkasan.berhasil > 0) toastSukses('pelanggan.impor')
    },
    onError: (err) => toastGalat(err),
  })

  const ringkasan = pratinjau ? ringkasanPratinjau(pratinjau.baris) : null

  return (
    <section className="flex flex-col gap-3 rounded-lg border border-[#ddd6cb] bg-white p-4" aria-label="Impor dan ekspor CSV pelanggan">
      <h2 className="font-semibold">Impor dan ekspor CSV pelanggan</h2>
      <p className="text-sm text-muted-foreground">
        Satu berkas untuk satu unit SPAM. Kolom: nama, alamat, dusun, rt, rw, no_hp, nomor_meter, golongan_tarif,
        status, kode_aset_sr, lat, lng. Templat dan ekspor memakai titik-koma agar aman dibuka Excel Indonesia;
        impor juga menerima koma. Setiap baris wajib menunjuk titik SR: isi lat dan lng untuk titik SR baru
        (harus di dalam batas desa unit), atau kode_aset_sr untuk SR existing unit ini; keduanya boleh terisi
        seperti hasil ekspor. Maksimal 1.000 baris dan 2 MiB per berkas. RT/RW dan nomor HP sebaiknya disimpan
        sebagai teks di Excel agar angka nol di depan tidak hilang.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="impor-unit">Unit SPAM</Label>
          <select
            id="impor-unit"
            className={KELAS_SELECT}
            value={unitId ?? ''}
            disabled={terkunci || units.length === 0}
            title={terkunci ? 'Unit tugas akun KPSPAM ini' : undefined}
            onChange={(e) => {
              setPilihUnit(e.target.value ? Number(e.target.value) : null)
              setPratinjau(null)
              setHasil(null)
            }}
          >
            {units.length === 0 && <option value="">Belum ada unit SPAM</option>}
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.nama}
              </option>
            ))}
          </select>
        </div>
        {bolehKelola && (
          <Button type="button" variant="outline" className={KELAS_TOMBOL} disabled={unduh.isPending} onClick={() => unduh.mutate('templat')}>
            Unduh templat CSV
          </Button>
        )}
        <Button
          type="button"
          variant="outline"
          className={KELAS_TOMBOL}
          disabled={unitId === null || unduh.isPending}
          onClick={() => unduh.mutate('ekspor')}
        >
          Ekspor CSV unit
        </Button>
      </div>

      {bolehKelola && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="impor-berkas">Berkas CSV pelanggan</Label>
            <input
              id="impor-berkas"
              type="file"
              accept=".csv,text/csv"
              className="h-11 rounded-lg border border-[#ddd6cb] bg-white px-3 py-2 text-sm"
              onChange={(e) => {
                setBerkas(e.target.files?.[0] ?? null)
                setPratinjau(null)
                setHasil(null)
              }}
            />
          </div>
          <Button
            type="button"
            variant="outline"
            className={KELAS_TOMBOL}
            disabled={unitId === null || berkas === null || mintaPratinjau.isPending}
            onClick={() => mintaPratinjau.mutate()}
          >
            {mintaPratinjau.isPending ? 'Memeriksa…' : 'Pratinjau impor'}
          </Button>
          {pratinjau && ringkasan && (
            <Button
              type="button"
              className={KELAS_TOMBOL_UTAMA}
              disabled={ringkasan.valid === 0 || commit.isPending}
              onClick={() => commit.mutate()}
            >
              {commit.isPending ? 'Mengimpor…' : `Impor ${ringkasan.valid} baris valid`}
            </Button>
          )}
        </div>
      )}

      {pratinjau && ringkasan && !hasil && (
        <div className="flex flex-col gap-2">
          <p aria-live="polite" className="text-sm">
            Pratinjau untuk unit {pratinjau.unit.nama}: {ringkasan.total} baris, {ringkasan.valid} valid,{' '}
            {ringkasan.invalid} invalid, {ringkasan.duplikatMeter} duplikat nomor meter. Belum ada yang disimpan;
            baris invalid tidak akan ikut terimpor dan tetap dilaporkan pada hasil akhir.
          </p>
          <div className="rounded-lg border border-[#ddd6cb] [&_[data-slot=table-container]]:max-h-[50vh] [&_[data-slot=table-container]]:overflow-auto [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#fbfaf8]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Baris</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead>Nomor meter</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Alasan / catatan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pratinjau.baris.map((b) => (
                  <TableRow key={b.nomor_baris}>
                    <TableCell>{b.nomor_baris}</TableCell>
                    <TableCell>{b.nama ?? '–'}</TableCell>
                    <TableCell>{b.nomor_meter ?? '–'}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          b.valid ? 'bg-[#dcfce7] text-[#166534]' : 'bg-[#fee2e2] text-[#991b1b]'
                        }`}
                      >
                        {b.valid ? 'Valid' : 'Invalid'}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">
                      {[...b.alasan, ...b.catatan].join('; ') || '–'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {hasil && (
        <div className="flex flex-col gap-2">
          <p aria-live="polite" className="text-sm">
            Hasil impor unit {hasil.unit.nama}: {hasil.ringkasan.berhasil} dari {hasil.ringkasan.total} baris
            berhasil, {hasil.ringkasan.gagal} gagal.
          </p>
          <div className="rounded-lg border border-[#ddd6cb] [&_[data-slot=table-container]]:max-h-[50vh] [&_[data-slot=table-container]]:overflow-auto [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:bg-[#fbfaf8]">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Baris</TableHead>
                  <TableHead>Nama</TableHead>
                  <TableHead>Nomor meter</TableHead>
                  <TableHead>Hasil</TableHead>
                  <TableHead>Kode SR / alasan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {hasil.baris.map((b) => (
                  <TableRow key={b.nomor_baris}>
                    <TableCell>{b.nomor_baris}</TableCell>
                    <TableCell>{b.nama ?? '–'}</TableCell>
                    <TableCell>{b.nomor_meter ?? '–'}</TableCell>
                    <TableCell>
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                          b.berhasil ? 'bg-[#dcfce7] text-[#166534]' : 'bg-[#fee2e2] text-[#991b1b]'
                        }`}
                      >
                        {b.berhasil ? 'Berhasil' : 'Gagal'}
                      </span>
                    </TableCell>
                    <TableCell className="text-sm">
                      {b.berhasil ? (b.kode_aset_sr ?? '–') : b.alasan.join('; ')}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}
    </section>
  )
}
