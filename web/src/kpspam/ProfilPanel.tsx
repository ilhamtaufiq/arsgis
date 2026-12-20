import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { StatusState } from '@/components/shared/StatusState'
import { formatAngka, formatRupiah } from '../format'
import { formatRp, LABEL_GOLONGAN, parseRupiahInput } from './keuanganLogika'
import {
  fetchProfil,
  hapusAlokasiOp,
  hapusDokumenKelembagaan,
  hapusSdm,
  simpanDokumenKhusus,
  simpanProfil,
  simpanRpam,
  tambahAlokasiOp,
  tambahSdm,
  ubahAlokasiOp,
  ubahSdm,
  unggahDokumenKelembagaan,
  unggahDokumenKhusus,
  urlUnduhBerkas,
  type AlokasiOp,
  type DokumenKhusus,
  type ProfilUnit,
  type Sdm,
} from './profilApi'
import {
  angkaAtauNull,
  daftarKecamatan,
  desaPerKecamatan,
  galatBerkasDokumen,
  galatDokumenKhusus,
  kecamatanDariDesa,
  LABEL_DOKUMEN_KHUSUS,
  LABEL_JENIS_PENGELOLA,
  LABEL_KONDISI_KINERJA,
  LABEL_PENDAMPING_RPAM,
  LABEL_SUMBER_DANA_OP,
  membentukSiklusSdm,
  rupiahAtauBelumDiisi,
  totalAlokasiPerTahun,
  urutPohonSdm,
} from './profilLogika'

const KELAS_INPUT =
  'min-h-11 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-[#b8431f]/40 disabled:opacity-60'
const KELAS_TOMBOL_UTAMA = 'min-h-11 bg-[#b8431f] text-white hover:bg-[#9c3818]'

type Bagian = 'edit' | 'dokumen' | 'rpam' | 'alokasi' | 'sdm'
const DAFTAR_BAGIAN: { id: Bagian; label: string }[] = [
  { id: 'edit', label: 'Edit Profil' },
  { id: 'dokumen', label: 'Dokumen' },
  { id: 'rpam', label: 'RPAM & Audit RPAM' },
  { id: 'alokasi', label: 'Alokasi Biaya OP' },
  { id: 'sdm', label: 'Informasi SDM' },
]

/**
 * Tab Profil KPSPAM satu unit: Edit Profil, Dokumen, RPAM & Audit RPAM,
 * Alokasi Biaya OP, dan Informasi SDM. `bolehKelola` false untuk editor
 * (baca-saja semua unit); backend menolak perubahan editor juga. Bendahara,
 * viewer, dan kepala desa tidak melihat tab ini.
 */
export function ProfilPanel({
  unitId,
  namaUnit,
  bolehKelola,
  onBukaKeuangan,
}: {
  unitId: number
  namaUnit: string
  bolehKelola: boolean
  onBukaKeuangan: () => void
}) {
  const [bagian, setBagian] = useState<Bagian>('edit')
  const queryClient = useQueryClient()
  const profil = useQuery({
    queryKey: ['profil', unitId],
    queryFn: () => fetchProfil(unitId),
  })
  const segarkan = () => {
    void queryClient.invalidateQueries({ queryKey: ['profil', unitId] })
    void queryClient.invalidateQueries({ queryKey: ['profil-ringkas', unitId] })
  }
  const data = profil.data

  return (
    <section aria-label="Profil KPSPAM" className="grid gap-4">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Profil {namaUnit}</h2>
        <p className="text-sm text-muted-foreground">
          {bolehKelola
            ? 'Pengaturan profil pengelola, dokumen, RPAM, alokasi biaya OP, dan SDM unit ini.'
            : 'Baca-saja untuk editor; perubahan dilakukan pengelola KPSPAM unit atau admin.'}
        </p>
      </div>

      {profil.isPending && <StatusState tipe="memuat" judul="Memuat profil KPSPAM" />}
      {profil.isError && (
        <StatusState
          tipe="gagal"
          judul="Profil KPSPAM gagal dimuat"
          deskripsi={(profil.error as Error).message}
          aksi={
            <Button variant="outline" className="min-h-11" onClick={() => profil.refetch()} disabled={profil.isFetching}>
              {profil.isFetching ? 'Memuat…' : 'Coba lagi'}
            </Button>
          }
        />
      )}

      {data && (
        <>
          <KartuKelengkapan data={data} />
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Bagian profil">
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

          {bagian === 'edit' && (
            <BagianEditProfil
              key={`${unitId}-${data.profil?.diperbarui_pada ?? 'kosong'}`}
              unitId={unitId}
              data={data}
              bolehKelola={bolehKelola}
              segarkan={segarkan}
              onBukaKeuangan={onBukaKeuangan}
            />
          )}
          {bagian === 'dokumen' && (
            <BagianDokumen unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
          )}
          {bagian === 'rpam' && (
            <BagianRpam
              key={`${unitId}-${data.profil?.diperbarui_pada ?? 'kosong'}`}
              unitId={unitId}
              data={data}
              bolehKelola={bolehKelola}
              segarkan={segarkan}
            />
          )}
          {bagian === 'alokasi' && (
            <BagianAlokasi unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
          )}
          {bagian === 'sdm' && (
            <BagianSdm unitId={unitId} data={data} bolehKelola={bolehKelola} segarkan={segarkan} />
          )}
        </>
      )}
    </section>
  )
}

