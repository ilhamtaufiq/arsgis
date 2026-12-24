import '../preflight.css'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  fetchAgregatPublik,
  fetchPerumdamPublik,
  fetchProfilPublik,
  type RekapPublik,
} from './keluaranApi'
import {
  LABEL_KEBERFUNGSIAN,
  agregatPublikKosong,
  formatBilangan,
  formatDesimal,
  namaBerkasProfil,
  ringkasanPerumdamKosong,
} from './keluaranLogika'

const KELAS_TOMBOL =
  'min-h-11 rounded-lg border border-[#d8cfc0] bg-white px-4 text-sm font-medium text-[#1f1b16] hover:bg-[#f3ede1] disabled:opacity-60'

function BarisRekap({ label, rekap }: { label: string; rekap: RekapPublik }) {
  return (
    <tr className="border-t border-[#e5ddd0]">
      <td className="px-3 py-2 font-medium">{label}</td>
      <td className="px-3 py-2 text-right">{formatBilangan(rekap.jumlah_sistem)}</td>
      <td className="px-3 py-2 text-right">
        {formatBilangan(rekap.sr_mengalir)} / {formatBilangan(rekap.sr_terpasang)}
      </td>
      <td className="px-3 py-2 text-right">{formatBilangan(rekap.jiwa_terlayani)}</td>
      <td className="px-3 py-2 text-right">
        {rekap.berfungsi_baik} / {rekap.berfungsi_sebagian} / {rekap.tidak_berfungsi} /{' '}
        {rekap.keberfungsian_belum_dinilai}
      </td>
    </tr>
  )
}

function KepalaTabel({ kolomPertama }: { kolomPertama: string }) {
  return (
    <thead>
      <tr className="text-left text-xs tracking-wide text-[#6e665c] uppercase">
        <th className="px-3 py-2">{kolomPertama}</th>
        <th className="px-3 py-2 text-right">Sistem</th>
        <th className="px-3 py-2 text-right">SR mengalir / terpasang</th>
        <th className="px-3 py-2 text-right">Jiwa terlayani</th>
        <th className="px-3 py-2 text-right">Baik / sebagian / tidak / belum dinilai</th>
      </tr>
    </thead>
  )
}

/**
 * Dasbor publik agregat (KAK tahap 6) di rute terpisah /publik, tanpa
 * login. Hanya data terverifikasi dari API publik tahap 5; tanpa titik
 * SR, nama pelanggan, nomor HP, dan nama pengurus. Landing tidak
 * diubah dan tetap tanpa angka. Data kosong ditampilkan jujur.
 */
