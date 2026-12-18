import { useEffect, useMemo, useState } from 'react'
import { Clock, Pause, Play, RotateCcw, X } from 'lucide-react'
import type { ModelEditor } from './editorModel'
import {
  DURASI_DEFAULT_JAM,
  LANGKAH_DEFAULT_JAM,
  PILIHAN_LANGKAH_JAM,
  POLA_DESA_PAGI_SORE,
  labelJam,
  rataRataPola,
  ringkasan24Jam,
  validasiOpsi24Jam,
  type HasilDeretWaktu,
  type KontrolPompa,
  type Opsi24Jam,
} from './simulasi24Jam'
import { fmtLaporan, type BagianLaporan, type TabelLaporan } from './laporanPdf'
import './simulasi24.css'

/**
 * Panel Simulasi 24 jam pada halaman simulasi (/simulasi): pola demand
 * per jam, durasi dan langkah hidrolik, kontrol pompa (level tangki
 * atau pola status per jam), grafik deret waktu, dan pemutar waktu
 * yang menggerakkan warna peta per titik waktu.
 *
 * Panel ini hanya tampilan dan masukan; logika pola, penyusunan .inp,
 * dan ringkasan ada di simulasi24Jam.ts, menjalankan EPANET-nya di
 * SimulasiPage. Simulasi berjalan pada berkas .inp turunan model:
 * model asli, hasil dasar steady-state, skenario, dan rekomendasi
 * tidak berubah. Selama mode 24 jam aktif peta diwarnai hasil pada
 * titik waktu terpilih; keluar mode mengembalikan warna hasil dasar.
 */

type Props = {
  model: ModelEditor
  /** Pola demand per jam; dimiliki SimulasiPage supaya panel kualitas air memakai pola yang sama. */
  pola: (number | null)[]
  onPola: (pola: (number | null)[]) => void
  hasil: HasilDeretWaktu | null
  /** Hasil ada tetapi model sudah berubah sejak dijalankan. */
  hasilBasi: boolean
  /** Peta sedang diwarnai hasil 24 jam pada titik waktu terpilih. */
  modeAktif: boolean
  indeksWaktu: number
  onIndeksWaktu: (indeks: number) => void
  berjalan: boolean
  onJalankan: (opsi: Opsi24Jam) => void
  onKeluarMode: () => void
  onTampilkanMode: () => void
  /** Menyerahkan data panel ini untuk laporan PDF; penerima hanya menulis ke ref. */
  onBagianLaporan?: (bagian: BagianLaporan) => void
}

type ModeKontrol = KontrolPompa['mode']

