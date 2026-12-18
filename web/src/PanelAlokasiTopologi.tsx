import { useEffect, useMemo, useState } from 'react'
import { ClipboardCheck, LocateFixed, Users } from 'lucide-react'
import type { ModelEditor } from './editorModel'
import {
  alokasiMerata,
  alokasiSr,
  validasiTopologi,
  type HasilAlokasi,
  type ModeTerapkanAlokasi,
  type TemuanTopologi,
  type TingkatTemuan,
  type TitikSr,
} from './alokasiTopologi'
import { fmtLaporan, type BagianLaporan } from './laporanPdf'
import './alokasi-topologi.css'

/**
 * Panel Alokasi demand dan Validasi topologi pada halaman simulasi
 * (/simulasi). Panel ini hanya tampilan dan masukan; hitungan alokasi dan
 * pemeriksaan topologi ada di alokasiTopologi.ts, dan menerapkan hasil
 * alokasi ke model dilakukan SimulasiPage sebagai satu langkah Urungkan.
 *
 * Demand manual existing tidak ditimpa diam-diam: pratinjau selalu tampil
 * sebelum terapkan, pilihan timpa semua / hanya yang masih 0 dinyatakan
 * eksplisit, dan Terapkan meminta konfirmasi sekali lagi. Validasi
 * topologi tidak mengubah model; temuan hanya bisa diklik untuk fokus
 * peta.
 */

export type SumberSr = {
  jenis: 'unit' | 'referensi'
  label: string
  keterangan: string
  titik: TitikSr[]
}

type Props = {
  model: ModelEditor
  /** Sidik model saat ini; hasil pemeriksaan topologi basi bila berbeda. */
  sidikModel: string
  /** Sumber titik SR yang benar-benar tersedia; kosong berarti tidak ada. */
  sumberSr: SumberSr[]
  /** Penjelasan jujur mengapa data SR tidak tersedia, bila sumberSr kosong. */
  keteranganSrTidakAda: string
  onTerapkan: (hasil: HasilAlokasi, ringkas: string) => void
  onFokusTemuan: (temuan: TemuanTopologi) => void
  /** Menyerahkan data panel ini untuk laporan PDF; penerima hanya menulis ke ref. */
  onBagianLaporan?: (bagian: BagianLaporan) => void
}

function fmt(n: number, desimal = 3): string {
  return n.toFixed(desimal).replace('.', ',')
}

const LABEL_TINGKAT: Record<TingkatTemuan, string> = {
  parah: 'Parah',
  peringatan: 'Peringatan',
  info: 'Info',
}

