import '../preflight.css'
import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  canExportGeospasial,
  canManageMetadataLayer,
  canReadInterop,
  fetchMe,
} from '../api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  fetchMetadataLayer,
  ubahMetadataLayer,
  urlEksporSimamad,
  URL_EKSPOR_GEOPACKAGE,
  type IsianMetadata,
  type MetadataLayer,
} from './interopApi'
import {
  isianDariMetadata,
  labelPublik,
  TAUTAN_LAYANAN_PUBLIK,
  validasiMetadata,
} from './interopLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'
const KELAS_TAUTAN_UNDUH =
  'min-h-11 content-center rounded-lg border border-border px-4 text-sm hover:bg-muted'

function IsianTeks({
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
      <input className={KELAS_INPUT} value={nilai} onChange={(e) => ubah(e.target.value)} />
      {keterangan ? <span className="text-xs text-muted-foreground">{keterangan}</span> : null}
    </label>
  )
}

/**
 * Halaman internal Interoperabilitas (KAK tahap 5): unduhan ekspor
 * SIMAMAD dan GeoPackage terverifikasi, tautan API publik serta
 * layanan OGC/WFS, dan metadata per layer (diubah admin saja).
 * Landing tidak diubah; halaman ini di balik login.
 */
export function InteropPage() {
  const queryClient = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const bolehBaca = canReadInterop(me.data ?? null)
  const bolehEksporGeo = canExportGeospasial(me.data ?? null)
  const bolehKelolaMetadata = canManageMetadataLayer(me.data ?? null)

  const [hanyaResmi, setHanyaResmi] = useState(true)
  const metadata = useQuery({
    queryKey: ['interop-metadata'],
    queryFn: fetchMetadataLayer,
    enabled: bolehBaca,
  })

  const [kodeDipilih, setKodeDipilih] = useState<string>('')
  const [isian, setIsian] = useState<IsianMetadata | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)

  const daftar: MetadataLayer[] = metadata.data ?? []
  const terpilih = daftar.find((m) => m.kode === kodeDipilih) ?? daftar[0] ?? null

  useEffect(() => {
    if (terpilih && kodeDipilih === '') {
      setKodeDipilih(terpilih.kode)
      setIsian(isianDariMetadata(terpilih))
    }
  }, [terpilih, kodeDipilih])

  const simpan = useMutation({
    mutationFn: () => {
      if (!terpilih || !isian) throw new Error('Pilih layer terlebih dahulu.')
      const galat = validasiMetadata(isian)
      if (galat) throw new Error(galat)
      return ubahMetadataLayer(terpilih.kode, isian)
    },
    onSuccess: () => {
      setPesan(null)
      void queryClient.invalidateQueries({ queryKey: ['interop-metadata'] })
    },
    onError: (e) => setPesan((e as Error).message),
  })

  if (me.isPending) return <p className="p-4 text-sm text-muted-foreground">Memuat…</p>
  if (!bolehBaca) {
    return (
      <div className="grid gap-4 p-4">
        <Card>
          <CardHeader>
            <CardTitle>Interoperabilitas</CardTitle>
            <CardDescription>
              Halaman internal ini untuk editor, admin, bendahara (baca-saja), dan pengelola
              KPSPAM (unit tugasnya). Peran Anda tidak punya akses. Agregat publik dan layer
              terverifikasi tetap dapat dibaca tanpa login lewat API publik dan layanan OGC/WFS.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  const ubahIsian = (kunci: keyof IsianMetadata) => (nilai: string) =>
    setIsian((sebelum) => (sebelum ? { ...sebelum, [kunci]: nilai } : sebelum))

  return (
    <div className="grid gap-4 p-4">
      <div className="grid gap-2">
        <h1 className="text-xl font-semibold">Interoperabilitas</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Pertukaran data SPAM perdesaan dengan sistem lain: ekspor variabel SIMSPAM/SIMAMAD per
          sistem, ekspor geospasial GeoPackage layer terverifikasi, API publik agregat, dan
          layanan standar OGC API Features serta WFS. Titik SR dan data pelanggan perorangan
          tidak pernah masuk ekspor geospasial, agregat publik, maupun layer publik.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Ekspor variabel SIMSPAM/SIMAMAD</CardTitle>
          <CardDescription>
            Satu baris per sistem: identitas kode SIMSPAM dan kode Kemendagri, desa/kecamatan,
            bentuk pengelola, dasar dan tahun pembentukan, status keaktifan, kinerja triwulan
            terakhir (SR/HU/KU terpasang-mengalir, KK/jiwa, kontinuitas, keberfungsian),
            iuran dan biaya O/M agregat manual dan/atau turunan transaksional dengan sumbernya
            tertulis, kualitas air terakhir, dan debit sumber musim hujan/kemarau. Mode resmi
            hanya data terverifikasi; mode internal memuat semua sistem dalam cakupan Anda
            dengan kolom status verifikasi. Akun KPSPAM terbatas unit tugasnya.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Mode ekspor SIMAMAD">
            <Button
              variant={hanyaResmi ? 'default' : 'outline'}
              className={`min-h-11 ${hanyaResmi ? KELAS_TOMBOL_UTAMA : ''}`}
              onClick={() => setHanyaResmi(true)}
            >
              Resmi (terverifikasi)
            </Button>
            <Button
              variant={!hanyaResmi ? 'default' : 'outline'}
              className={`min-h-11 ${!hanyaResmi ? KELAS_TOMBOL_UTAMA : ''}`}
              onClick={() => setHanyaResmi(false)}
            >
              Internal (semua, berpenanda)
            </Button>
            <a className={KELAS_TAUTAN_UNDUH} href={urlEksporSimamad('csv', hanyaResmi)}>
              Unduh CSV
            </a>
            <a className={KELAS_TAUTAN_UNDUH} href={urlEksporSimamad('xlsx', hanyaResmi)}>
              Unduh XLSX
            </a>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ekspor geospasial GeoPackage</CardTitle>
          <CardDescription>
            Layer aset non-SR, pipa, hidran umum, dan batas desa hanya dari unit berstatus
            terverifikasi, beserta tabel metadata layer di dalam berkas. Tanpa titik SR.
            Shapefile tidak disediakan di stack ini; GeoPackage adalah format geospasial
            ekspornya dan dapat dibuka di QGIS.
            {bolehEksporGeo
              ? ' Akun KPSPAM terbatas unit tugasnya.'
              : ' Peran Anda tidak punya akses ekspor geospasial.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {bolehEksporGeo ? (
            <a className={KELAS_TAUTAN_UNDUH} href={URL_EKSPOR_GEOPACKAGE}>
              Unduh GeoPackage layer terverifikasi
            </a>
          ) : (
            <p className="text-sm text-muted-foreground">
              Ekspor GeoPackage untuk editor, admin, dan pengelola KPSPAM (unit tugasnya).
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>API publik dan layanan geospasial standar</CardTitle>
          <CardDescription>
            Tanpa login dan dibatasi laju per IP. Hanya data terverifikasi; WMS GetMap (gambar
            peta) tidak disediakan, layanan fiturnya OGC API Features dan WFS GetFeature
            keluaran GeoJSON.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3">
            {TAUTAN_LAYANAN_PUBLIK.map((tautan) => (
              <li key={tautan.href} className="grid gap-0.5">
                <a
                  className="text-sm font-medium text-[#b8431f] underline-offset-2 hover:underline"
                  href={tautan.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {tautan.judul}
                </a>
                <span className="text-xs text-muted-foreground">{tautan.keterangan}</span>
                <code className="text-xs text-muted-foreground">{tautan.href}</code>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Metadata per layer</CardTitle>
          <CardDescription>
            Sumber, tanggal pemutakhiran, penanggung jawab, lisensi, dan atribusi setiap layer
            publik dan ekspor. Metadata layer publik dapat dibaca tanpa login; perubahan hanya
            oleh admin.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {metadata.isPending ? (
            <p className="text-sm text-muted-foreground">Memuat metadata…</p>
          ) : metadata.isError ? (
            <p className="text-sm text-red-700">{(metadata.error as Error).message}</p>
          ) : (
            <div className="grid gap-4">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Layer</th>
                      <th className="px-3 py-2 font-medium">Akses</th>
                      <th className="px-3 py-2 font-medium">Sumber</th>
                      <th className="px-3 py-2 font-medium">Penanggung jawab</th>
                      <th className="px-3 py-2 font-medium">Lisensi</th>
                      <th className="px-3 py-2 font-medium">Diperbarui</th>
                    </tr>
                  </thead>
                  <tbody>
                    {daftar.map((m) => (
                      <tr key={m.kode} className="border-t border-border align-top">
                        <td className="px-3 py-2">
                          <span className="font-medium">{m.judul}</span>
                          <br />
                          <code className="text-xs text-muted-foreground">{m.kode}</code>
                        </td>
                        <td className="px-3 py-2">{labelPublik(m)}</td>
                        <td className="px-3 py-2">{m.sumber}</td>
                        <td className="px-3 py-2">{m.penanggung_jawab}</td>
                        <td className="px-3 py-2">{m.lisensi}</td>
                        <td className="px-3 py-2">
                          {m.diperbarui_pada}
                          <br />
                          <span className="text-xs text-muted-foreground">{m.diperbarui_oleh}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {bolehKelolaMetadata && terpilih && isian ? (
                <div className="grid gap-3 border-t border-border pt-4">
                  <h2 className="text-base font-semibold">Ubah metadata (admin)</h2>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Layer</span>
                    <select
                      className={KELAS_INPUT}
                      value={terpilih.kode}
                      onChange={(e) => {
                        const dipilih = daftar.find((m) => m.kode === e.target.value)
                        setKodeDipilih(e.target.value)
                        if (dipilih) setIsian(isianDariMetadata(dipilih))
                        setPesan(null)
                      }}
                    >
                      {daftar.map((m) => (
                        <option key={m.kode} value={m.kode}>
                          {m.judul} ({m.kode})
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <IsianTeks label="Judul" nilai={isian.judul ?? ''} ubah={ubahIsian('judul')} />
                    <IsianTeks
                      label="Keterangan"
                      nilai={isian.keterangan ?? ''}
                      ubah={ubahIsian('keterangan')}
                      keterangan="Boleh kosong."
                    />
                    <IsianTeks label="Sumber" nilai={isian.sumber ?? ''} ubah={ubahIsian('sumber')} />
                    <IsianTeks
                      label="Penanggung jawab"
                      nilai={isian.penanggung_jawab ?? ''}
                      ubah={ubahIsian('penanggung_jawab')}
                    />
                    <IsianTeks label="Lisensi" nilai={isian.lisensi ?? ''} ubah={ubahIsian('lisensi')} />
                    <IsianTeks label="Atribusi" nilai={isian.atribusi ?? ''} ubah={ubahIsian('atribusi')} />
                  </div>
                  {pesan ? <p className="text-sm text-red-700">{pesan}</p> : null}
                  <div>
                    <Button
                      className={KELAS_TOMBOL_UTAMA}
                      disabled={simpan.isPending}
                      onClick={() => simpan.mutate()}
                    >
                      {simpan.isPending ? 'Menyimpan…' : 'Simpan metadata'}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