export function PublikPage() {
  const agregat = useQuery({ queryKey: ['publik-agregat'], queryFn: fetchAgregatPublik })
  const perumdam = useQuery({ queryKey: ['publik-perumdam'], queryFn: fetchPerumdamPublik })
  const [mengunduh, setMengunduh] = useState<string | null>(null)
  const [galatUnduh, setGalatUnduh] = useState<string | null>(null)

  async function unduhProfil(
    kunci: string,
    pilihan: Parameters<typeof fetchProfilPublik>[0],
  ) {
    setMengunduh(kunci)
    setGalatUnduh(null)
    try {
      const profil = await fetchProfilPublik(pilihan)
      const { buatPdfProfil } = await import('./pdfKeluaran')
      buatPdfProfil(profil).save(namaBerkasProfil(profil))
    } catch (e) {
      setGalatUnduh(e instanceof Error ? e.message : 'Profil gagal diunduh')
    } finally {
      setMengunduh(null)
    }
  }

  const data = agregat.data
  const kosong = data ? agregatPublikKosong(data) : false

  return (
    <div className="min-h-screen bg-[#faf7f0] text-[#1f1b16]">
      <header className="border-b border-[#e5ddd0]">
        <div className="mx-auto grid max-w-6xl gap-3 px-4 py-8 sm:px-6">
          <p className="text-xs font-bold tracking-[0.18em] text-[#b8431f] uppercase">
            arsgis — arumanis Geographic Information System
          </p>
          <h1 className="max-w-3xl text-3xl font-semibold text-balance sm:text-4xl">
            Air minum perdesaan Kabupaten Cianjur, dalam agregat terverifikasi
          </h1>
          <p className="max-w-3xl text-sm leading-6 text-[#5c554b]">
            Halaman publik ini merangkum sistem penyediaan air minum perdesaan yang datanya
            sudah melewati verifikasi berjenjang sampai Dinas. Angka adalah agregat per
            kabupaten, kecamatan, desa, dan sistem. Titik sambungan rumah, nama pelanggan,
            nomor telepon, dan nama pengurus tidak ditampilkan.
          </p>
          <nav className="flex flex-wrap gap-2 text-sm">
            <a className={KELAS_TOMBOL + ' content-center'} href="/">
              Beranda arsgis
            </a>
            <a className={KELAS_TOMBOL + ' content-center'} href="/masuk">
              Masuk untuk pengelola data
            </a>
          </nav>
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-8 px-4 py-8 sm:px-6">
        {agregat.isPending && <p className="text-sm text-[#6e665c]">Memuat agregat publik…</p>}
        {agregat.isError && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
            Agregat publik gagal dimuat. Coba muat ulang halaman ini.
          </p>
        )}
        {galatUnduh && (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm">
            {galatUnduh}
          </p>
        )}

        {data && kosong && (
          <section className="rounded-xl border border-[#e5ddd0] bg-white p-6">
            <h2 className="text-xl font-semibold">Belum ada data terverifikasi</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-[#5c554b]">
              Belum ada sistem SPAM perdesaan yang datanya berstatus terverifikasi, jadi
              belum ada angka yang dapat ditampilkan di sini. Halaman ini tidak memuat angka
              contoh. Sistem yang datanya masih draf, diajukan, atau perlu perbaikan tidak
              masuk agregat publik
              {data.jumlah_sistem_belum_terverifikasi > 0
                ? ` (${formatBilangan(data.jumlah_sistem_belum_terverifikasi)} sistem belum terverifikasi)`
                : ''}
              .
            </p>
          </section>
        )}

        {data && !kosong && (
          <>
            <section aria-label="Ringkasan kabupaten" className="grid gap-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ['Sistem terverifikasi', formatBilangan(data.kabupaten.jumlah_sistem)],
                  [
                    'SR mengalir / terpasang',
                    `${formatBilangan(data.kabupaten.sr_mengalir)} / ${formatBilangan(data.kabupaten.sr_terpasang)}`,
                  ],
                  ['Jiwa terlayani tercatat', formatBilangan(data.kabupaten.jiwa_terlayani)],
                  [
                    'Sistem belum terverifikasi',
                    formatBilangan(data.jumlah_sistem_belum_terverifikasi),
                  ],
                ].map(([label, nilai]) => (
                  <article
                    key={label}
                    className="rounded-xl border border-[#e5ddd0] bg-white p-5"
                  >
                    <p className="text-xs tracking-wide text-[#6e665c] uppercase">{label}</p>
                    <p className="mt-2 text-3xl font-semibold">{nilai}</p>
                  </article>
                ))}
              </div>
              {(data.kabupaten.sistem_tanpa_data_sr > 0 ||
                data.kabupaten.sistem_tanpa_data_jiwa > 0) && (
                <p className="text-sm text-[#5c554b]">
                  Sebagian sistem terverifikasi belum mengisi data SR (
                  {formatBilangan(data.kabupaten.sistem_tanpa_data_sr)} sistem) atau jiwa
                  terlayani ({formatBilangan(data.kabupaten.sistem_tanpa_data_jiwa)} sistem);
                  total di atas hanya menjumlahkan yang tercatat.
                </p>
              )}
            </section>

            <section className="grid gap-3">
              <h2 className="text-xl font-semibold">Per kecamatan</h2>
              <div className="overflow-x-auto rounded-xl border border-[#e5ddd0] bg-white">
                <table className="w-full min-w-[640px] text-sm">
                  <KepalaTabel kolomPertama="Kecamatan" />
                  <tbody>
                    {data.per_kecamatan.map((baris) => (
                      <BarisRekap key={baris.kecamatan} label={baris.kecamatan} rekap={baris.rekap} />
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="grid gap-3">
              <h2 className="text-xl font-semibold">Per desa</h2>
              <div className="overflow-x-auto rounded-xl border border-[#e5ddd0] bg-white">
                <table className="w-full min-w-[760px] text-sm">
                  <KepalaTabel kolomPertama="Desa" />
                  <tbody>
                    {data.per_desa.map((baris) => (
                      <tr
                        key={`${baris.kecamatan}-${baris.desa}`}
                        className="border-t border-[#e5ddd0]"
                      >
                        <td className="px-3 py-2">
                          <span className="font-medium">{baris.desa}</span>
                          <span className="block text-xs text-[#6e665c]">
                            Kecamatan {baris.kecamatan}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatBilangan(baris.rekap.jumlah_sistem)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatBilangan(baris.rekap.sr_mengalir)} /{' '}
                          {formatBilangan(baris.rekap.sr_terpasang)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatBilangan(baris.rekap.jiwa_terlayani)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            className={KELAS_TOMBOL}
                            disabled={mengunduh !== null}
                            onClick={() =>
                              unduhProfil(`desa-${baris.kecamatan}-${baris.desa}`, {
                                jenis: 'desa',
                                desa: baris.desa,
                                kecamatan: baris.kecamatan,
                              })
                            }
                          >
                            {mengunduh === `desa-${baris.kecamatan}-${baris.desa}`
                              ? 'Menyiapkan…'
                              : 'Profil desa PDF'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="grid gap-3">
              <h2 className="text-xl font-semibold">Per sistem</h2>
              <div className="overflow-x-auto rounded-xl border border-[#e5ddd0] bg-white">
                <table className="w-full min-w-[760px] text-sm">
                  <thead>
                    <tr className="text-left text-xs tracking-wide text-[#6e665c] uppercase">
                      <th className="px-3 py-2">Sistem</th>
                      <th className="px-3 py-2">Desa / kecamatan</th>
                      <th className="px-3 py-2 text-right">SR mengalir / terpasang</th>
                      <th className="px-3 py-2 text-right">Jiwa terlayani</th>
                      <th className="px-3 py-2">Keberfungsian</th>
                      <th className="px-3 py-2 text-right">Profil</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.per_sistem.map((sistem) => (
                      <tr key={sistem.network_id} className="border-t border-[#e5ddd0]">
                        <td className="px-3 py-2 font-medium">{sistem.nama_sistem}</td>
                        <td className="px-3 py-2">
                          {sistem.desa ?? 'belum tercatat'} /{' '}
                          {sistem.kecamatan ?? 'belum tercatat'}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatBilangan(sistem.sr_mengalir)} /{' '}
                          {formatBilangan(sistem.sr_terpasang)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {formatBilangan(sistem.jiwa_terlayani)}
                        </td>
                        <td className="px-3 py-2">
                          {LABEL_KEBERFUNGSIAN[sistem.status_keberfungsian] ??
                            sistem.status_keberfungsian}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            className={KELAS_TOMBOL}
                            disabled={mengunduh !== null}
                            onClick={() =>
                              unduhProfil(`sistem-${sistem.network_id}`, {
                                jenis: 'sistem',
                                networkId: sistem.network_id,
                              })
                            }
                          >
                            {mengunduh === `sistem-${sistem.network_id}`
                              ? 'Menyiapkan…'
                              : 'PDF'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        <section className="grid gap-3 rounded-xl border border-[#e5ddd0] bg-white p-6">
          <h2 className="text-xl font-semibold">Cakupan layanan Perumdam</h2>
          {perumdam.isPending && <p className="text-sm text-[#6e665c]">Memuat cakupan…</p>}
          {perumdam.isError && (
            <p className="text-sm text-[#5c554b]">Ringkasan cakupan Perumdam gagal dimuat.</p>
          )}
          {perumdam.data && ringkasanPerumdamKosong(perumdam.data.ringkasan) && (
            <p className="max-w-3xl text-sm leading-6 text-[#5c554b]">
              Belum ada layer cakupan layanan Perumdam yang diimpor admin. Bagian ini kosong
              sampai data cakupan sebenarnya tersedia; tidak ada wilayah contoh yang
              ditampilkan.
            </p>
          )}
          {perumdam.data && !ringkasanPerumdamKosong(perumdam.data.ringkasan) && (
            <p className="max-w-3xl text-sm leading-6 text-[#5c554b]">
              {formatBilangan(perumdam.data.ringkasan.jumlah_wilayah)} wilayah cakupan
              tercatat, total luas pendekatan{' '}
              {formatDesimal(perumdam.data.ringkasan.total_luas_km2)} km²
              {perumdam.data.ringkasan.sumber_terakhir
                ? `, sumber terakhir ${perumdam.data.ringkasan.sumber_terakhir}`
                : ''}
              {perumdam.data.ringkasan.tanggal_data_terakhir
                ? `, tanggal data ${perumdam.data.ringkasan.tanggal_data_terakhir}`
                : ''}
              . Luas adalah pendekatan dari geometri impor, bukan pengukuran resmi. Layer
              wilayahnya tampil di peta internal sebagai layer data Cakupan Perumdam.
            </p>
          )}
        </section>

        <footer className="border-t border-[#e5ddd0] pt-6 text-sm leading-6 text-[#5c554b]">
          <p>
            Data mengikuti kewenangan instansi terkait; kode arsgis berlisensi MIT. Permintaan
            data resmi melalui PPID dan Open Data Kabupaten Cianjur. Agregat mesin-terbaca
            tersedia di <code>/api/v1/publik/agregat</code> dan layer terverifikasi melalui
            OGC API Features serta WFS.
          </p>
        </footer>
      </main>
    </div>
  )
}