export function PanelAlokasiTopologi({
  model,
  sidikModel,
  sumberSr,
  keteranganSrTidakAda,
  onTerapkan,
  onFokusTemuan,
  onBagianLaporan,
}: Props) {
  const junction = model.nodes.filter((n) => n.jenis === 'junction')
  const [cara, setCara] = useState<'sr' | 'merata'>('sr')
  const [sumberTerpilih, setSumberTerpilih] = useState(0)
  const [radiusM, setRadiusM] = useState<number | null>(100)
  const [demandPerSr, setDemandPerSr] = useState<number | null>(0.005)
  const [totalMerata, setTotalMerata] = useState('')
  const [mode, setMode] = useState<ModeTerapkanAlokasi>('hanya-nol')
  const [tampilSemuaBaris, setTampilSemuaBaris] = useState(false)
  const [konfirmasiUntuk, setKonfirmasiUntuk] = useState<string | null>(null)
  const [pemeriksaan, setPemeriksaan] = useState<{
    sidik: string
    temuan: TemuanTopologi[]
  } | null>(null)

  const sumber = sumberSr[Math.min(sumberTerpilih, Math.max(sumberSr.length - 1, 0))] ?? null
  const caraSr = cara === 'sr' && sumber !== null
  const totalMerataAngka = Number(totalMerata.replace(',', '.'))
  const masukanValid =
    junction.length > 0 &&
    (caraSr
      ? radiusM !== null && radiusM > 0 && demandPerSr !== null && demandPerSr > 0
      : cara === 'merata' && totalMerata.trim() !== '' && totalMerataAngka > 0)

  const pratinjau = useMemo<HasilAlokasi | null>(() => {
    if (!masukanValid) return null
    if (caraSr && sumber) {
      return alokasiSr(model, sumber.titik, radiusM as number, demandPerSr as number, mode)
    }
    return alokasiMerata(model, totalMerataAngka, mode)
  }, [masukanValid, caraSr, sumber, model, radiusM, demandPerSr, mode, totalMerataAngka])

  const sidikPratinjau = pratinjau
    ? `${sidikModel}|${cara}|${sumber?.jenis ?? ''}:${sumber?.titik.length ?? 0}|${radiusM}|${demandPerSr}|${totalMerata}|${mode}`
    : null
  const menungguKonfirmasi = konfirmasiUntuk !== null && konfirmasiUntuk === sidikPratinjau

  const barisTampil = pratinjau
    ? pratinjau.baris.filter((b) => b.berubah || (b.srTerhitung ?? 0) > 0)
    : []
  const barisDipotong = tampilSemuaBaris ? barisTampil : barisTampil.slice(0, 100)

  const pemeriksaanBasi = pemeriksaan !== null && pemeriksaan.sidik !== sidikModel
  const kelompokTemuan = useMemo(() => {
    const kelompok: Record<TingkatTemuan, TemuanTopologi[]> = {
      parah: [],
      peringatan: [],
      info: [],
    }
    for (const t of pemeriksaan?.temuan ?? []) kelompok[t.tingkat].push(t)
    return kelompok
  }, [pemeriksaan])

  // Serahkan data panel untuk laporan PDF pada setiap render; penerima
  // hanya menulisnya ke ref, jadi tidak ada array dependensi di sini.
  useEffect(() => {
    if (!onBagianLaporan) return

    const baris: string[] = [
      `Cara alokasi terpilih: ${cara === 'sr' ? 'dari titik SR' : 'merata (tanpa data SR)'}.`,
    ]
    if (sumberSr.length === 0) {
      baris.push(
        `Sumber titik SR tersedia: tidak ada.${keteranganSrTidakAda ? ` ${keteranganSrTidakAda}` : ''}`,
      )
    } else {
      for (const s of sumberSr) {
        baris.push(
          `Sumber titik SR tersedia: ${s.label} (${s.titik.length} titik SR). Keterangan: ${s.keterangan}`,
        )
      }
    }
    baris.push(
      sumber
        ? `Sumber titik SR terpilih: ${sumber.label} (${sumber.titik.length} titik SR).`
        : 'Sumber titik SR terpilih: tidak ada.',
      `Radius alokasi SR: ${
        radiusM === null
          ? 'belum diisi'
          : `${fmtLaporan(radiusM, Number.isInteger(radiusM) ? 0 : 2)} m`
      }.`,
      `Demand per SR: ${
        demandPerSr === null ? 'belum diisi' : `${fmtLaporan(demandPerSr, 3)} L/detik`
      }.`,
      `Total demand merata yang diisi: ${
        totalMerata.trim() === ''
          ? 'belum diisi'
          : Number.isFinite(totalMerataAngka)
            ? `${fmtLaporan(totalMerataAngka, 3)} L/detik`
            : totalMerata
      }.`,
      `Mode terapkan alokasi: ${
        mode === 'timpa' ? 'timpa semua junction' : 'hanya junction yang demand-nya masih 0'
      }.`,
    )

    const tabel: BagianLaporan['tabel'] = []
    if (!pratinjau) {
      if (junction.length === 0) {
        baris.push('Pratinjau alokasi: belum bisa dihitung karena model belum punya junction.')
      } else if (cara === 'sr' && sumber === null) {
        baris.push(
          `Pratinjau alokasi: belum bisa dihitung karena sumber titik SR tidak ada.${
            keteranganSrTidakAda ? ` ${keteranganSrTidakAda}` : ''
          }`,
        )
      } else if (caraSr) {
        baris.push(
          'Pratinjau alokasi: belum bisa dihitung karena masukan belum sah; radius dan demand per SR harus angka lebih dari nol.',
        )
      } else if (cara === 'merata') {
        baris.push(
          'Pratinjau alokasi: belum bisa dihitung karena masukan belum sah; total demand merata harus diisi angka lebih dari nol.',
        )
      } else {
        baris.push('Pratinjau alokasi: belum bisa dihitung karena masukan belum sah.')
      }
    } else {
      baris.push(
        `Pratinjau alokasi: SR teralokasi ${pratinjau.srTeralokasi}, SR di luar radius ${pratinjau.srDiLuarRadius}, demand total ${fmtLaporan(pratinjau.totalLamaLps, 3)} menjadi ${fmtLaporan(pratinjau.totalBaruLps, 3)} L/detik, junction berubah ${pratinjau.jumlahBerubah} dari ${pratinjau.baris.length}.`,
      )
      tabel.push({
        judul: 'Pratinjau alokasi per junction',
        kolom: [
          'Junction',
          'SR terhitung',
          'Demand lama (L/detik)',
          'Demand baru (L/detik)',
          'Berubah',
        ],
        baris: pratinjau.baris.map((b) => [
          b.junctionId,
          fmtLaporan(b.srTerhitung, 0),
          fmtLaporan(b.demandLamaLps, 3),
          fmtLaporan(b.demandBaruLps, 3),
          b.berubah ? 'ya' : 'tidak',
        ]),
      })
    }

    if (!pemeriksaan) {
      baris.push('Validasi topologi: belum dihitung (pemeriksaan belum dijalankan).')
    } else {
      baris.push(
        `Validasi topologi: ${pemeriksaan.temuan.length} temuan (parah ${kelompokTemuan.parah.length}, peringatan ${kelompokTemuan.peringatan.length}, info ${kelompokTemuan.info.length}).`,
      )
      if (pemeriksaan.temuan.length === 0) {
        baris.push(
          'Tidak ada temuan topologi: semua node terhubung ke sumber dan tidak ada masalah geometri yang terdeteksi.',
        )
      } else {
        tabel.push({
          judul: 'Temuan validasi topologi',
          kolom: ['Tingkat', 'Judul', 'Keterangan', 'Saran', 'Elemen'],
          baris: pemeriksaan.temuan.map((t) => [
            LABEL_TINGKAT[t.tingkat],
            t.judul,
            t.keterangan,
            t.saran,
            t.elemen ? `${t.elemen.kind === 'node' ? 'Node' : 'Link'} ${t.elemen.id}` : '–',
          ]),
        })
      }
    }

    onBagianLaporan({
      id: 'alokasi-topologi',
      judul: 'Alokasi demand dan validasi topologi',
      ...(!pratinjau && !pemeriksaan
        ? {
            status:
              'Belum dihitung: pratinjau alokasi belum bisa dihitung dan validasi topologi belum dijalankan.',
          }
        : {}),
      ...(pemeriksaanBasi
        ? {
            peringatan:
              'PEMERIKSAAN TOPOLOGI BASI - model berubah setelah pemeriksaan dijalankan.',
          }
        : {}),
      baris,
      tabel,
    })
  })

  function ringkasTerapkan(): string {
    if (!pratinjau) return ''
    const caraTeks = caraSr
      ? `dari ${pratinjau.srTeralokasi} SR (${sumber?.label ?? ''}, radius ${radiusM} m, ${fmt(demandPerSr ?? 0)} L/detik/SR)`
      : `merata sebesar ${fmt(totalMerataAngka)} L/detik`
    return (
      `Alokasi demand ${caraTeks} diterapkan ke ${pratinjau.jumlahBerubah} junction ` +
      `(${mode === 'timpa' ? 'timpa semua' : 'hanya yang masih 0'}). ` +
      `Demand total ${fmt(pratinjau.totalLamaLps)} menjadi ${fmt(pratinjau.totalBaruLps)} L/detik. ` +
      'Satu langkah Urungkan membatalkannya.'
    )
  }

  return (
    <section id="panel-bagian-alokasi" aria-label="Alokasi demand dan validasi topologi">
      <h2>
        <Users size={17} aria-hidden="true" /> Alokasi demand
      </h2>
      <p className="sim-page-muted">
        Isi demand junction dari titik sambungan rumah (SR) terdekat, atau bagi total demand
        secara merata bila data SR tidak tersedia. Pratinjau selalu ditampilkan dulu; demand
        manual existing hanya ditimpa bila pilihan itu yang dipilih dan dikonfirmasi.
      </p>

      {junction.length === 0 ? (
        <p className="sim-page-muted">Model belum punya junction untuk dialokasi demand.</p>
      ) : (
        <>
          <div className="alokasi-cara" role="radiogroup" aria-label="Cara alokasi demand">
            <label className="sim-page-centang alokasi-cara-pilihan">
              <input
                type="radio"
                name="cara-alokasi"
                checked={cara === 'sr'}
                onChange={() => setCara('sr')}
              />
              Dari titik SR
            </label>
            <label className="sim-page-centang alokasi-cara-pilihan">
              <input
                type="radio"
                name="cara-alokasi"
                checked={cara === 'merata'}
                onChange={() => setCara('merata')}
              />
              Merata (tanpa data SR)
            </label>
          </div>

          {cara === 'sr' && sumber === null && (
            <div>
              <p className="sim-page-peringatan">{keteranganSrTidakAda}</p>
              <div className="sim-page-aksi">
                <button type="button" onClick={() => setCara('merata')}>
                  Pakai alokasi merata
                </button>
              </div>
            </div>
          )}

          {caraSr && sumber && (
            <>
              {sumberSr.length > 1 ? (
                <label className="sim-page-field">
                  Sumber titik SR
                  <select
                    value={Math.min(sumberTerpilih, sumberSr.length - 1)}
                    onChange={(e) => setSumberTerpilih(Number(e.target.value))}
                  >
                    {sumberSr.map((s, i) => (
                      <option key={s.jenis} value={i}>
                        {s.label} ({s.titik.length} SR)
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p className="sim-page-muted">
                  Sumber titik SR: {sumber.label} ({sumber.titik.length} SR).
                </p>
              )}
              <p className="sim-page-muted">{sumber.keterangan}</p>
              <div className="alokasi-dua-kolom">
                <label className="sim-page-field">
                  Radius alokasi SR (m)
                  <input
                    type="number"
                    step={10}
                    min={1}
                    value={radiusM === null ? '' : radiusM}
                    onChange={(e) =>
                      setRadiusM(e.target.value === '' ? null : Number(e.target.value))
                    }
                  />
                </label>
                <label className="sim-page-field">
                  Demand per SR (L/detik)
                  <input
                    type="number"
                    step={0.001}
                    min={0}
                    value={demandPerSr === null ? '' : demandPerSr}
                    onChange={(e) =>
                      setDemandPerSr(e.target.value === '' ? null : Number(e.target.value))
                    }
                  />
                </label>
              </div>
              <p className="sim-page-muted">
                Bawaan demand per SR 0,005 L/detik (sekitar 432 liter/hari/SR) adalah asumsi,
                bukan hasil pengukuran. Tiap SR ditetapkan ke junction terdekatnya saja dan
                hanya ikut bila jaraknya dalam radius.
              </p>
              {(!radiusM || radiusM <= 0 || !demandPerSr || demandPerSr <= 0) && (
                <p className="sim-page-peringatan">
                  Radius dan demand per SR harus angka lebih dari nol.
                </p>
              )}
            </>
          )}

          {cara === 'merata' && (
            <>
              <p className="sim-page-muted">
                Pilihan eksplisit tanpa data SR: total demand di bawah dibagi rata ke junction.
                Ini asumsi kasar; junction dekat sumber dan ujung jaringan menerima demand yang
                sama.
              </p>
              <label className="sim-page-field">
                Total demand yang dibagi (L/detik)
                <input
                  type="number"
                  step={0.01}
                  min={0}
                  value={totalMerata}
                  placeholder={fmt(junction.reduce((s, n) => s + n.demandLps, 0))}
                  onChange={(e) => setTotalMerata(e.target.value)}
                />
              </label>
              {totalMerata.trim() !== '' && !(totalMerataAngka > 0) && (
                <p className="sim-page-peringatan">Total demand harus angka lebih dari nol.</p>
              )}
            </>
          )}

          {(caraSr || cara === 'merata') && (
            <div className="alokasi-cara" role="radiogroup" aria-label="Penimpaan demand existing">
              <label className="sim-page-centang alokasi-cara-pilihan">
                <input
                  type="radio"
                  name="mode-alokasi"
                  checked={mode === 'hanya-nol'}
                  onChange={() => setMode('hanya-nol')}
                />
                Hanya junction yang demand-nya masih 0
              </label>
              <label className="sim-page-centang alokasi-cara-pilihan">
                <input
                  type="radio"
                  name="mode-alokasi"
                  checked={mode === 'timpa'}
                  onChange={() => setMode('timpa')}
                />
                Timpa semua junction
              </label>
            </div>
          )}

          {pratinjau && (
            <>
              <h3>Pratinjau alokasi</h3>
              <dl className="sim-page-stat">
                {caraSr && (
                  <>
                    <div>
                      <dt>SR teralokasi</dt>
                      <dd>{pratinjau.srTeralokasi}</dd>
                    </div>
                    <div>
                      <dt>SR di luar radius</dt>
                      <dd>{pratinjau.srDiLuarRadius}</dd>
                    </div>
                  </>
                )}
                <div>
                  <dt>Junction berubah</dt>
                  <dd>
                    {pratinjau.jumlahBerubah} dari {pratinjau.baris.length}
                  </dd>
                </div>
                <div>
                  <dt>Demand total</dt>
                  <dd>
                    {fmt(pratinjau.totalLamaLps)} → {fmt(pratinjau.totalBaruLps)} L/detik
                  </dd>
                </div>
              </dl>
              {mode === 'hanya-nol' && caraSr && (
                <p className="sim-page-muted">
                  Junction yang demand manualnya sudah terisi tetap memakai nilai manualnya,
                  walaupun ada SR terhitung untuknya pada tabel.
                </p>
              )}
              {mode === 'hanya-nol' && cara === 'merata' && (
                <p className="sim-page-muted">
                  Total dibagi rata hanya ke junction yang demand-nya masih 0; demand manual
                  existing dipertahankan di luar total itu.
                </p>
              )}
              {barisTampil.length === 0 ? (
                <p className="sim-page-muted">
                  Tidak ada junction yang berubah dengan pengaturan ini.
                </p>
              ) : (
                <div className="sim-page-tabel-bungkus">
                  <table className="sim-page-tabel">
                    <thead>
                      <tr>
                        <th>Junction</th>
                        {caraSr && <th>SR terhitung</th>}
                        <th>Demand lama</th>
                        <th>Demand baru</th>
                      </tr>
                    </thead>
                    <tbody>
                      {barisDipotong.map((b) => (
                        <tr key={b.junctionId}>
                          <td>{b.junctionId}</td>
                          {caraSr && <td>{b.srTerhitung ?? 0}</td>}
                          <td>{fmt(b.demandLamaLps)}</td>
                          <td>{fmt(b.demandBaruLps)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td>Total</td>
                        {caraSr && <td>{pratinjau.srTeralokasi}</td>}
                        <td>{fmt(pratinjau.totalLamaLps)}</td>
                        <td>{fmt(pratinjau.totalBaruLps)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
              {barisTampil.length > barisDipotong.length && (
                <div className="sim-page-aksi">
                  <button type="button" onClick={() => setTampilSemuaBaris(true)}>
                    Tampilkan semua {barisTampil.length} baris
                  </button>
                </div>
              )}
              <p className="sim-page-muted">
                Tabel hanya menampilkan junction yang berubah atau punya SR terhitung; junction
                lain tetap seperti semula. Satuan demand L/detik.
              </p>

              {!menungguKonfirmasi ? (
                <div className="sim-page-aksi">
                  <button
                    type="button"
                    disabled={pratinjau.jumlahBerubah === 0}
                    onClick={() => setKonfirmasiUntuk(sidikPratinjau)}
                  >
                    Terapkan alokasi…
                  </button>
                </div>
              ) : (
                <div className="alokasi-konfirmasi" role="group" aria-label="Konfirmasi alokasi">
                  <p>
                    Terapkan ke {pratinjau.jumlahBerubah} junction dengan pilihan{' '}
                    {mode === 'timpa'
                      ? 'timpa semua, termasuk demand manual existing'
                      : 'hanya junction yang demand-nya masih 0'}
                    ? Demand total berubah dari {fmt(pratinjau.totalLamaLps)} menjadi{' '}
                    {fmt(pratinjau.totalBaruLps)} L/detik. Satu langkah Urungkan membatalkannya.
                  </p>
                  <div className="sim-page-aksi">
                    <button
                      type="button"
                      onClick={() => {
                        onTerapkan(pratinjau, ringkasTerapkan())
                        setKonfirmasiUntuk(null)
                      }}
                    >
                      Ya, terapkan
                    </button>
                    <button type="button" onClick={() => setKonfirmasiUntuk(null)}>
                      Batal
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      <h2 className="alokasi-judul-topologi">
        <ClipboardCheck size={17} aria-hidden="true" /> Validasi topologi
      </h2>
      <p className="sim-page-muted">
        Memeriksa komponen tanpa sumber, junction terisolasi, ujung menggantung, persilangan X
        dan sambungan T tanpa junction, node bertumpuk, link yatim, serta diameter, panjang, dan
        elevasi kosong atau nol. Pemeriksaan tidak mengubah model; klik temuan untuk fokus peta
        dan baca saran perbaikannya.
      </p>
      <div className="sim-page-aksi">
        <button
          type="button"
          disabled={model.nodes.length === 0}
          onClick={() => setPemeriksaan({ sidik: sidikModel, temuan: validasiTopologi(model) })}
        >
          Periksa topologi
        </button>
      </div>
      {pemeriksaan && pemeriksaanBasi && (
        <p className="sim-page-peringatan">
          Model berubah setelah pemeriksaan terakhir; daftar di bawah mungkin sudah tidak sesuai.
          Periksa ulang untuk hasil terbaru.
        </p>
      )}
      {pemeriksaan && pemeriksaan.temuan.length === 0 && (
        <p className="sim-page-muted">
          Tidak ada temuan: semua node terhubung ke sumber dan tidak ada masalah geometri yang
          terdeteksi.
        </p>
      )}
      {pemeriksaan &&
        (Object.keys(kelompokTemuan) as TingkatTemuan[])
          .filter((tingkat) => kelompokTemuan[tingkat].length > 0)
          .map((tingkat) => (
            <div key={tingkat}>
              <h3>
                {LABEL_TINGKAT[tingkat]} ({kelompokTemuan[tingkat].length})
              </h3>
              <ul className="alokasi-temuan">
                {kelompokTemuan[tingkat].map((t) => (
                  <li key={t.id}>
                    <button type="button" onClick={() => onFokusTemuan(t)}>
                      <span className={`alokasi-tingkat alokasi-tingkat-${t.tingkat}`}>
                        {LABEL_TINGKAT[t.tingkat]}
                      </span>
                      <span className="alokasi-temuan-isi">
                        <strong>{t.judul}</strong>
                        <span>{t.keterangan}</span>
                        <span className="alokasi-saran">Saran: {t.saran}</span>
                      </span>
                      <LocateFixed size={15} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
    </section>
  )
}
