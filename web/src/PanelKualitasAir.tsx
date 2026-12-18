import { useEffect, useMemo, useState } from 'react'
import { FlaskConical, Pause, Play, X } from 'lucide-react'
import type { ModelEditor } from './editorModel'
import { GrafikDeret } from './PanelSimulasi24Jam'
import { POLA_DESA_PAGI_SORE, labelJam, polaSah } from './simulasi24Jam'
import {
  AMBANG_KLORIN_DEFAULT_MGL,
  AMBANG_UMUR_DEFAULT_JAM,
  BULK_DECAY_DEFAULT_PER_HARI,
  DURASI_DEFAULT_KUALITAS_JAM,
  DURASI_MAKS_KUALITAS_JAM,
  KONSENTRASI_SUMBER_DEFAULT_MGL,
  LANGKAH_DEFAULT_KUALITAS_JAM,
  LEGENDA_KLORIN,
  LEGENDA_UMUR,
  PILIHAN_LANGKAH_KUALITAS_JAM,
  ringkasanKualitas,
  validasiOpsiKualitas,
  type HasilKualitas,
  type ModeKualitas,
  type OpsiKualitas,
} from './kualitasAir'
import { fmtLaporan, type BagianLaporan, type TabelLaporan } from './laporanPdf'
import './simulasi24.css'
import './kualitas-air.css'

/**
 * Panel Kualitas air pada halaman simulasi (/simulasi): umur air dan
 * sisa klorin extended period EPANET, dengan pemutar waktu yang
 * menggerakkan warna node di peta per titik waktu.
 *
 * Panel ini hanya tampilan dan masukan; logika penyusunan .inp,
 * ringkasan, dan ambang ada di kualitasAir.ts, menjalankan EPANET-nya
 * di SimulasiPage. Simulasi berjalan pada berkas .inp turunan model:
 * model asli, hasil dasar steady-state, skenario, 24 jam, dan
 * rekomendasi tidak berubah. Pola demand memakai pola panel Simulasi
 * 24 jam yang sama; bila pola itu belum sah, preset desa pagi–sore
 * bawaan dipakai dan dinyatakan di panel.
 */

export type HasilKualitasJalan = {
  hasil: HasilKualitas
  mode: ModeKualitas
  /** Sidik model asli saat dijalankan; beda = hasil kualitas basi. */
  sidikModel: string
}

type Props = {
  model: ModelEditor
  /** Pola demand per jam dari panel Simulasi 24 jam. */
  pola24: (number | null)[]
  hasil: HasilKualitasJalan | null
  hasilBasi: boolean
  /** Peta sedang diwarnai hasil kualitas pada titik waktu terpilih. */
  modeAktif: boolean
  indeksWaktu: number
  onIndeksWaktu: (indeks: number) => void
  berjalan: boolean
  onJalankan: (opsi: OpsiKualitas) => void
  onKeluarMode: () => void
  onTampilkanMode: () => void
  onFokusNode: (id: string) => void
  /** Menyerahkan data panel ini untuk laporan PDF; penerima hanya menulis ke ref. */
  onBagianLaporan?: (bagian: BagianLaporan) => void
}

