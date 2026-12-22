import '../preflight.css'
import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  canExportGeospasial,
  canManagePerumdam,
  canReadKeluaran,
  fetchMe,
  fetchNetworks,
} from '../api'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  fetchAlbum,
  fetchPerumdamInternal,
  fetchProfilInternal,
  hapusPerumdam,
  imporPerumdam,
  pratinjauImporPerumdam,
  type IsianImporPerumdam,
  type PratinjauPerumdam,
} from './keluaranApi'
import {
  formatBilangan,
  formatDesimal,
  namaBerkasAlbum,
  namaBerkasProfil,
  ringkasanPerumdamKosong,
} from './keluaranLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

function IsianTeks({
  label,
  nilai,
  ubah,
  keterangan,
  tipe = 'text',
}: {
  label: string
  nilai: string
  ubah: (v: string) => void
  keterangan?: string
  tipe?: string
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">{label}</span>
      <input
        className={KELAS_INPUT}
        type={tipe}
        value={nilai}
        onChange={(e) => ubah(e.target.value)}
      />
      {keterangan ? <span className="text-xs text-muted-foreground">{keterangan}</span> : null}
    </label>
  )
}

/**
 * Halaman internal Keluaran (KAK tahap 6): profil desa/sistem PDF,
 * album peta A3 per desa/kecamatan, dan layer cakupan Perumdam
 * (impor GeoJSON admin dengan pratinjau validasi, hapus lunak
 * beralasan). Dasbor publik agregat ada di /publik tanpa login.
 * Peta album adalah vektor skematik tanpa basemap raster; titik SR
 * hanya jumlah agregat.
 */