function KartuKelengkapan({ data }: { data: ProfilUnit }) {
  const k = data.kelengkapan
  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Kelengkapan profil {k.persen}%</CardTitle>
        <CardDescription>
          {formatAngka(k.terpenuhi)} dari {formatAngka(k.total)} butir terpenuhi
          {k.belum_lengkap.length > 0 ? `. Belum lengkap: ${k.belum_lengkap.join(', ')}.` : '. Profil lengkap.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 md:px-6">
        <span className="block h-2 overflow-hidden rounded-full bg-muted" aria-hidden="true">
          <span className="block h-full rounded-full bg-[#b8431f]" style={{ width: `${k.persen}%` }} />
        </span>
      </CardContent>
    </Card>
  )
}

function PesanHasil({ sukses, galat }: { sukses: boolean; galat: unknown }) {
  if (galat) return <p className="text-sm text-red-700">{(galat as Error).message}</p>
  if (sukses) return <p className="text-sm text-emerald-700">Tersimpan.</p>
  return null
}

function BagianEditProfil({
  unitId,
  data,
  bolehKelola,
  segarkan,
  onBukaKeuangan,
}: {
  unitId: number
  data: ProfilUnit
  bolehKelola: boolean
  segarkan: () => void
  onBukaKeuangan: () => void
}) {
  const p = data.profil
  const [jenisPengelola, setJenisPengelola] = useState(p?.jenis_pengelola ?? '')
  const [namaPengelola, setNamaPengelola] = useState(
    p?.nama_pengelola ?? data.prefill.nama_pengelola_pokmas ?? '',
  )
  const [kondisiKinerja, setKondisiKinerja] = useState(p?.kondisi_kinerja ?? '')
  const [alamat, setAlamat] = useState(p?.alamat ?? '')
  const [kabupaten, setKabupaten] = useState(p?.kabupaten ?? 'Cianjur')
  const [desaId, setDesaId] = useState<number | null>(p?.desa_id ?? data.prefill.desa_id)
  const [kecamatan, setKecamatan] = useState(
    p?.kecamatan ?? data.prefill.kecamatan ?? kecamatanDariDesa(data.desa_pilihan, desaId),
  )
  const [penanggungJawab, setPenanggungJawab] = useState(p?.nama_penanggung_jawab ?? '')
  const [email, setEmail] = useState(p?.email ?? '')
  const [handphone, setHandphone] = useState(p?.no_handphone ?? '')
  const [pemilikAset, setPemilikAset] = useState(p?.pemilik_aset ?? '')
  const [tarifLaporan, setTarifLaporan] = useState(
    p?.tarif_laporan_rp_per_m3 ? String(p.tarif_laporan_rp_per_m3) : '',
  )
  const [kebutuhanOp, setKebutuhanOp] = useState(
    p?.kebutuhan_biaya_op_tahunan_rp ? String(p.kebutuhan_biaya_op_tahunan_rp) : '',
  )

  const simpan = useMutation({
    mutationFn: () =>
      simpanProfil(unitId, {
        jenis_pengelola: jenisPengelola || null,
        nama_pengelola: namaPengelola.trim() || null,
        kondisi_kinerja: kondisiKinerja || null,
        alamat: alamat.trim() || null,
        kabupaten: kabupaten.trim() || null,
        desa_id: desaId,
        nama_penanggung_jawab: penanggungJawab.trim() || null,
        email: email.trim() || null,
        no_handphone: handphone.trim() || null,
        pemilik_aset: pemilikAset.trim() || null,
        tarif_laporan_rp_per_m3: parseRupiahInput(tarifLaporan),
        kebutuhan_biaya_op_tahunan_rp: parseRupiahInput(kebutuhanOp),
      }),
    onSuccess: segarkan,
  })

  const desaPilihan = kecamatan ? desaPerKecamatan(data.desa_pilihan, kecamatan) : data.desa_pilihan

  return (
    <div className="grid gap-4">
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Edit Profil</CardTitle>
          <CardDescription>
            Profil pengelola unit ini. Nama pengelola dan desa terisi awal dari data Pokmas dan unit
            hasil sinkron bila profil kosong; menyimpan profil tidak mengubah data sinkron.
            {p ? ` Terakhir diperbarui oleh ${p.diperbarui_oleh} pada ${p.diperbarui_pada}.` : ' Profil belum pernah disimpan.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:px-6">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Jenis pengelola</span>
              <select className={KELAS_INPUT} value={jenisPengelola} disabled={!bolehKelola} onChange={(e) => setJenisPengelola(e.target.value)}>
                <option value="">Belum diisi</option>
                {Object.entries(LABEL_JENIS_PENGELOLA).map(([nilai, label]) => (
                  <option key={nilai} value={nilai}>{label}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Nama pengelola</span>
              <input className={KELAS_INPUT} value={namaPengelola} disabled={!bolehKelola} onChange={(e) => setNamaPengelola(e.target.value)} placeholder="Nama kelompok pengelola" />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Kondisi kinerja</span>
              <select className={KELAS_INPUT} value={kondisiKinerja} disabled={!bolehKelola} onChange={(e) => setKondisiKinerja(e.target.value)}>
                <option value="">Belum diisi</option>
                {Object.entries(LABEL_KONDISI_KINERJA).map(([nilai, label]) => (
                  <option key={nilai} value={nilai}>{label}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Pemilik aset</span>
              <input className={KELAS_INPUT} value={pemilikAset} disabled={!bolehKelola} onChange={(e) => setPemilikAset(e.target.value)} placeholder="Mis. Pemerintah Desa" />
            </label>
          </div>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Alamat</span>
            <input className={KELAS_INPUT} value={alamat} disabled={!bolehKelola} onChange={(e) => setAlamat(e.target.value)} placeholder="Alamat sekretariat pengelola" />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Kabupaten</span>
              <input className={KELAS_INPUT} value={kabupaten} disabled={!bolehKelola} onChange={(e) => setKabupaten(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Kecamatan</span>
              <select
                className={KELAS_INPUT}
                value={kecamatan}
                disabled={!bolehKelola}
                onChange={(e) => {
                  setKecamatan(e.target.value)
                  setDesaId(null)
                }}
              >
                <option value="">Semua kecamatan</option>
                {daftarKecamatan(data.desa_pilihan).map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Desa</span>
              <select
                className={KELAS_INPUT}
                value={desaId === null ? '' : String(desaId)}
                disabled={!bolehKelola}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null
                  setDesaId(id)
                  const kec = kecamatanDariDesa(data.desa_pilihan, id)
                  if (kec) setKecamatan(kec)
                }}
              >
                <option value="">Belum diisi</option>
                {desaPilihan.map((d) => (
                  <option key={d.id} value={d.id}>{d.nama}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Nama penanggung jawab</span>
              <input className={KELAS_INPUT} value={penanggungJawab} disabled={!bolehKelola} onChange={(e) => setPenanggungJawab(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Email</span>
              <input className={KELAS_INPUT} type="email" value={email} disabled={!bolehKelola} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Nomor handphone</span>
              <input className={KELAS_INPUT} type="tel" value={handphone} disabled={!bolehKelola} onChange={(e) => setHandphone(e.target.value)} />
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Tarif laporan (Rp/m³)</span>
              <input className={KELAS_INPUT} inputMode="numeric" value={tarifLaporan} disabled={!bolehKelola} onChange={(e) => setTarifLaporan(e.target.value)} placeholder="Belum diisi" />
              <span className="text-muted-foreground">
                Nilai laporan profil: {rupiahAtauBelumDiisi(p?.tarif_laporan_rp_per_m3)}
                {p?.tarif_laporan_rp_per_m3 ? '/m³' : ''}. Kosong atau 0 berarti belum diisi.
              </span>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Kebutuhan biaya OP per tahun (non BUMN/BUMD)</span>
              <input className={KELAS_INPUT} inputMode="numeric" value={kebutuhanOp} disabled={!bolehKelola} onChange={(e) => setKebutuhanOp(e.target.value)} placeholder="Belum diisi" />
              <span className="text-muted-foreground">
                Kebutuhan operasional dan pemeliharaan setahun: {rupiahAtauBelumDiisi(p?.kebutuhan_biaya_op_tahunan_rp)}.
              </span>
            </label>
          </div>
          {bolehKelola && (
            <div className="flex flex-wrap items-center gap-3">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={() => simpan.mutate()}>
                {simpan.isPending ? 'Menyimpan…' : 'Simpan profil'}
              </Button>
              <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Tarif tagihan aktif (hanya-baca)</CardTitle>
          <CardDescription>
            Tagihan pelanggan dihitung dari pengaturan tarif keuangan per golongan, bukan dari tarif
            laporan profil di atas. Ubah tarif tagihan di tab Keuangan bagian Tarif.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 px-4 md:px-6">
          {data.tarif_aktif.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada tarif keuangan yang berlaku untuk unit ini.</p>
          ) : (
            <ul className="grid gap-2 text-sm">
              {data.tarif_aktif.map((t) => (
                <li key={t.id} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border pb-2 last:border-0 last:pb-0">
                  <span className="font-medium">{LABEL_GOLONGAN[t.golongan_tarif] ?? t.golongan_tarif}</span>
                  <span className="tabular-nums text-muted-foreground">
                    Abonemen {formatRp(t.abonemen_rp)} · blok 1 {formatRp(t.tarif_blok1_rp_per_m3)}/m³ · blok 2 {formatRp(t.tarif_blok2_rp_per_m3)}/m³ · berlaku {t.berlaku_mulai}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <div>
            <Button variant="outline" className="min-h-11" onClick={onBukaKeuangan}>
              Buka tab Keuangan — Tarif
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

function dokumenKhususDari(data: ProfilUnit, jenis: string): DokumenKhusus | undefined {
  return data.dokumen_khusus.find((d) => d.jenis === jenis)
}

function TautanUnduh({ sumber, dokumen }: { sumber: 'khusus' | 'kelembagaan'; dokumen: { id: number; nama_asli: string | null; ukuran_bytes: number | null } }) {
  return (
    <a
      className="inline-flex min-h-11 items-center font-medium text-[#b8431f] underline-offset-2 hover:underline"
      href={urlUnduhBerkas(sumber, dokumen.id)}
    >
      Unduh{dokumen.nama_asli ? ` ${dokumen.nama_asli}` : ' berkas'}
      {dokumen.ukuran_bytes ? ` (${formatAngka(Math.ceil(dokumen.ukuran_bytes / 1024))} KB)` : ''}
    </a>
  )
}

function FormulirDokumenKhusus({
  unitId,
  jenis,
  dokumen,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  jenis: string
  dokumen: DokumenKhusus | undefined
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [ada, setAda] = useState(dokumen?.ada ?? false)
  const [legalitas, setLegalitas] = useState(dokumen?.legalitas ?? '')
  const [periodeAwal, setPeriodeAwal] = useState(dokumen?.periode_awal ? String(dokumen.periode_awal) : '')
  const [periodeAkhir, setPeriodeAkhir] = useState(dokumen?.periode_akhir ? String(dokumen.periode_akhir) : '')
  const [tanggal, setTanggal] = useState(dokumen?.tanggal_dokumen ?? '')
  const [berkas, setBerkas] = useState<File | null>(null)
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const label = LABEL_DOKUMEN_KHUSUS[jenis] ?? jenis

  const simpan = useMutation({
    mutationFn: async () => {
      const isian = {
        ada,
        legalitas: legalitas.trim() || null,
        periode_awal: angkaAtauNull(periodeAwal),
        periode_akhir: angkaAtauNull(periodeAkhir),
        tanggal_dokumen: tanggal || null,
      }
      if (ada && berkas) return unggahDokumenKhusus(unitId, jenis, isian, berkas)
      return simpanDokumenKhusus(unitId, jenis, isian)
    },
    onSuccess: () => {
      setBerkas(null)
      segarkan()
    },
  })

  function kirim() {
    const galat = galatDokumenKhusus(jenis, {
      ada,
      legalitas,
      periodeAwal,
      periodeAkhir,
      tanggalDokumen: tanggal,
      punyaBerkas: dokumen?.punya_berkas ?? false,
      berkasDipilih: berkas !== null,
    })
    if (galat) {
      setGalatLokal(galat)
      return
    }
    if (berkas) {
      const galatBerkas = galatBerkasDokumen(berkas.name, berkas.size)
      if (galatBerkas) {
        setGalatLokal(galatBerkas)
        return
      }
    }
    setGalatLokal(null)
    simpan.mutate()
  }

  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">{label}</CardTitle>
        <CardDescription>
          {dokumen?.ada
            ? `Ada${dokumen.legalitas ? ` — ${dokumen.legalitas}` : ''}. Diperbarui oleh ${dokumen.diperbarui_oleh} pada ${dokumen.diperbarui_pada}.`
            : 'Belum ada dokumen tercatat.'}{' '}
          Berkas PDF, JPG, atau PNG maksimal 10 MiB.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4 md:px-6">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Keberadaan dokumen</span>
          <select
            className={KELAS_INPUT}
            value={ada ? 'ada' : 'tidak'}
            disabled={!bolehKelola}
            onChange={(e) => setAda(e.target.value === 'ada')}
          >
            <option value="tidak">Tidak ada</option>
            <option value="ada">Ada</option>
          </select>
        </label>
        {ada && (
          <>
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Legalitas</span>
              <input className={KELAS_INPUT} value={legalitas} disabled={!bolehKelola} onChange={(e) => setLegalitas(e.target.value)} placeholder="Mis. nomor dan tahun keputusan pengesahan" />
            </label>
            {jenis === 'renbis' && (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Tahun periode awal</span>
                  <input className={KELAS_INPUT} inputMode="numeric" value={periodeAwal} disabled={!bolehKelola} onChange={(e) => setPeriodeAwal(e.target.value)} placeholder="Mis. 2024" />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Tahun periode akhir</span>
                  <input className={KELAS_INPUT} inputMode="numeric" value={periodeAkhir} disabled={!bolehKelola} onChange={(e) => setPeriodeAkhir(e.target.value)} placeholder="Mis. 2028" />
                </label>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Tanggal dokumen</span>
                <input className={KELAS_INPUT} type="date" value={tanggal} disabled={!bolehKelola} onChange={(e) => setTanggal(e.target.value)} />
              </label>
              {bolehKelola && (
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">{dokumen?.punya_berkas ? 'Ganti berkas' : 'Unggah berkas'}</span>
                  <input
                    className={KELAS_INPUT}
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                    onChange={(e) => setBerkas(e.target.files?.[0] ?? null)}
                  />
                </label>
              )}
            </div>
            {dokumen?.punya_berkas && <TautanUnduh sumber="khusus" dokumen={dokumen} />}
          </>
        )}
        {bolehKelola && (
          <div className="flex flex-wrap items-center gap-3">
            <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
              {simpan.isPending ? 'Menyimpan…' : `Simpan ${label}`}
            </Button>
            {galatLokal ? <p className="text-sm text-red-700">{galatLokal}</p> : <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />}
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function BagianDokumen({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: ProfilUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [jenisDokumen, setJenisDokumen] = useState('')
  const [keterangan, setKeterangan] = useState('')
  const [tanggal, setTanggal] = useState('')
  const [berkas, setBerkas] = useState<File | null>(null)
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})

  const tambah = useMutation({
    mutationFn: () =>
      unggahDokumenKelembagaan(
        unitId,
        { jenis_dokumen: jenisDokumen.trim(), keterangan: keterangan.trim() || null, tanggal: tanggal || null },
        berkas!,
      ),
    onSuccess: () => {
      setJenisDokumen('')
      setKeterangan('')
      setTanggal('')
      setBerkas(null)
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusDokumenKelembagaan(id, alasanHapus[id] ?? ''),
    onSuccess: segarkan,
  })

  function kirimTambah() {
    if (jenisDokumen.trim() === '') return setGalatLokal('Jenis dokumen wajib diisi.')
    if (!berkas) return setGalatLokal('Berkas dokumen wajib dipilih.')
    const galat = galatBerkasDokumen(berkas.name, berkas.size)
    if (galat) return setGalatLokal(galat)
    setGalatLokal(null)
    tambah.mutate()
  }

  return (
    <div className="grid gap-4">
      <FormulirDokumenKhusus
        key={`renbis-${dokumenKhususDari(data, 'renbis')?.id ?? 'kosong'}`}
        unitId={unitId}
        jenis="renbis"
        dokumen={dokumenKhususDari(data, 'renbis')}
        bolehKelola={bolehKelola}
        segarkan={segarkan}
      />
      <FormulirDokumenKhusus
        key={`peraturan-${dokumenKhususDari(data, 'peraturan_klasifikasi')?.id ?? 'kosong'}`}
        unitId={unitId}
        jenis="peraturan_klasifikasi"
        dokumen={dokumenKhususDari(data, 'peraturan_klasifikasi')}
        bolehKelola={bolehKelola}
        segarkan={segarkan}
      />

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Dokumen Kelembagaan</CardTitle>
          <CardDescription>
            Dokumen kelembagaan pengelola, misalnya akta, SK pengurus, atau AD/ART. Penghapusan
            lunak beralasan tercatat.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-4 md:px-6">
          {data.dokumen_kelembagaan.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada dokumen kelembagaan.</p>
          ) : (
            <ul className="grid gap-3 text-sm">
              {data.dokumen_kelembagaan.map((d) => (
                <li key={d.id} className="grid gap-1 border-b border-border pb-3 last:border-0 last:pb-0">
                  <span className="font-medium">{d.jenis_dokumen}</span>
                  <span className="text-muted-foreground">
                    {d.tanggal ?? 'Tanggal belum tercatat'}
                    {d.keterangan ? ` · ${d.keterangan}` : ''} · diunggah {d.dibuat_oleh} {d.dibuat_pada}
                  </span>
                  <span className="flex flex-wrap items-center gap-3">
                    <TautanUnduh sumber="kelembagaan" dokumen={d} />
                    {bolehKelola && (
                      <>
                        <input
                          className={`${KELAS_INPUT} max-w-xs`}
                          placeholder="Alasan hapus"
                          value={alasanHapus[d.id] ?? ''}
                          onChange={(e) => setAlasanHapus({ ...alasanHapus, [d.id]: e.target.value })}
                        />
                        <Button
                          variant="outline"
                          className="min-h-11"
                          disabled={hapus.isPending || (alasanHapus[d.id] ?? '').trim() === ''}
                          onClick={() => hapus.mutate(d.id)}
                        >
                          Hapus
                        </Button>
                      </>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <PesanHasil sukses={hapus.isSuccess} galat={hapus.error} />

          {bolehKelola && (
            <div className="grid gap-3 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">Tambah dokumen kelembagaan</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Jenis dokumen</span>
                  <input className={KELAS_INPUT} value={jenisDokumen} onChange={(e) => setJenisDokumen(e.target.value)} placeholder="Mis. SK pengurus" />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Tanggal dokumen</span>
                  <input className={KELAS_INPUT} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
                </label>
              </div>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Keterangan</span>
                <input className={KELAS_INPUT} value={keterangan} onChange={(e) => setKeterangan(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Berkas (PDF, JPG, atau PNG, maksimal 10 MiB)</span>
                <input
                  className={KELAS_INPUT}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                  onChange={(e) => setBerkas(e.target.files?.[0] ?? null)}
                />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button className={KELAS_TOMBOL_UTAMA} disabled={tambah.isPending} onClick={kirimTambah}>
                  {tambah.isPending ? 'Mengunggah…' : 'Unggah dokumen'}
                </Button>
                {galatLokal ? <p className="text-sm text-red-700">{galatLokal}</p> : <PesanHasil sukses={tambah.isSuccess} galat={tambah.error} />}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function FormulirDokumenAudit({
  unitId,
  jenis,
  dokumen,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  jenis: string
  dokumen: DokumenKhusus | undefined
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [tanggal, setTanggal] = useState(dokumen?.tanggal_dokumen ?? '')
  const [berkas, setBerkas] = useState<File | null>(null)
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const label = LABEL_DOKUMEN_KHUSUS[jenis] ?? jenis
  const unggah = useMutation({
    mutationFn: () =>
      unggahDokumenKhusus(
        unitId,
        jenis,
        { ada: true, legalitas: null, periode_awal: null, periode_akhir: null, tanggal_dokumen: tanggal || null },
        berkas!,
      ),
    onSuccess: () => {
      setBerkas(null)
      segarkan()
    },
  })

  return (
    <div className="grid gap-2 border-t border-border pt-3 text-sm">
      <span className="font-medium">{label}</span>
      {dokumen?.punya_berkas ? (
        <TautanUnduh sumber="khusus" dokumen={dokumen} />
      ) : (
        <span className="text-muted-foreground">Belum ada berkas {label.toLowerCase()}.</span>
      )}
      {bolehKelola && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1">
            <span className="font-medium">Tanggal dokumen audit</span>
            <input className={KELAS_INPUT} type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} />
          </label>
          <label className="grid gap-1">
            <span className="font-medium">{dokumen?.punya_berkas ? 'Ganti berkas' : 'Unggah berkas'}</span>
            <input
              className={KELAS_INPUT}
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              onChange={(e) => setBerkas(e.target.files?.[0] ?? null)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              className="min-h-11"
              disabled={unggah.isPending || !berkas}
              onClick={() => {
                if (!berkas) return
                const galat = galatBerkasDokumen(berkas.name, berkas.size)
                if (galat) return setGalatLokal(galat)
                setGalatLokal(null)
                unggah.mutate()
              }}
            >
              {unggah.isPending ? 'Mengunggah…' : `Unggah ${label}`}
            </Button>
            {galatLokal ? <p className="text-red-700">{galatLokal}</p> : <PesanHasil sukses={unggah.isSuccess} galat={unggah.error} />}
          </div>
        </div>
      )}
    </div>
  )
}

function BagianRpam({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: ProfilUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const p = data.profil
  const [pendamping, setPendamping] = useState(p?.pendamping_penyusunan_rpam ?? '')
  const [tahunPengesahan, setTahunPengesahan] = useState(p?.tahun_pengesahan_rpam ? String(p.tahun_pengesahan_rpam) : '')
  const [tahunInternal, setTahunInternal] = useState(p?.tahun_audit_internal ? String(p.tahun_audit_internal) : '')
  const [tahunEksternal, setTahunEksternal] = useState(p?.tahun_audit_eksternal ? String(p.tahun_audit_eksternal) : '')

  const simpan = useMutation({
    mutationFn: () =>
      simpanRpam(unitId, {
        pendamping_penyusunan_rpam: pendamping || null,
        tahun_pengesahan_rpam: angkaAtauNull(tahunPengesahan),
        tahun_audit_internal: angkaAtauNull(tahunInternal),
        tahun_audit_eksternal: angkaAtauNull(tahunEksternal),
      }),
    onSuccess: segarkan,
  })

  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">RPAM &amp; Audit RPAM</CardTitle>
        <CardDescription>
          Rencana Pengamanan Air Minum (RPAM), pendamping penyusunannya, dan audit internal serta
          eksternal. Berkas audit PDF, JPG, atau PNG maksimal 10 MiB.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 px-4 md:px-6">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Pendamping penyusunan RPAM</span>
          <select className={KELAS_INPUT} value={pendamping} disabled={!bolehKelola} onChange={(e) => setPendamping(e.target.value)}>
            <option value="">Belum diisi</option>
            {Object.entries(LABEL_PENDAMPING_RPAM).map(([nilai, label]) => (
              <option key={nilai} value={nilai}>{label}</option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Tahun pengesahan RPAM</span>
            <input className={KELAS_INPUT} inputMode="numeric" value={tahunPengesahan} disabled={!bolehKelola} onChange={(e) => setTahunPengesahan(e.target.value)} placeholder="Mis. 2024" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Tahun audit internal</span>
            <input className={KELAS_INPUT} inputMode="numeric" value={tahunInternal} disabled={!bolehKelola} onChange={(e) => setTahunInternal(e.target.value)} placeholder="Mis. 2025" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Tahun audit eksternal</span>
            <input className={KELAS_INPUT} inputMode="numeric" value={tahunEksternal} disabled={!bolehKelola} onChange={(e) => setTahunEksternal(e.target.value)} placeholder="Mis. 2025" />
          </label>
        </div>
        {bolehKelola && (
          <div className="flex flex-wrap items-center gap-3">
            <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={() => simpan.mutate()}>
              {simpan.isPending ? 'Menyimpan…' : 'Simpan RPAM'}
            </Button>
            <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />
          </div>
        )}
        <FormulirDokumenAudit
          key={`audit-internal-${dokumenKhususDari(data, 'audit_internal')?.id ?? 'kosong'}`}
          unitId={unitId}
          jenis="audit_internal"
          dokumen={dokumenKhususDari(data, 'audit_internal')}
          bolehKelola={bolehKelola}
          segarkan={segarkan}
        />
        <FormulirDokumenAudit
          key={`audit-eksternal-${dokumenKhususDari(data, 'audit_eksternal')?.id ?? 'kosong'}`}
          unitId={unitId}
          jenis="audit_eksternal"
          dokumen={dokumenKhususDari(data, 'audit_eksternal')}
          bolehKelola={bolehKelola}
          segarkan={segarkan}
        />
      </CardContent>
    </Card>
  )
}

function BagianAlokasi({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: ProfilUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const tahunIni = new Date().getFullYear()
  const [editId, setEditId] = useState<number | null>(null)
  const [tahun, setTahun] = useState(String(tahunIni))
  const [sumber, setSumber] = useState('apbdes')
  const [pagu, setPagu] = useState('')
  const [catatan, setCatatan] = useState('')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})
  const banding = data.perbandingan_op

  const simpan = useMutation({
    mutationFn: () => {
      const isian = {
        tahun_anggaran: angkaAtauNull(tahun)!,
        sumber_dana: sumber,
        pagu_rp: parseRupiahInput(pagu)!,
        catatan: catatan.trim() || null,
      }
      return editId === null ? tambahAlokasiOp(unitId, isian) : ubahAlokasiOp(editId, isian)
    },
    onSuccess: () => {
      setEditId(null)
      setPagu('')
      setCatatan('')
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusAlokasiOp(id, alasanHapus[id] ?? ''),
    onSuccess: segarkan,
  })

  function mulaiEdit(a: AlokasiOp) {
    setEditId(a.id)
    setTahun(String(a.tahun_anggaran))
    setSumber(a.sumber_dana)
    setPagu(String(a.pagu_rp))
    setCatatan(a.catatan ?? '')
  }

  function kirim() {
    if (angkaAtauNull(tahun) === null) return setGalatLokal('Tahun anggaran wajib diisi.')
    if (parseRupiahInput(pagu) === null) return setGalatLokal('Pagu wajib diisi dengan angka rupiah.')
    setGalatLokal(null)
    simpan.mutate()
  }

  return (
    <div className="grid gap-4">
      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Perbandingan biaya OP {banding.tahun} (hanya-baca)</CardTitle>
          <CardDescription>
            Kebutuhan OP dari profil dibandingkan total pagu alokasi dan realisasi pengeluaran kas
            keuangan tahun berjalan. Realisasi dibaca dari buku kas, tidak dicatat ulang di sini.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 md:px-6">
          <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">
            <div className="grid gap-0.5">
              <dt className="text-muted-foreground">Kebutuhan biaya OP per tahun</dt>
              <dd className="text-lg font-semibold tabular-nums">{rupiahAtauBelumDiisi(banding.kebutuhan_rp)}</dd>
              <dd className="text-muted-foreground">
                {banding.selisih_kebutuhan_pagu_rp === null
                  ? 'Isi kebutuhan OP di Edit Profil untuk melihat selisih.'
                  : `Selisih kebutuhan terhadap pagu: ${formatRp(banding.selisih_kebutuhan_pagu_rp)}`}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-muted-foreground">Total pagu alokasi {banding.tahun}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatRupiah(banding.total_pagu_rp)}</dd>
              <dd className="text-muted-foreground">
                Selisih pagu terhadap realisasi: {formatRp(banding.selisih_pagu_realisasi_rp)}
              </dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-muted-foreground">Realisasi pengeluaran kas {banding.tahun}</dt>
              <dd className="text-lg font-semibold tabular-nums">{formatRupiah(banding.realisasi_kas_keluar_rp)}</dd>
              <dd className="text-muted-foreground">Dari buku kas keuangan, kategori pengeluaran aktif.</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card className="min-w-0 gap-3 py-4">
        <CardHeader className="px-4 md:px-6">
          <CardTitle className="text-base">Alokasi Biaya OP per Tahun</CardTitle>
          <CardDescription>
            Pagu operasional dan pemeliharaan per tahun anggaran dan sumber dana.
            {totalAlokasiPerTahun(data.alokasi_op).length > 0 &&
              ` Total: ${totalAlokasiPerTahun(data.alokasi_op)
                .map((t) => `${t.tahun} ${formatRp(t.total_rp)}`)
                .join(' · ')}.`}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 px-4 md:px-6">
          {data.alokasi_op.length === 0 ? (
            <p className="text-sm text-muted-foreground">Belum ada alokasi biaya OP.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-muted-foreground">
                    <th className="py-2 pr-3 font-medium">Tahun</th>
                    <th className="py-2 pr-3 font-medium">Sumber dana</th>
                    <th className="py-2 pr-3 font-medium">Pagu</th>
                    <th className="py-2 pr-3 font-medium">Catatan</th>
                    {bolehKelola && <th className="py-2 font-medium">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {data.alokasi_op.map((a) => (
                    <tr key={a.id} className="border-b border-border last:border-0">
                      <td className="py-2 pr-3 tabular-nums">{a.tahun_anggaran}</td>
                      <td className="py-2 pr-3">{LABEL_SUMBER_DANA_OP[a.sumber_dana] ?? a.sumber_dana}</td>
                      <td className="py-2 pr-3 tabular-nums">{formatRp(a.pagu_rp)}</td>
                      <td className="py-2 pr-3 text-muted-foreground">{a.catatan ?? '—'}</td>
                      {bolehKelola && (
                        <td className="py-2">
                          <span className="flex flex-wrap items-center gap-2">
                            <Button variant="outline" className="min-h-11" onClick={() => mulaiEdit(a)}>Ubah</Button>
                            <input
                              className={`${KELAS_INPUT} max-w-[10rem]`}
                              placeholder="Alasan hapus"
                              value={alasanHapus[a.id] ?? ''}
                              onChange={(e) => setAlasanHapus({ ...alasanHapus, [a.id]: e.target.value })}
                            />
                            <Button
                              variant="outline"
                              className="min-h-11"
                              disabled={hapus.isPending || (alasanHapus[a.id] ?? '').trim() === ''}
                              onClick={() => hapus.mutate(a.id)}
                            >
                              Hapus
                            </Button>
                          </span>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <PesanHasil sukses={hapus.isSuccess} galat={hapus.error} />

          {bolehKelola && (
            <div className="grid gap-3 border-t border-border pt-4">
              <h3 className="text-sm font-semibold">{editId === null ? 'Tambah alokasi' : 'Ubah alokasi'}</h3>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Tahun anggaran</span>
                  <input className={KELAS_INPUT} inputMode="numeric" value={tahun} onChange={(e) => setTahun(e.target.value)} />
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Sumber dana</span>
                  <select className={KELAS_INPUT} value={sumber} onChange={(e) => setSumber(e.target.value)}>
                    {Object.entries(LABEL_SUMBER_DANA_OP).map(([nilai, label]) => (
                      <option key={nilai} value={nilai}>{label}</option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Pagu (Rp)</span>
                  <input className={KELAS_INPUT} inputMode="numeric" value={pagu} onChange={(e) => setPagu(e.target.value)} />
                </label>
              </div>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Catatan</span>
                <input className={KELAS_INPUT} value={catatan} onChange={(e) => setCatatan(e.target.value)} />
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                  {simpan.isPending ? 'Menyimpan…' : editId === null ? 'Tambah alokasi' : 'Simpan perubahan'}
                </Button>
                {editId !== null && (
                  <Button variant="outline" className="min-h-11" onClick={() => setEditId(null)}>Batal ubah</Button>
                )}
                {galatLokal ? <p className="text-sm text-red-700">{galatLokal}</p> : <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function BagianSdm({
  unitId,
  data,
  bolehKelola,
  segarkan,
}: {
  unitId: number
  data: ProfilUnit
  bolehKelola: boolean
  segarkan: () => void
}) {
  const [editId, setEditId] = useState<number | null>(null)
  const [jabatan, setJabatan] = useState('')
  const [namaLengkap, setNamaLengkap] = useState('')
  const [atasanId, setAtasanId] = useState<number | null>(null)
  const [urutan, setUrutan] = useState('0')
  const [galatLokal, setGalatLokal] = useState<string | null>(null)
  const [alasanHapus, setAlasanHapus] = useState<Record<number, string>>({})
  const pohon = urutPohonSdm(data.sdm)
  const namaJabatan = (id: number | null) =>
    id === null ? '— posisi paling atas' : (data.sdm.find((j) => j.id === id)?.jabatan ?? '—')

  const simpan = useMutation({
    mutationFn: () => {
      const isian = {
        jabatan: jabatan.trim(),
        nama_lengkap: namaLengkap.trim() || null,
        atasan_id: atasanId,
        urutan: angkaAtauNull(urutan) ?? 0,
      }
      return editId === null ? tambahSdm(unitId, isian) : ubahSdm(editId, isian)
    },
    onSuccess: () => {
      setEditId(null)
      setJabatan('')
      setNamaLengkap('')
      setAtasanId(null)
      setUrutan('0')
      segarkan()
    },
  })
  const hapus = useMutation({
    mutationFn: (id: number) => hapusSdm(id, alasanHapus[id] ?? ''),
    onSuccess: segarkan,
  })

  function mulaiEdit(j: Sdm) {
    setEditId(j.id)
    setJabatan(j.jabatan)
    setNamaLengkap(j.nama_lengkap ?? '')
    setAtasanId(j.atasan_id)
    setUrutan(String(j.urutan))
  }

  function kirim() {
    if (jabatan.trim() === '') return setGalatLokal('Jabatan wajib diisi.')
    if (membentukSiklusSdm(data.sdm, editId, atasanId)) {
      return setGalatLokal('Atasan ini membentuk siklus struktur: jabatan bawahan tidak boleh menjadi atasan jabatan di atasnya.')
    }
    setGalatLokal(null)
    simpan.mutate()
  }

  return (
    <Card className="min-w-0 gap-3 py-4">
      <CardHeader className="px-4 md:px-6">
        <CardTitle className="text-base">Informasi SDM</CardTitle>
        <CardDescription>
          Struktur jabatan pengelola unit. Tanpa atasan berarti posisi paling atas; indentasi
          menunjukkan tingkat struktur. Jabatan yang masih punya bawahan tidak bisa dihapus.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4 px-4 md:px-6">
        {pohon.length === 0 ? (
          <p className="text-sm text-muted-foreground">Belum ada jabatan tercatat.</p>
        ) : (
          <ul className="grid gap-2 text-sm">
            {pohon.map((j) => (
              <li
                key={j.id}
                className="grid gap-1 border-b border-border pb-2 last:border-0 last:pb-0"
                style={{ paddingLeft: `${j.tingkat * 1.5}rem` }}
              >
                <span>
                  <strong>{j.jabatan}</strong>
                  {j.nama_lengkap ? ` — ${j.nama_lengkap}` : ' — nama belum diisi'}
                  <span className="text-muted-foreground"> · atasan: {namaJabatan(j.atasan_id)}</span>
                </span>
                {bolehKelola && (
                  <span className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" className="min-h-11" onClick={() => mulaiEdit(j)}>Ubah</Button>
                    <input
                      className={`${KELAS_INPUT} max-w-[10rem]`}
                      placeholder="Alasan hapus"
                      value={alasanHapus[j.id] ?? ''}
                      onChange={(e) => setAlasanHapus({ ...alasanHapus, [j.id]: e.target.value })}
                    />
                    <Button
                      variant="outline"
                      className="min-h-11"
                      disabled={hapus.isPending || (alasanHapus[j.id] ?? '').trim() === ''}
                      onClick={() => hapus.mutate(j.id)}
                    >
                      Hapus
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <PesanHasil sukses={hapus.isSuccess} galat={hapus.error} />

        {bolehKelola && (
          <div className="grid gap-3 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">{editId === null ? 'Tambah jabatan' : 'Ubah jabatan'}</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Jabatan</span>
                <input className={KELAS_INPUT} value={jabatan} onChange={(e) => setJabatan(e.target.value)} placeholder="Mis. Ketua" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Nama lengkap</span>
                <input className={KELAS_INPUT} value={namaLengkap} onChange={(e) => setNamaLengkap(e.target.value)} />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Atasan</span>
                <select
                  className={KELAS_INPUT}
                  value={atasanId === null ? '' : String(atasanId)}
                  onChange={(e) => setAtasanId(e.target.value ? Number(e.target.value) : null)}
                >
                  <option value="">Tanpa atasan (posisi paling atas)</option>
                  {pohon
                    .filter((j) => j.id !== editId)
                    .map((j) => (
                      <option key={j.id} value={j.id}>
                        {'— '.repeat(j.tingkat)}{j.jabatan}{j.nama_lengkap ? ` (${j.nama_lengkap})` : ''}
                      </option>
                    ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Urutan tampil</span>
                <input className={KELAS_INPUT} inputMode="numeric" value={urutan} onChange={(e) => setUrutan(e.target.value)} />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Button className={KELAS_TOMBOL_UTAMA} disabled={simpan.isPending} onClick={kirim}>
                {simpan.isPending ? 'Menyimpan…' : editId === null ? 'Tambah jabatan' : 'Simpan perubahan'}
              </Button>
              {editId !== null && (
                <Button variant="outline" className="min-h-11" onClick={() => setEditId(null)}>Batal ubah</Button>
              )}
              {galatLokal ? <p className="text-sm text-red-700">{galatLokal}</p> : <PesanHasil sukses={simpan.isSuccess} galat={simpan.error} />}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