function fmt(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

export function PanelKualitasAir({
  model,
  pola24,
  hasil,
  hasilBasi,
  modeAktif,
  indeksWaktu,
  onIndeksWaktu,
  berjalan,
  onJalankan,
  onKeluarMode,
  onTampilkanMode,
  onFokusNode,
  onBagianLaporan,
}: Props) {
  const [mode, setMode] = useState<ModeKualitas>('umur')
  const [durasi, setDurasi] = useState<number | null>(DURASI_DEFAULT_KUALITAS_JAM)
  const [langkah, setLangkah] = useState<number>(LANGKAH_DEFAULT_KUALITAS_JAM)
  const [konsentrasi, setKonsentrasi] = useState<number | null>(KONSENTRASI_SUMBER_DEFAULT_MGL)
  const [bulkDecay, setBulkDecay] = useState<number | null>(BULK_DECAY_DEFAULT_PER_HARI)
  const [ambangUmur, setAmbangUmur] = useState<number | null>(AMBANG_UMUR_DEFAULT_JAM)
  const [ambangKlorin, setAmbangKlorin] = useState<number | null>(AMBANG_KLORIN_DEFAULT_MGL)
  const [nodeGrafik, setNodeGrafik] = useState('')
  const [putar, setPutar] = useState(false)

  const polaDariPanel24 = pola24.map((v) => v ?? -1)
  const polaPanelSah = polaSah(polaDariPanel24)
  const opsi: OpsiKualitas = {
    mode,
    durasiJam: durasi ?? 0,
    langkahJam: langkah,
    pola: polaPanelSah ? polaDariPanel24 : [...POLA_DESA_PAGI_SORE],
    konsentrasiSumberMgL: konsentrasi ?? 0,
    bulkDecayPerHari: bulkDecay ?? -1,
  }
  const adaModel = model.nodes.length > 0 && model.links.length > 0
  const kesalahan = adaModel ? validasiOpsiKualitas(model, opsi) : []

  const junction = model.nodes.filter((n) => n.jenis === 'junction')
  const nodeGrafikNilai = junction.some((n) => n.id === nodeGrafik)
    ? nodeGrafik
    : (junction[0]?.id ?? '')

  const jumlahTitik = hasil?.hasil.jamList.length ?? 0
  const indeks = Math.min(Math.max(indeksWaktu, 0), Math.max(jumlahTitik - 1, 0))
  const ambangHasil =
    hasil?.mode === 'klorin' ? (ambangKlorin ?? AMBANG_KLORIN_DEFAULT_MGL) : (ambangUmur ?? AMBANG_UMUR_DEFAULT_JAM)
  const ringkasan = useMemo(
    () =>
      hasil && !hasilBasi
        ? ringkasanKualitas(model, hasil.hasil, hasil.mode, indeks, ambangHasil)
        : null,
    [hasil, hasilBasi, model, indeks, ambangHasil],
  )
  const legenda = hasil?.mode === 'klorin' ? LEGENDA_KLORIN : LEGENDA_UMUR
  const satuan = hasil?.mode === 'klorin' ? 'mg/L' : 'jam'
  const desimal = hasil?.mode === 'klorin' ? 2 : 1

  useEffect(() => {
    if (!putar || jumlahTitik === 0) return
    const id = window.setInterval(() => {
      if (indeks >= jumlahTitik - 1) {
        setPutar(false)
      } else {
        onIndeksWaktu(indeks + 1)
      }
    }, 700)
    return () => window.clearInterval(id)
  }, [putar, indeks, jumlahTitik, onIndeksWaktu])

  // Data panel ini untuk laporan PDF, dibangun dari props dan state saat
  // ini. Dikirim setiap render; penerima hanya menulis ke ref.
  const barisLaporan: string[] = [
    `Mode terpilih: ${mode === 'umur' ? 'umur air' : 'sisa klorin'}.`,
    `Durasi: ${durasi === null ? 'belum diisi' : `${fmtLaporan(durasi, 0)} jam`}.`,
    `Langkah hidrolik: ${fmtLaporan(langkah)} jam.`,
    `Konsentrasi sumber: ${konsentrasi === null ? 'belum diisi' : `${fmtLaporan(konsentrasi)} mg/L`} (dipakai pada mode sisa klorin).`,
    `Bulk decay (peluruhan bulk): ${bulkDecay === null ? 'belum diisi' : `${fmtLaporan(bulkDecay)} per hari`} (dipakai pada mode sisa klorin).`,
    `Ambang umur: ${ambangUmur === null ? 'belum diisi' : `${fmtLaporan(ambangUmur, 0)} jam`} (junction di atasnya didaftar).`,
    `Ambang klorin: ${ambangKlorin === null ? 'belum diisi' : `${fmtLaporan(ambangKlorin)} mg/L`} (junction di bawahnya didaftar).`,
    polaPanelSah
      ? `Pola demand yang dipakai: pola per jam dari panel Simulasi 24 jam (sah): ${opsi.pola
          .map((v, jam) => `${String(jam).padStart(2, '0')}.00: x${fmtLaporan(v)}`)
          .join('; ')}.`
      : `Pola demand yang dipakai: preset desa pagi-sore bawaan, karena pola panel Simulasi 24 jam belum sah: ${opsi.pola
          .map((v, jam) => `${String(jam).padStart(2, '0')}.00: x${fmtLaporan(v)}`)
          .join('; ')}.`,
  ]
  barisLaporan.push(...kesalahan.map((k) => `Kesalahan validasi opsi: ${k}`))
  barisLaporan.push(
    `Node grafik terpilih: ${nodeGrafikNilai || 'tidak ada junction'}.`,
    hasil
      ? `Mode kualitas aktif: ${modeAktif ? 'ya' : 'tidak'}; jam terpilih ${labelJam(hasil.hasil.jamList[indeks] ?? 0)}; ${jumlahTitik} titik waktu terbaca.`
      : 'Mode kualitas aktif: tidak.',
  )

  let statusLaporan: string | undefined
  let peringatanLaporan: string | undefined
  const tabelLaporan: TabelLaporan[] = []
  if (!hasil) {
    statusLaporan = 'Belum dijalankan: simulasi kualitas air belum dijalankan pada sesi ini.'
  } else {
    barisLaporan.push(
      `Mode hasil: ${hasil.mode === 'umur' ? 'umur air (jam)' : 'sisa klorin (mg/L)'}.`,
      `Ambang hasil yang dipakai: ${fmtLaporan(ambangHasil, hasil.mode === 'klorin' ? 2 : 0)} ${satuan}.`,
    )
    if (hasilBasi) {
      peringatanLaporan =
        'HASIL KUALITAS AIR BASI - model berubah setelah simulasi kualitas air dijalankan.'
      barisLaporan.push('Ringkasan tidak ditampilkan karena hasil basi.')
    } else if (ringkasan) {
      barisLaporan.push(
        `Ringkasan pada titik waktu terpilih ${labelJam(hasil.hasil.jamList[indeks] ?? 0)}: node ekstrem ${
          ringkasan.ekstrem
            ? `${ringkasan.ekstrem.nodeId} ${fmtLaporan(ringkasan.ekstrem.nilai, desimal)} ${satuan}`
            : 'tidak ada junction terbaca'
        }; jumlah junction terbaca ${ringkasan.jumlahJunction}.`,
        ringkasan.daftarAmbang.length > 0
          ? `Junction melewati ambang pada titik waktu terpilih (${ringkasan.daftarAmbang.length} dari ${ringkasan.jumlahJunction} junction terbaca): ${ringkasan.daftarAmbang
              .map((d) => `${d.nodeId}: ${fmtLaporan(d.nilai, desimal)} ${satuan}`)
              .join('; ')}.`
          : `Tidak ada junction yang melewati ambang pada titik waktu terpilih (0 dari ${ringkasan.jumlahJunction} junction terbaca).`,
      )
    }
    tabelLaporan.push({
      judul: `Hasil per titik waktu${hasilBasi ? ' (hasil basi)' : ''}`,
      kolom: [
        'Jam',
        hasil.mode === 'umur'
          ? 'Nilai ekstrem junction, umur tertua (jam)'
          : 'Nilai ekstrem junction, sisa klorin terendah (mg/L)',
        'Node ekstrem',
        'Jumlah junction melewati ambang',
      ],
      baris: hasil.hasil.jamList.map((jam, i) => {
        const nilaiJunction = junction
          .map((n) => ({ id: n.id, v: hasil.hasil.nodes.get(n.id)?.[i] ?? null }))
          .filter(
            (x): x is { id: string; v: number } => x.v !== null && Number.isFinite(x.v),
          )
        const ekstrem = nilaiJunction.reduce<{ id: string; v: number } | null>(
          (best, cur) =>
            best === null ||
            (hasil.mode === 'umur' ? cur.v > best.v : cur.v < best.v)
              ? cur
              : best,
          null,
        )
        const melewati = nilaiJunction.filter((x) =>
          hasil.mode === 'umur' ? x.v > ambangHasil : x.v < ambangHasil,
        ).length
        return [
          labelJam(jam),
          fmtLaporan(ekstrem?.v, desimal),
          ekstrem?.id ?? '–',
          String(melewati),
        ]
      }),
    })
  }

  useEffect(() => {
    onBagianLaporan?.({
      id: 'kualitas-air',
      judul: 'Kualitas air',
      status: statusLaporan,
      peringatan: peringatanLaporan,
      baris: barisLaporan,
      tabel: tabelLaporan,
    })
  })

  return (
    <section id="panel-bagian-kualitas-air" aria-label="Kualitas air">
      <h2>
        <FlaskConical size={17} aria-hidden="true" /> Kualitas air
      </h2>
      <p className="sim-page-muted">
        Perkiraan umur air dan sisa klorin dari model extended period EPANET, bukan hasil
        pengukuran lapangan. Model asli dan hasil lain tidak berubah.
      </p>

      {modeAktif && hasil && (
        <div className="kualitas-mode">
          <p>
            Mode kualitas aktif: warna node menunjukkan{' '}
            {hasil.mode === 'umur' ? 'umur air' : 'sisa klorin'} pada{' '}
            {labelJam(hasil.hasil.jamList[indeks] ?? 0)}.
          </p>
          <button type="button" onClick={onKeluarMode}>
            <X size={15} aria-hidden="true" /> Keluar mode kualitas, kembali ke hasil dasar
          </button>
        </div>
      )}
      {!modeAktif && hasil && !hasilBasi && (
        <div className="kualitas-mode">
          <p>Hasil kualitas tersedia; warna peta saat ini hasil dasar.</p>
          <button type="button" onClick={onTampilkanMode}>
            <FlaskConical size={15} aria-hidden="true" /> Tampilkan hasil kualitas di peta
          </button>
        </div>
      )}
      {hasil && hasilBasi && (
        <p className="sim-page-peringatan">
          Model berubah setelah simulasi kualitas terakhir; hasilnya disembunyikan. Jalankan ulang
          untuk hasil terbaru.
        </p>
      )}

      <div className="kualitas-radio" role="radiogroup" aria-label="Mode kualitas air">
        <label className="sim-page-centang">
          <input
            type="radio"
            name="mode-kualitas"
            checked={mode === 'umur'}
            onChange={() => setMode('umur')}
          />
          Umur air (jam sejak air meninggalkan sumber)
        </label>
        <label className="sim-page-centang">
          <input
            type="radio"
            name="mode-kualitas"
            checked={mode === 'klorin'}
            onChange={() => setMode('klorin')}
          />
          Sisa klorin (mg/L)
        </label>
      </div>

      <p className="sim-page-muted">
        {polaPanelSah
          ? 'Pola demand memakai pola per jam yang sama dengan panel Simulasi 24 jam di atas (preset desa pagi–sore bila belum diubah di sana).'
          : 'Pola pada panel Simulasi 24 jam belum sah, jadi preset desa pagi–sore bawaan dipakai untuk simulasi kualitas ini.'}{' '}
        Pola yang sama berlaku untuk semua junction berdemand.
      </p>

      <div className="kualitas-dua-kolom">
        <label className="sim-page-field">
          Durasi (jam)
          <input
            type="number"
            step={1}
            min={1}
            max={DURASI_MAKS_KUALITAS_JAM}
            value={durasi === null ? '' : durasi}
            onChange={(e) => setDurasi(e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        <label className="sim-page-field">
          Langkah hidrolik
          <select value={langkah} onChange={(e) => setLangkah(Number(e.target.value))}>
            {PILIHAN_LANGKAH_KUALITAS_JAM.map((v) => (
              <option key={v} value={v}>
                {fmt(v)} jam
              </option>
            ))}
          </select>
        </label>
      </div>
      {mode === 'umur' && (
        <p className="sim-page-muted">
          Umur air butuh waktu simulasi panjang untuk stabil: jaringan dianggap terisi air berumur
          nol pada awal simulasi, jadi hasil awal terlalu muda. Bawaan 72 jam; perpanjang durasi
          bila umur node terjauh masih naik pada akhir simulasi.
        </p>
      )}

      {mode === 'klorin' && (
        <>
          <div className="kualitas-dua-kolom">
            <label className="sim-page-field">
              Konsentrasi sumber (mg/L)
              <input
                type="number"
                step={0.1}
                min={0}
                max={10}
                value={konsentrasi === null ? '' : konsentrasi}
                onChange={(e) =>
                  setKonsentrasi(e.target.value === '' ? null : Number(e.target.value))
                }
              />
            </label>
            <label className="sim-page-field">
              Peluruhan bulk (per hari)
              <input
                type="number"
                step={0.1}
                min={0}
                max={5}
                value={bulkDecay === null ? '' : bulkDecay}
                onChange={(e) => setBulkDecay(e.target.value === '' ? null : Number(e.target.value))}
              />
            </label>
          </div>
          <p className="sim-page-muted">
            Kedua nilai di atas adalah asumsi yang dapat diubah, bukan hasil pengukuran.
            Konsentrasi yang sama berlaku untuk semua reservoir (tangki hanya menjadi sumber bila
            model tidak punya reservoir, supaya pencampuran dan peluruhan di tangki tetap
            terhitung). Jaringan dianggap terisi air berkonsentrasi sumber pada awal simulasi.
            Peluruhan orde satu di badan air; peluruhan pada dinding pipa tidak dimodelkan.
          </p>
        </>
      )}

      <div className="kualitas-dua-kolom">
        <label className="sim-page-field">
          Ambang umur (jam, di atasnya didaftar)
          <input
            type="number"
            step={1}
            min={0}
            value={ambangUmur === null ? '' : ambangUmur}
            onChange={(e) => setAmbangUmur(e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        <label className="sim-page-field">
          Ambang klorin minimum (mg/L, di bawahnya didaftar)
          <input
            type="number"
            step={0.05}
            min={0}
            value={ambangKlorin === null ? '' : ambangKlorin}
            onChange={(e) =>
              setAmbangKlorin(e.target.value === '' ? null : Number(e.target.value))
            }
          />
        </label>
      </div>

      {kesalahan.length > 0 && (
        <div>
          {kesalahan.map((k) => (
            <p key={k} className="sim-page-peringatan">
              {k}
            </p>
          ))}
        </div>
      )}
      <div className="sim-page-aksi">
        <button
          type="button"
          disabled={berjalan || !adaModel || kesalahan.length > 0}
          onClick={() => onJalankan(opsi)}
        >
          <Play size={15} aria-hidden="true" />{' '}
          {berjalan
            ? 'Menjalankan…'
            : mode === 'umur'
              ? 'Jalankan umur air'
              : 'Jalankan sisa klorin'}
        </button>
      </div>
      {!adaModel && (
        <p className="sim-page-muted">
          Gambar atau muat model terlebih dahulu untuk menjalankan simulasi kualitas.
        </p>
      )}

      {hasil && !hasilBasi && ringkasan && (
        <div className="kualitas-hasil">
          <h3>
            Hasil {hasil.mode === 'umur' ? 'umur air' : 'sisa klorin'} pada{' '}
            {labelJam(hasil.hasil.jamList[indeks] ?? 0)}
          </h3>
          <ul className="sim-page-legenda" aria-label="Legenda warna node kualitas">
            {legenda.map((l) => (
              <li key={l.label}>
                <span
                  className="sim-page-swatch bulat"
                  style={{ background: l.warna }}
                  aria-hidden="true"
                />{' '}
                {l.label}
              </li>
            ))}
          </ul>

          <h3>Pemutar waktu</h3>
          <div className="kualitas-pemutar">
            <button
              type="button"
              aria-label={putar ? 'Jeda pemutar waktu kualitas' : 'Putar pemutar waktu kualitas'}
              onClick={() => {
                if (!putar && indeks >= jumlahTitik - 1) onIndeksWaktu(0)
                setPutar(!putar)
              }}
            >
              {putar ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              {putar ? 'Jeda' : 'Putar'}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(jumlahTitik - 1, 0)}
              step={1}
              value={indeks}
              aria-label="Titik waktu simulasi kualitas"
              onChange={(e) => {
                setPutar(false)
                onIndeksWaktu(Number(e.target.value))
              }}
            />
            <strong>{labelJam(hasil.hasil.jamList[indeks] ?? 0)}</strong>
          </div>
          <p className="sim-page-muted">
            {jumlahTitik} titik waktu terbaca dari solver, termasuk langkah peristiwa hidrolik di
            antara jam utuh. Hasil dibuka pada titik waktu terakhir.
            {!modeAktif && ' Aktifkan mode kualitas di atas supaya warna node mengikuti pemutar ini.'}
          </p>

          <h3>Ringkasan junction</h3>
          <dl className="sim-page-stat">
            <div>
              <dt>{hasil.mode === 'umur' ? 'Node tertua' : 'Klorin terendah'}</dt>
              <dd>
                {ringkasan.ekstrem
                  ? `${ringkasan.ekstrem.nodeId} ${fmt(ringkasan.ekstrem.nilai, desimal)} ${satuan}`
                  : '–'}
              </dd>
            </div>
            <div>
              <dt>
                {hasil.mode === 'umur'
                  ? `Di atas ambang ${fmt(ambangHasil, 0)} jam`
                  : `Di bawah ambang ${fmt(ambangHasil)} mg/L`}
              </dt>
              <dd>
                {ringkasan.daftarAmbang.length} dari {ringkasan.jumlahJunction} junction
              </dd>
            </div>
          </dl>
          {ringkasan.daftarAmbang.length > 0 ? (
            <ul className="kualitas-daftar">
              {ringkasan.daftarAmbang.map((d) => (
                <li key={d.nodeId}>
                  <button type="button" onClick={() => onFokusNode(d.nodeId)}>
                    {d.nodeId}: {fmt(d.nilai, desimal)} {satuan}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="sim-page-muted">
              Tidak ada junction yang melewati ambang pada titik waktu ini.
            </p>
          )}
          <p className="sim-page-muted">
            Klik node pada daftar untuk memusatkan peta padanya. Reservoir dan tangki tidak dinilai
            karena keduanya sumber air.
          </p>

          {junction.length > 0 && (
            <>
              <h3>Deret waktu node</h3>
              <label className="sim-page-field">
                Node untuk grafik {hasil.mode === 'umur' ? 'umur air' : 'sisa klorin'}
                <select value={nodeGrafikNilai} onChange={(e) => setNodeGrafik(e.target.value)}>
                  {junction.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                    </option>
                  ))}
                </select>
              </label>
              <GrafikDeret
                judul={`${hasil.mode === 'umur' ? 'Umur air' : 'Sisa klorin'} ${nodeGrafikNilai}`}
                satuan={satuan}
                jamList={hasil.hasil.jamList}
                nilai={hasil.hasil.nodes.get(nodeGrafikNilai) ?? []}
                indeks={indeks}
              />
            </>
          )}
        </div>
      )}

      <p className="sim-page-muted">
        Batas: hasil sangat bergantung pada pola demand, konsentrasi sumber, dan koefisien
        peluruhan yang diasumsikan; demand tetap dipenuhi penuh pada tekanan berapa pun (model
        demand EPANET bawaan), jadi daerah bertekanan negatif tetap terbaca teraliri. Gunakan
        sebagai perkiraan untuk menentukan titik pemeriksaan lapangan, bukan sebagai bukti mutu
        air.
      </p>
    </section>
  )
}