export function KeluaranPage() {
  const queryClient = useQueryClient()
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const user = me.data ?? null
  const bolehBaca = canReadKeluaran(user)
  const bolehAlbum = canExportGeospasial(user)
  const bolehPerumdam = canManagePerumdam(user)

  const networks = useQuery({
    queryKey: ['networks'],
    queryFn: fetchNetworks,
    enabled: bolehBaca,
  })
  const perumdam = useQuery({
    queryKey: ['keluaran-perumdam'],
    queryFn: fetchPerumdamInternal,
    enabled: bolehBaca,
  })

  const [jenisProfil, setJenisProfil] = useState<'desa' | 'sistem'>('desa')
  const [networkId, setNetworkId] = useState('')
  const [desa, setDesa] = useState('')
  const [kecamatan, setKecamatan] = useState('')
  const [cakupanAlbum, setCakupanAlbum] = useState<'desa' | 'kecamatan'>('desa')
  const [sibuk, setSibuk] = useState<string | null>(null)
  const [pesan, setPesan] = useState<string | null>(null)
  const [galat, setGalat] = useState<string | null>(null)

  const [sumber, setSumber] = useState('')
  const [tanggalData, setTanggalData] = useState('')
  const [catatan, setCatatan] = useState('')
  const [geojson, setGeojson] = useState<unknown>(null)
  const [namaBerkas, setNamaBerkas] = useState('')
  const [pratinjau, setPratinjau] = useState<PratinjauPerumdam | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})

  const units = (networks.data ?? []).filter((n) => n.unit_spam_id !== null)

  async function jalankan(kunci: string, aksi: () => Promise<string>) {
    setSibuk(kunci)
    setGalat(null)
    setPesan(null)
    try {
      setPesan(await aksi())
    } catch (e) {
      setGalat(e instanceof Error ? e.message : 'Tindakan gagal')
    } finally {
      setSibuk(null)
    }
  }

  function isianImpor(): IsianImporPerumdam {
    if (geojson === null) throw new Error('Pilih berkas GeoJSON cakupan terlebih dahulu')
    return {
      sumber,
      tanggal_data: tanggalData,
      catatan: catatan.trim() ? catatan : null,
      geojson,
    }
  }

  const mutasiHapus = useMutation({
    mutationFn: ({ id, alasan }: { id: number; alasan: string }) => hapusPerumdam(id, alasan),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['keluaran-perumdam'] }),
  })

  if (me.isPending) return <p className="p-4 text-sm text-muted-foreground">Memuat…</p>
  if (!bolehBaca) {
    return (
      <div className="grid gap-4 p-4">
        <h1 className="text-xl font-semibold">Keluaran</h1>
        <p className="text-sm text-muted-foreground">
          Peran ini tidak punya akses keluaran internal. Dasbor publik agregat tersedia tanpa
          login di <a className="underline" href="/publik">/publik</a>.
        </p>
      </div>
    )
  }

  return (
    <div className="grid gap-4 p-4">
      <div className="grid gap-2">
        <h1 className="text-xl font-semibold">Keluaran</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Profil desa/sistem PDF, album peta A3 per desa/kecamatan, dan layer cakupan layanan
          Perumdam. Album dan unduhan peta adalah peta vektor skematik dari geometri data
          terverifikasi tanpa basemap raster; titik SR hanya jumlah agregat dan nama pelanggan
          tidak pernah ikut. Dasbor publik agregat tanpa login ada di{' '}
          <a className="underline" href="/publik">
            /publik
          </a>
          ; unduh peta PDF/PNG tampilan saat ini ada di halaman Peta.
        </p>
        {pesan && (
          <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
            {pesan}
          </p>
        )}
        {galat && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm">
            {galat}
          </p>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profil desa / sistem (PDF A4)</CardTitle>
          <CardDescription>
            Profil internal memuat sistem dalam cakupan akun dengan status verifikasi tertulis
            per sistem, kinerja, keberfungsian, dan neraca ringkas bila datanya cukup. Profil
            publik hanya agregat terverifikasi dan diunduh dari dasbor publik.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jenis profil</span>
              <select
                className={KELAS_INPUT}
                value={jenisProfil}
                onChange={(e) => setJenisProfil(e.target.value as 'desa' | 'sistem')}
              >
                <option value="desa">Per desa</option>
                <option value="sistem">Per sistem</option>
              </select>
            </label>
            {jenisProfil === 'sistem' ? (
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Sistem</span>
                <select
                  className={KELAS_INPUT}
                  value={networkId}
                  onChange={(e) => setNetworkId(e.target.value)}
                >
                  <option value="">Pilih sistem…</option>
                  {units.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.nama}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <>
                <IsianTeks label="Desa" nilai={desa} ubah={setDesa} />
                <IsianTeks
                  label="Kecamatan"
                  nilai={kecamatan}
                  ubah={setKecamatan}
                  keterangan="Kosongkan bila nama desa unik; isi untuk membedakan desa senama."
                />
              </>
            )}
          </div>
          <div>
            <Button
              className={KELAS_TOMBOL_UTAMA}
              disabled={sibuk !== null}
              onClick={() =>
                jalankan('profil', async () => {
                  const profil = await fetchProfilInternal(
                    jenisProfil === 'sistem'
                      ? { jenis: 'sistem', networkId: Number(networkId) }
                      : {
                          jenis: 'desa',
                          desa: desa.trim(),
                          kecamatan: kecamatan.trim() || undefined,
                        },
                  )
                  const { buatPdfProfil } = await import('./pdfKeluaran')
                  buatPdfProfil(profil).save(namaBerkasProfil(profil))
                  return profil.jumlah_sistem === 0
                    ? 'Profil diunduh; belum ada sistem tercatat untuk pilihan ini, jadi dokumen menyatakan kosong secara jujur.'
                    : `Profil ${profil.judul} diunduh (${profil.jumlah_sistem} sistem).`
                })
              }
            >
              {sibuk === 'profil' ? 'Menyiapkan…' : 'Unduh profil PDF'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Album peta A3 per desa / kecamatan</CardTitle>
          <CardDescription>
            Peta vektor skematik batas desa, aset non-SR, pipa, dan hidran umum dari data
            terverifikasi, plus ringkasan tabel dan layer Perumdam. Tanpa basemap raster;
            keterbatasan tertulis di dokumen.
            {!bolehAlbum &&
              ' Peran bendahara dapat membaca profil tetapi tidak mengunduh album geospasial.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Cakupan album</span>
              <select
                className={KELAS_INPUT}
                value={cakupanAlbum}
                onChange={(e) => setCakupanAlbum(e.target.value as 'desa' | 'kecamatan')}
              >
                <option value="desa">Per desa</option>
                <option value="kecamatan">Per kecamatan</option>
              </select>
            </label>
            {cakupanAlbum === 'desa' && <IsianTeks label="Desa" nilai={desa} ubah={setDesa} />}
            <IsianTeks label="Kecamatan" nilai={kecamatan} ubah={setKecamatan} />
          </div>
          <div>
            <Button
              className={KELAS_TOMBOL_UTAMA}
              disabled={sibuk !== null || !bolehAlbum}
              onClick={() =>
                jalankan('album', async () => {
                  const album = await fetchAlbum({
                    cakupan: cakupanAlbum,
                    desa: cakupanAlbum === 'desa' ? desa.trim() : undefined,
                    kecamatan: kecamatan.trim() || undefined,
                  })
                  const { buatPdfAlbum } = await import('./pdfKeluaran')
                  buatPdfAlbum(album).save(namaBerkasAlbum(album.judul))
                  return album.jumlah_sistem_terverifikasi === 0
                    ? 'Album diunduh; belum ada sistem terverifikasi pada cakupan ini, jadi peta menyatakan kosong secara jujur.'
                    : `Album ${album.judul} diunduh (${album.jumlah_fitur} fitur).`
                })
              }
            >
              {sibuk === 'album' ? 'Menyiapkan…' : 'Unduh album A3 PDF'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Layer cakupan layanan Perumdam</CardTitle>
          <CardDescription>
            Wilayah layanan Perumdam diimpor admin sebagai GeoJSON Polygon/MultiPolygon dengan
            nama wilayah pada properties (nama_wilayah atau nama), sumber, dan tanggal data.
            Layer tampil di peta dan ringkasannya di dasbor publik agregat. Kosong sampai
            admin mengimpor data sebenarnya.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          {perumdam.isPending && (
            <p className="text-sm text-muted-foreground">Memuat cakupan Perumdam…</p>
          )}
          {perumdam.isError && (
            <p className="text-sm text-muted-foreground">Cakupan Perumdam gagal dimuat.</p>
          )}
          {perumdam.data && ringkasanPerumdamKosong(perumdam.data.ringkasan) && (
            <p className="text-sm text-muted-foreground">
              Belum ada wilayah cakupan Perumdam yang diimpor.
            </p>
          )}
          {perumdam.data && !ringkasanPerumdamKosong(perumdam.data.ringkasan) && (
            <p className="text-sm">
              {formatBilangan(perumdam.data.ringkasan.jumlah_wilayah)} wilayah aktif, total
              luas pendekatan {formatDesimal(perumdam.data.ringkasan.total_luas_km2)} km².
            </p>
          )}

          {perumdam.data && perumdam.data.daftar.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="text-left text-xs tracking-wide text-muted-foreground uppercase">
                    <th className="px-3 py-2">Wilayah</th>
                    <th className="px-3 py-2 text-right">Luas pendekatan (km²)</th>
                    <th className="px-3 py-2">Sumber</th>
                    <th className="px-3 py-2">Tanggal data</th>
                    <th className="px-3 py-2">Diunggah</th>
                    {bolehPerumdam && <th className="px-3 py-2">Hapus lunak</th>}
                  </tr>
                </thead>
                <tbody>
                  {perumdam.data.daftar.map((baris) => (
                    <tr key={baris.id} className="border-t border-border">
                      <td className="px-3 py-2 font-medium">{baris.nama_wilayah}</td>
                      <td className="px-3 py-2 text-right">{formatDesimal(baris.luas_km2)}</td>
                      <td className="px-3 py-2">{baris.sumber}</td>
                      <td className="px-3 py-2">{baris.tanggal_data}</td>
                      <td className="px-3 py-2">
                        {baris.diunggah_oleh}, {baris.diunggah_pada}
                      </td>
                      {bolehPerumdam && (
                        <td className="px-3 py-2">
                          <div className="flex gap-2">
                            <input
                              className={KELAS_INPUT}
                              placeholder="Alasan hapus"
                              value={alasanHapus[baris.id] ?? ''}
                              onChange={(e) =>
                                setAlasanHapus((sebelum) => ({
                                  ...sebelum,
                                  [baris.id]: e.target.value,
                                }))
                              }
                            />
                            <Button
                              variant="outline"
                              className="min-h-11"
                              disabled={
                                mutasiHapus.isPending ||
                                !(alasanHapus[baris.id] ?? '').trim()
                              }
                              onClick={() =>
                                mutasiHapus.mutate(
                                  { id: baris.id, alasan: alasanHapus[baris.id].trim() },
                                  {
                                    onSuccess: () =>
                                      setPesan(
                                        `Wilayah ${baris.nama_wilayah} dihapus lunak dan tidak lagi tampil di peta/dasbor.`,
                                      ),
                                    onError: (e) =>
                                      setGalat(
                                        e instanceof Error ? e.message : 'Hapus gagal',
                                      ),
                                  },
                                )
                              }
                            >
                              Hapus
                            </Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {bolehPerumdam ? (
            <div className="grid gap-3 border-t border-border pt-4">
              <h3 className="font-medium">Impor GeoJSON cakupan (admin)</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <IsianTeks
                  label="Sumber data"
                  nilai={sumber}
                  ubah={setSumber}
                  keterangan="Mis. Perumdam Tirtawening, peta cakupan layanan."
                />
                <IsianTeks
                  label="Tanggal data"
                  nilai={tanggalData}
                  ubah={setTanggalData}
                  tipe="date"
                />
                <IsianTeks label="Catatan" nilai={catatan} ubah={setCatatan} />
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Berkas GeoJSON</span>
                  <input
                    className={KELAS_INPUT + ' content-center'}
                    type="file"
                    accept=".geojson,.json,application/geo+json,application/json"
                    onChange={async (e) => {
                      const berkas = e.target.files?.[0]
                      setPratinjau(null)
                      if (!berkas) return
                      setNamaBerkas(berkas.name)
                      try {
                        setGeojson(JSON.parse(await berkas.text()) as unknown)
                        setGalat(null)
                      } catch {
                        setGeojson(null)
                        setGalat('Berkas bukan JSON yang valid')
                      }
                    }}
                  />
                  <span className="text-xs text-muted-foreground">
                    {namaBerkas
                      ? `Terpilih: ${namaBerkas}. `
                      : ''}
                    FeatureCollection Polygon/MultiPolygon, maks 500 fitur dan 5 MB. Nama
                    wilayah dari properties.nama_wilayah atau properties.nama.
                  </span>
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={sibuk !== null}
                  onClick={() =>
                    jalankan('pratinjau', async () => {
                      const hasil = await pratinjauImporPerumdam(isianImpor())
                      setPratinjau(hasil)
                      return `Pratinjau valid: ${hasil.jumlah_fitur} fitur, ${formatBilangan(hasil.jumlah_titik)} titik sudut, total luas pendekatan ${formatDesimal(hasil.total_luas_km2)} km². Belum disimpan.`
                    })
                  }
                >
                  {sibuk === 'pratinjau' ? 'Memvalidasi…' : 'Pratinjau validasi'}
                </Button>
                <Button
                  className={KELAS_TOMBOL_UTAMA}
                  disabled={sibuk !== null || pratinjau === null}
                  onClick={() =>
                    jalankan('impor', async () => {
                      const hasil = await imporPerumdam(isianImpor())
                      setPratinjau(null)
                      await queryClient.invalidateQueries({
                        queryKey: ['keluaran-perumdam'],
                      })
                      return `${hasil.tersimpan.length} wilayah cakupan Perumdam tersimpan dan tampil sebagai layer peta.`
                    })
                  }
                >
                  {sibuk === 'impor' ? 'Menyimpan…' : 'Simpan impor'}
                </Button>
              </div>
              {pratinjau && (
                <div className="rounded-lg border border-border p-3 text-sm">
                  <p className="font-medium">
                    {pratinjau.jumlah_fitur} wilayah: {pratinjau.nama_wilayah.join(', ')}
                  </p>
                  {pratinjau.peringatan.map((p) => (
                    <p key={p} className="text-muted-foreground">
                      Peringatan: {p}
                    </p>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Impor dan hapus cakupan Perumdam hanya admin.
            </p>
          )}

          {perumdam.data && perumdam.data.riwayat.length > 0 && (
            <div className="grid gap-2 border-t border-border pt-4">
              <h3 className="font-medium">Riwayat unggah</h3>
              <ul className="grid gap-1 text-sm text-muted-foreground">
                {perumdam.data.riwayat.map((r) => (
                  <li key={r.id}>
                    {r.diunggah_pada} — {r.jumlah_fitur} fitur dari {r.sumber} (tanggal data{' '}
                    {r.tanggal_data}), diunggah {r.diunggah_oleh}.
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