function fmt(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

export function GrafikDeret({
  judul,
  satuan,
  jamList,
  nilai,
  indeks,
}: {
  judul: string
  satuan: string
  jamList: number[]
  nilai: (number | null)[]
  indeks: number
}) {
  const LEBAR = 320
  const TINGGI = 110
  const MARGIN = { kiri: 44, kanan: 8, atas: 10, bawah: 20 }
  const sah = nilai.filter((v): v is number => v !== null && Number.isFinite(v))
  if (sah.length === 0 || jamList.length === 0) {
    return (
      <div className="sim24-grafik">
        <h4>{judul}</h4>
        <p className="sim-page-muted">Tidak ada nilai terbaca untuk pilihan ini.</p>
      </div>
    )
  }
  let min = Math.min(...sah)
  let maks = Math.max(...sah)
  if (maks - min < 1e-9) {
    min -= 0.5
    maks += 0.5
  } else {
    const pad = (maks - min) * 0.08
    min -= pad
    maks += pad
  }
  const jamMaks = jamList[jamList.length - 1] || 1
  const x = (jam: number) => MARGIN.kiri + (jam / jamMaks) * (LEBAR - MARGIN.kiri - MARGIN.kanan)
  const y = (v: number) =>
    MARGIN.atas + (1 - (v - min) / (maks - min)) * (TINGGI - MARGIN.atas - MARGIN.bawah)
  const titik = nilai
    .map((v, i) => (v === null ? null : `${x(jamList[i]).toFixed(1)},${y(v).toFixed(1)}`))
    .filter((p): p is string => p !== null)
    .join(' ')
  const nilaiKini = nilai[indeks] ?? null
  const jamKini = jamList[indeks] ?? 0
  return (
    <div className="sim24-grafik">
      <h4>
        {judul}: {fmt(nilaiKini)} {satuan} pada {labelJam(jamKini)}
      </h4>
      <svg
        viewBox={`0 0 ${LEBAR} ${TINGGI}`}
        role="img"
        aria-label={`${judul}, nilai pada ${labelJam(jamKini)} adalah ${fmt(nilaiKini)} ${satuan}, rentang ${fmt(Math.min(...sah))} sampai ${fmt(Math.max(...sah))} ${satuan}`}
      >
        <line x1={MARGIN.kiri} y1={y(min)} x2={LEBAR - MARGIN.kanan} y2={y(min)} className="sim24-kisi" />
        <line x1={MARGIN.kiri} y1={y(maks)} x2={LEBAR - MARGIN.kanan} y2={y(maks)} className="sim24-kisi" />
        <text x={MARGIN.kiri - 4} y={y(maks) + 3} textAnchor="end" className="sim24-sumbu">
          {fmt(Math.max(...sah), 1)}
        </text>
        <text x={MARGIN.kiri - 4} y={y(min) + 3} textAnchor="end" className="sim24-sumbu">
          {fmt(Math.min(...sah), 1)}
        </text>
        <text x={MARGIN.kiri} y={TINGGI - 6} className="sim24-sumbu">
          {labelJam(0)}
        </text>
        <text x={LEBAR - MARGIN.kanan} y={TINGGI - 6} textAnchor="end" className="sim24-sumbu">
          {labelJam(jamMaks)}
        </text>
        <polyline points={titik} className="sim24-garis" />
        {nilaiKini !== null && (
          <circle cx={x(jamKini)} cy={y(nilaiKini)} r={3.5} className="sim24-penanda" />
        )}
      </svg>
    </div>
  )
}

export function PanelSimulasi24Jam({
  model,
  pola,
  onPola,
  hasil,
  hasilBasi,
  modeAktif,
  indeksWaktu,
  onIndeksWaktu,
  berjalan,
  onJalankan,
  onKeluarMode,
  onTampilkanMode,
  onBagianLaporan,
}: Props) {
  const [durasi, setDurasi] = useState<number | null>(DURASI_DEFAULT_JAM)
  const [langkah, setLangkah] = useState<number>(LANGKAH_DEFAULT_JAM)
  const [modeKontrol, setModeKontrol] = useState<ModeKontrol>('tanpa')
  const [pompaId, setPompaId] = useState('')
  const [tangkiId, setTangkiId] = useState('')
  const [levelNyala, setLevelNyala] = useState<number | null>(null)
  const [levelMati, setLevelMati] = useState<number | null>(null)
  const [statusPerJam, setStatusPerJam] = useState<boolean[]>(() =>
    Array.from({ length: 24 }, (_, jam) => jam < 17 || jam >= 21),
  )
  const [nodeGrafik, setNodeGrafik] = useState('')
  const [tangkiGrafik, setTangkiGrafik] = useState('')
  const [pompaGrafik, setPompaGrafik] = useState('')
  const [putar, setPutar] = useState(false)

  const pompa = model.links.filter((l) => l.jenis === 'pompa')
  const tangki = model.nodes.filter((n) => n.jenis === 'tank')
  const junction = model.nodes.filter((n) => n.jenis === 'junction')
  const pompaNilai = pompa.some((l) => l.id === pompaId) ? pompaId : (pompa[0]?.id ?? '')
  const tangkiNilai = tangki.some((n) => n.id === tangkiId) ? tangkiId : (tangki[0]?.id ?? '')
  const tangkiTerpilih = tangki.find((n) => n.id === tangkiNilai)
  const rentangTangki = tangkiTerpilih?.tank
  const levelNyalaEfektif =
    levelNyala ??
    (rentangTangki
      ? Number((rentangTangki.levelMinM + 0.25 * (rentangTangki.levelMaksM - rentangTangki.levelMinM)).toFixed(2))
      : null)
  const levelMatiEfektif =
    levelMati ??
    (rentangTangki
      ? Number((rentangTangki.levelMinM + 0.75 * (rentangTangki.levelMaksM - rentangTangki.levelMinM)).toFixed(2))
      : null)

  const kontrol: KontrolPompa =
    modeKontrol === 'level'
      ? {
          mode: 'level',
          pompaId: pompaNilai,
          tangkiId: tangkiNilai,
          levelNyalaM: levelNyalaEfektif ?? Number.NaN,
          levelMatiM: levelMatiEfektif ?? Number.NaN,
        }
      : modeKontrol === 'pola-jam'
        ? { mode: 'pola-jam', pompaId: pompaNilai, statusPerJam }
        : { mode: 'tanpa' }
  const opsi: Opsi24Jam = {
    pola: pola.map((v) => v ?? -1),
    durasiJam: durasi ?? 0,
    langkahJam: langkah,
    kontrol,
  }
  const adaModel = model.nodes.length > 0 && model.links.length > 0
  const kesalahan = adaModel ? validasiOpsi24Jam(model, opsi) : []
  const rataRata = rataRataPola(opsi.pola)

  const ringkasan = useMemo(
    () => (hasil && !hasilBasi ? ringkasan24Jam(model, hasil) : null),
    [hasil, hasilBasi, model],
  )
  const jumlahTitik = hasil?.jamList.length ?? 0
  const indeks = Math.min(Math.max(indeksWaktu, 0), Math.max(jumlahTitik - 1, 0))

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

  const nodeGrafikNilai = junction.some((n) => n.id === nodeGrafik)
    ? nodeGrafik
    : (junction[0]?.id ?? '')
  const tangkiGrafikNilai = tangki.some((n) => n.id === tangkiGrafik)
    ? tangkiGrafik
    : (tangki[0]?.id ?? '')
  const pompaGrafikNilai = pompa.some((l) => l.id === pompaGrafik)
    ? pompaGrafik
    : (pompa[0]?.id ?? '')

  // Data panel ini untuk laporan PDF, dibangun dari props dan state saat
  // ini. Dikirim setiap render; penerima hanya menulis ke ref.
  const barisLaporan: string[] = [
    `Pola pengali demand 24 jam: ${pola
      .map(
        (v, jam) =>
          `${String(jam).padStart(2, '0')}.00: ${v === null ? 'belum diisi' : `x${fmtLaporan(v)}`}`,
      )
      .join('; ')}.`,
    rataRata !== null
      ? `Rata-rata pola: x${fmtLaporan(rataRata)}.`
      : 'Rata-rata pola: tidak dihitung karena pola belum sah.',
    `Durasi: ${durasi === null ? 'belum diisi' : `${fmtLaporan(durasi, 0)} jam`}.`,
    `Langkah hidrolik: ${fmtLaporan(langkah)} jam.`,
  ]
  if (pompa.length === 0) {
    barisLaporan.push('Mode kontrol pompa: tidak tersedia karena model tidak punya pompa.')
  } else if (modeKontrol === 'level') {
    barisLaporan.push(
      `Mode kontrol pompa: nyala/mati berdasar level tangki; pompa ${pompaNilai || 'belum ada'}; tangki acuan ${tangkiNilai || 'belum ada'}; level nyala efektif ${fmtLaporan(levelNyalaEfektif)} m; level mati efektif ${fmtLaporan(levelMatiEfektif)} m.`,
    )
  } else if (modeKontrol === 'pola-jam') {
    barisLaporan.push(
      `Mode kontrol pompa: pola status per jam; pompa ${pompaNilai || 'belum ada'}; status per jam ${statusPerJam
        .map((nyala, jam) => `${String(jam).padStart(2, '0')}.00 ${nyala ? 'nyala' : 'mati'}`)
        .join('; ')}.`,
    )
  } else {
    barisLaporan.push('Mode kontrol pompa: tanpa kontrol (pompa mengikuti keadaan model).')
  }
  barisLaporan.push(...kesalahan.map((k) => `Kesalahan validasi opsi: ${k}`))
  barisLaporan.push(
    hasil
      ? `Mode 24 jam aktif: ${modeAktif ? 'ya' : 'tidak'}; jam terpilih ${labelJam(hasil.jamList[indeks] ?? 0)}; ${jumlahTitik} titik waktu terbaca.`
      : 'Mode 24 jam aktif: tidak.',
    `Node grafik tekanan terpilih: ${nodeGrafikNilai || 'tidak ada junction'}; tangki grafik level terpilih: ${tangkiGrafikNilai || 'tidak ada tangki'}; pompa grafik debit terpilih: ${pompaGrafikNilai || 'tidak ada pompa'}.`,
  )

  let statusLaporan: string | undefined
  let peringatanLaporan: string | undefined
  const tabelLaporan: TabelLaporan[] = []
  if (!hasil) {
    statusLaporan = 'Belum dijalankan: simulasi 24 jam belum dijalankan pada sesi ini.'
  } else {
    if (hasilBasi) {
      peringatanLaporan =
        'HASIL 24 JAM BASI - model berubah setelah simulasi 24 jam dijalankan.'
      barisLaporan.push('Ringkasan tidak ditampilkan karena hasil basi.')
    } else if (ringkasan) {
      barisLaporan.push(
        ringkasan.tekananTerendah
          ? `Ringkasan tekanan terendah: ${fmtLaporan(ringkasan.tekananTerendah.nilaiM, 1)} m pada node ${ringkasan.tekananTerendah.nodeId} pukul ${labelJam(ringkasan.tekananTerendah.jam)}.`
          : 'Ringkasan tekanan terendah: tidak ada tekanan junction terbaca.',
      )
      if (ringkasan.levelTangki.length === 0) {
        barisLaporan.push('Ringkasan level tangki: model tidak punya tangki.')
      } else {
        barisLaporan.push(
          ...ringkasan.levelTangki.map(
            (t) =>
              `Ringkasan level tangki ${t.tangkiId}: awal ${fmtLaporan(t.awalM)} m, akhir ${fmtLaporan(t.akhirM)} m.`,
          ),
        )
      }
      if (ringkasan.jamOperasiPompa.length === 0) {
        barisLaporan.push('Ringkasan jam operasi pompa: model tidak punya pompa.')
      } else {
        barisLaporan.push(
          ...ringkasan.jamOperasiPompa.map(
            (p) => `Ringkasan jam operasi pompa ${p.pompaId}: ${fmtLaporan(p.jamOperasi, 1)} jam.`,
          ),
        )
      }
      barisLaporan.push(
        ...ringkasan.tangkiKosong.map(
          (t) =>
            `Tangki ${t.tangkiId} menyentuh level minimum pertama kali pada ${labelJam(t.jam)}.`,
        ),
        ...ringkasan.tangkiMeluber.map(
          (t) =>
            `Tangki ${t.tangkiId} menyentuh level maksimum pertama kali pada ${labelJam(t.jam)}.`,
        ),
      )
      if (
        ringkasan.levelTangki.length > 0 &&
        ringkasan.tangkiKosong.length === 0 &&
        ringkasan.tangkiMeluber.length === 0
      ) {
        barisLaporan.push('Tidak ada tangki yang menyentuh level minimum atau maksimum.')
      }
    }
    tabelLaporan.push({
      judul: `Hasil per titik waktu${hasilBasi ? ' (hasil basi)' : ''}`,
      kolom: [
        'Jam',
        'Tekanan junction terendah (m)',
        'Tekanan junction tertinggi (m)',
        ...(tangki.length > 0
          ? tangki.map((t) => `Level tangki ${t.id} (m)`)
          : ['Level tangki (m)']),
        'Status pompa',
      ],
      baris: hasil.jamList.map((jam, i) => {
        const tekanan = junction
          .map((n) => hasil.nodes.get(n.id)?.[i]?.tekananM ?? null)
          .filter((v): v is number => v !== null && Number.isFinite(v))
        return [
          labelJam(jam),
          fmtLaporan(tekanan.length > 0 ? Math.min(...tekanan) : null, 1),
          fmtLaporan(tekanan.length > 0 ? Math.max(...tekanan) : null, 1),
          ...(tangki.length > 0
            ? tangki.map((t) => fmtLaporan(hasil.nodes.get(t.id)?.[i]?.levelTangkiM))
            : ['-']),
          pompa.length > 0
            ? pompa
                .map((l) => {
                  const s = hasil.links.get(l.id)?.[i]?.status
                  return `${l.id}: ${s === null || s === undefined ? 'tidak terbaca' : s > 0 ? 'nyala' : 'mati'}`
                })
                .join('; ')
            : '-',
        ]
      }),
    })
  }

  useEffect(() => {
    onBagianLaporan?.({
      id: 'simulasi-24-jam',
      judul: 'Simulasi 24 jam',
      status: statusLaporan,
      peringatan: peringatanLaporan,
      baris: barisLaporan,
      tabel: tabelLaporan,
    })
  })

  return (
    <section id="panel-bagian-24-jam" aria-label="Simulasi 24 jam">
      <h2>
        <Clock size={17} aria-hidden="true" /> Simulasi 24 jam
      </h2>
      <p className="sim-page-muted">
        Extended period EPANET: demand tiap junction berdemand mengikuti pola pengali per jam,
        level tangki bergerak dari waktu ke waktu, dan warna peta dapat digerakkan mengikuti jam.
        Model asli dan hasil dasar steady-state tidak berubah.
      </p>

      {modeAktif && hasil && (
        <div className="sim24-mode">
          <p>
            Mode 24 jam aktif: warna peta menunjukkan hasil pada {labelJam(hasil.jamList[indeks] ?? 0)}.
          </p>
          <button type="button" onClick={onKeluarMode}>
            <X size={15} aria-hidden="true" /> Keluar mode 24 jam, kembali ke hasil dasar
          </button>
        </div>
      )}
      {!modeAktif && hasil && !hasilBasi && (
        <div className="sim24-mode">
          <p>Hasil 24 jam tersedia; warna peta saat ini hasil dasar.</p>
          <button type="button" onClick={onTampilkanMode}>
            <Clock size={15} aria-hidden="true" /> Tampilkan hasil 24 jam di peta
          </button>
        </div>
      )}
      {hasil && hasilBasi && (
        <p className="sim-page-peringatan">
          Model berubah setelah simulasi 24 jam terakhir; hasilnya disembunyikan. Jalankan ulang
          untuk hasil terbaru.
        </p>
      )}

      <h3>Pola demand per jam</h3>
      <p className="sim-page-muted">
        Pengali terhadap demand dasar junction. Preset desa pagi–sore di bawah adalah asumsi awal
        (rendah malam hari, puncak pagi dan sore), bukan hasil pengukuran; ubah per jam sesuai
        pola pemakaian setempat.
        {rataRata !== null &&
          ` Rata-rata pola saat ini ×${fmt(rataRata)}; demand dasar terbaca sebagai demand rata-rata harian bila rata-rata pola mendekati ×1,00.`}
      </p>
      <div className="sim24-pola-batang" aria-hidden="true">
        {pola.map((v, jam) => (
          <span
            key={jam}
            style={{ height: `${Math.min(((v ?? 0) / 2) * 100, 100)}%` }}
            title={`${String(jam).padStart(2, '0')}.00 ×${fmt(v)}`}
          />
        ))}
      </div>
      <div className="sim24-pola-grid">
        {pola.map((v, jam) => (
          <label key={jam} className="sim24-pola-sel">
            {String(jam).padStart(2, '0')}.00
            <input
              type="number"
              step={0.05}
              min={0}
              max={10}
              aria-label={`Pengali demand pukul ${String(jam).padStart(2, '0')}.00`}
              value={v === null ? '' : v}
              onChange={(e) =>
                onPola(
                  pola.map((lama, i) => (i === jam ? (e.target.value === '' ? null : Number(e.target.value)) : lama)),
                )
              }
            />
          </label>
        ))}
      </div>
      <div className="sim-page-aksi">
        <button type="button" onClick={() => onPola([...POLA_DESA_PAGI_SORE])}>
          <RotateCcw size={15} aria-hidden="true" /> Kembalikan preset desa pagi–sore
        </button>
      </div>

      <div className="sim24-dua-kolom">
        <label className="sim-page-field">
          Durasi (jam)
          <input
            type="number"
            step={1}
            min={1}
            max={72}
            value={durasi === null ? '' : durasi}
            onChange={(e) => setDurasi(e.target.value === '' ? null : Number(e.target.value))}
          />
        </label>
        <label className="sim-page-field">
          Langkah hidrolik
          <select value={langkah} onChange={(e) => setLangkah(Number(e.target.value))}>
            {PILIHAN_LANGKAH_JAM.map((v) => (
              <option key={v} value={v}>
                {fmt(v)} jam
              </option>
            ))}
          </select>
        </label>
      </div>

      <h3>Kontrol pompa</h3>
      {pompa.length === 0 ? (
        <p className="sim-page-muted">
          Model tidak punya pompa, jadi kontrol pompa tidak tersedia. Tambahkan pompa untuk memakai
          kontrol level tangki atau pola status per jam.
        </p>
      ) : (
        <>
          <div className="sim24-radio" role="radiogroup" aria-label="Mode kontrol pompa">
            <label className="sim-page-centang">
              <input
                type="radio"
                name="kontrol-pompa-24"
                checked={modeKontrol === 'tanpa'}
                onChange={() => setModeKontrol('tanpa')}
              />
              Tanpa kontrol (pompa mengikuti keadaan model)
            </label>
            <label className="sim-page-centang">
              <input
                type="radio"
                name="kontrol-pompa-24"
                checked={modeKontrol === 'level'}
                disabled={tangki.length === 0}
                onChange={() => setModeKontrol('level')}
              />
              Nyala/mati berdasar level tangki
            </label>
            <label className="sim-page-centang">
              <input
                type="radio"
                name="kontrol-pompa-24"
                checked={modeKontrol === 'pola-jam'}
                onChange={() => setModeKontrol('pola-jam')}
              />
              Pola status per jam
            </label>
          </div>
          {tangki.length === 0 && (
            <p className="sim-page-muted">
              Model tidak punya tangki, jadi kontrol berdasar level tidak tersedia; pola status per
              jam tetap bisa dipakai.
            </p>
          )}
          {modeKontrol !== 'tanpa' && (
            <label className="sim-page-field">
              Pompa yang dikontrol
              <select value={pompaNilai} onChange={(e) => setPompaId(e.target.value)}>
                {pompa.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.id} ({l.dari} ke {l.ke})
                  </option>
                ))}
              </select>
            </label>
          )}
          {modeKontrol === 'level' && tangki.length > 0 && (
            <>
              <label className="sim-page-field">
                Tangki acuan level
                <select
                  value={tangkiNilai}
                  onChange={(e) => {
                    setTangkiId(e.target.value)
                    setLevelNyala(null)
                    setLevelMati(null)
                  }}
                >
                  {tangki.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                      {n.tank ? ` (level ${fmt(n.tank.levelMinM, 1)}–${fmt(n.tank.levelMaksM, 1)} m)` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sim24-dua-kolom">
                <label className="sim-page-field">
                  Pompa nyala di bawah level (m)
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={levelNyalaEfektif === null ? '' : levelNyalaEfektif}
                    onChange={(e) => setLevelNyala(e.target.value === '' ? null : Number(e.target.value))}
                  />
                </label>
                <label className="sim-page-field">
                  Pompa mati di atas level (m)
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={levelMatiEfektif === null ? '' : levelMatiEfektif}
                    onChange={(e) => setLevelMati(e.target.value === '' ? null : Number(e.target.value))}
                  />
                </label>
              </div>
              <p className="sim-page-muted">
                Kontrol sederhana EPANET ([CONTROLS]) untuk satu pompa. Di antara kedua level itu
                pompa mempertahankan keadaan terakhirnya.
              </p>
            </>
          )}
          {modeKontrol === 'pola-jam' && (
            <>
              <p className="sim-page-muted">
                Ketuk jam untuk mengganti status pompa. Jam berwarna berarti pompa nyala pada jam
                itu; pola berulang tiap hari bila durasi lebih dari 24 jam.
              </p>
              <div className="sim24-status-grid">
                {statusPerJam.map((nyala, jam) => (
                  <button
                    key={jam}
                    type="button"
                    aria-pressed={nyala}
                    aria-label={`Pompa pukul ${String(jam).padStart(2, '0')}.00 ${nyala ? 'nyala' : 'mati'}`}
                    className={nyala ? 'nyala' : undefined}
                    onClick={() =>
                      setStatusPerJam((sebelum) => sebelum.map((lama, i) => (i === jam ? !lama : lama)))
                    }
                  >
                    {String(jam).padStart(2, '0')}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}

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
          <Play size={15} aria-hidden="true" /> {berjalan ? 'Menjalankan…' : 'Jalankan simulasi 24 jam'}
        </button>
      </div>
      {!adaModel && (
        <p className="sim-page-muted">Gambar atau muat model terlebih dahulu untuk menjalankan simulasi 24 jam.</p>
      )}

      {hasil && !hasilBasi && ringkasan && (
        <div className="sim24-hasil">
          <h3>Pemutar waktu</h3>
          <div className="sim24-pemutar">
            <button
              type="button"
              aria-label={putar ? 'Jeda pemutar waktu' : 'Putar pemutar waktu'}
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
              aria-label="Titik waktu simulasi 24 jam"
              onChange={(e) => {
                setPutar(false)
                onIndeksWaktu(Number(e.target.value))
              }}
            />
            <strong>{labelJam(hasil.jamList[indeks] ?? 0)}</strong>
          </div>
          <p className="sim-page-muted">
            {jumlahTitik} titik waktu terbaca dari solver, termasuk langkah peristiwa di antara jam
            utuh saat tangki menyentuh batas atau kontrol pompa bekerja.
            {!modeAktif && ' Aktifkan mode 24 jam di atas supaya warna peta mengikuti pemutar ini.'}
          </p>

          <h3>Ringkasan</h3>
          <dl className="sim-page-stat">
            <div>
              <dt>Tekanan terendah</dt>
              <dd>
                {ringkasan.tekananTerendah
                  ? `${ringkasan.tekananTerendah.nodeId} ${fmt(ringkasan.tekananTerendah.nilaiM, 1)} m pada ${labelJam(ringkasan.tekananTerendah.jam)}`
                  : '–'}
              </dd>
            </div>
            {ringkasan.levelTangki.map((t) => (
              <div key={t.tangkiId}>
                <dt>Level tangki {t.tangkiId}</dt>
                <dd>
                  awal {fmt(t.awalM)} m, akhir {fmt(t.akhirM)} m
                </dd>
              </div>
            ))}
            {ringkasan.jamOperasiPompa.map((p) => (
              <div key={p.pompaId}>
                <dt>Jam operasi pompa {p.pompaId}</dt>
                <dd>{fmt(p.jamOperasi, 1)} jam</dd>
              </div>
            ))}
          </dl>
          {ringkasan.tangkiKosong.map((t) => (
            <p key={`kosong-${t.tangkiId}`} className="sim-page-peringatan">
              Tangki {t.tangkiId} menyentuh level minimum (kosong menurut batas model) pertama kali
              pada {labelJam(t.jam)}. EPANET menahan level di batas itu; pasokan sesudahnya tidak
              lagi ditopang tangki.
            </p>
          ))}
          {ringkasan.tangkiMeluber.map((t) => (
            <p key={`meluber-${t.tangkiId}`} className="sim-page-peringatan">
              Tangki {t.tangkiId} menyentuh level maksimum (meluber menurut batas model) pertama kali
              pada {labelJam(t.jam)}. EPANET menahan level di batas itu, bukan menghitung luapan
              fisiknya.
            </p>
          ))}
          {ringkasan.levelTangki.length > 0 &&
            ringkasan.tangkiKosong.length === 0 &&
            ringkasan.tangkiMeluber.length === 0 && (
              <p className="sim-page-muted">Tidak ada tangki yang menyentuh level minimum atau maksimum.</p>
            )}

          <h3>Grafik deret waktu</h3>
          {junction.length > 0 && (
            <>
              <label className="sim-page-field">
                Node untuk grafik tekanan
                <select value={nodeGrafikNilai} onChange={(e) => setNodeGrafik(e.target.value)}>
                  {junction.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                    </option>
                  ))}
                </select>
              </label>
              <GrafikDeret
                judul={`Tekanan ${nodeGrafikNilai}`}
                satuan="m"
                jamList={hasil.jamList}
                nilai={(hasil.nodes.get(nodeGrafikNilai) ?? []).map((t) => t.tekananM)}
                indeks={indeks}
              />
            </>
          )}
          {tangki.length > 0 && (
            <>
              <label className="sim-page-field">
                Tangki untuk grafik level
                <select value={tangkiGrafikNilai} onChange={(e) => setTangkiGrafik(e.target.value)}>
                  {tangki.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.id}
                    </option>
                  ))}
                </select>
              </label>
              <GrafikDeret
                judul={`Level tangki ${tangkiGrafikNilai}`}
                satuan="m"
                jamList={hasil.jamList}
                nilai={(hasil.nodes.get(tangkiGrafikNilai) ?? []).map((t) => t.levelTangkiM)}
                indeks={indeks}
              />
            </>
          )}
          {pompa.length > 0 && (
            <>
              <label className="sim-page-field">
                Pompa untuk grafik debit
                <select value={pompaGrafikNilai} onChange={(e) => setPompaGrafik(e.target.value)}>
                  {pompa.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.id}
                    </option>
                  ))}
                </select>
              </label>
              <GrafikDeret
                judul={`Debit pompa ${pompaGrafikNilai}`}
                satuan="L/detik"
                jamList={hasil.jamList}
                nilai={(hasil.links.get(pompaGrafikNilai) ?? []).map((t) => t.debitLps)}
                indeks={indeks}
              />
            </>
          )}
        </div>
      )}

      <p className="sim-page-muted">
        Batas: pola yang sama berlaku untuk semua junction berdemand; kontrol hanya untuk satu
        pompa; demand tetap dipenuhi penuh pada tekanan berapa pun (model demand EPANET bawaan),
        jadi tekanan negatif berarti pasokan sebenarnya tidak mencukupi, bukan demand yang
        berkurang sendiri.
      </p>
    </section>
  )
}
