import { useEffect, useState } from 'react'
import { ArrowLeftRight, Download, Image as ImageIcon, MousePointerClick } from 'lucide-react'
import type { ModelEditor } from './editorModel'
import { fmtLaporan, type BagianLaporan } from './laporanPdf'
import { profilCsv, type ProfilJalur, type SegmenProfil, type TitikProfil } from './profilJalur'
import { buatSvgProfilGambar, unduhPngProfilGambar } from './profilGambar'
import type { JenisNode } from './simulasi'
import './profil-memanjang.css'

/**
 * Panel Profil memanjang pada halaman simulasi (/simulasi): memilih node
 * awal dan akhir, lalu menggambar potongan memanjang jalur terpendeknya
 * (elevasi node, head hidrolik, tekanan sisa) sebagai grafik SVG.
 *
 * Logika jalur dan profil ada di profilJalur.ts (murni, teruji unit);
 * komponen ini hanya tampilan. Hover/klik titik atau segmen grafik
 * menyorot dan memfokuskan elemen yang sama di peta lewat callback.
 */

export type PilihanProfil = { kind: 'node' | 'link'; id: string }
export type KeadaanHasilProfil = 'belum' | 'basi' | 'segar'

const LABEL_NODE: Record<JenisNode, string> = { junction: 'Junction', reservoir: 'Reservoir', tank: 'Tangki' }
const LABEL_SEGMEN: Record<SegmenProfil['jenis'], string> = { pipa: 'Pipa', pompa: 'Pompa', katup: 'Katup' }

function fmt(n: number | null | undefined, desimal = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

function fmtJarak(m: number): string {
  return `${Math.round(m).toLocaleString('id-ID')} m`
}

function unduh(nama: string, isi: string) {
  const url = URL.createObjectURL(new Blob([isi], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = nama
  a.click()
  URL.revokeObjectURL(url)
}

type Props = {
  model: ModelEditor
  /** Profil terhitung; null bila node awal/akhir belum lengkap dipilih. */
  profil: ProfilJalur | null
  awal: string | null
  akhir: string | null
  onAwal: (id: string | null) => void
  onAkhir: (id: string | null) => void
  /** Mode klik node di peta untuk memilih awal lalu akhir. */
  modePilih: boolean
  onModePilih: (aktif: boolean) => void
  keadaanHasil: KeadaanHasilProfil
  sorot: PilihanProfil | null
  onSorot: (pilihan: PilihanProfil | null) => void
  onFokus: (pilihan: PilihanProfil) => void
  namaBerkas: string
  /** Menyerahkan data panel ini untuk laporan PDF. */
  onBagianLaporan?: (bagian: BagianLaporan) => void
}

export function PanelProfilMemanjang({
  model,
  profil,
  awal,
  akhir,
  onAwal,
  onAkhir,
  modePilih,
  onModePilih,
  keadaanHasil,
  sorot,
  onSorot,
  onFokus,
  namaBerkas,
  onBagianLaporan,
}: Props) {
  const adaNode = (id: string | null) => id !== null && model.nodes.some((n) => n.id === id)
  const nilaiAwal = adaNode(awal) ? (awal as string) : ''
  const nilaiAkhir = adaNode(akhir) ? (akhir as string) : ''

  // Data panel untuk laporan PDF, diserahkan setiap render; penerima
  // hanya menulisnya ke ref, jadi tidak memicu render ulang.
  const labelNodeTerpilih = (id: string | null): string => {
    if (!id) return 'belum dipilih'
    const node = model.nodes.find((n) => n.id === id)
    if (!node) return `${id} (sudah tidak ada pada model)`
    return `${node.id}${node.nama ? ` (${node.nama})` : ''} (${LABEL_NODE[node.jenis]})`
  }
  const barisLaporan: string[] = [
    `Node awal terpilih: ${labelNodeTerpilih(awal)}.`,
    `Node akhir terpilih: ${labelNodeTerpilih(akhir)}.`,
    keadaanHasil === 'belum'
      ? 'Keadaan hasil simulasi: belum dijalankan, jadi profil hanya menampilkan elevasi tanpa head hidrolik dan tekanan sisa.'
      : keadaanHasil === 'basi'
        ? 'Keadaan hasil simulasi: basi karena model berubah, jadi head hidrolik dan tekanan sisa disembunyikan dan profil hanya menampilkan elevasi.'
        : 'Keadaan hasil simulasi: segar, jadi head hidrolik dan tekanan sisa mengikuti hasil simulasi terakhir.',
  ]
  if (modePilih) {
    barisLaporan.push(
      'Mode pilih di peta sedang aktif: klik node awal di peta, lalu klik node akhir.',
    )
  }
  let statusLaporan: string | undefined
  if (model.nodes.length < 2) {
    statusLaporan =
      'Belum dibuat: model memiliki kurang dari dua node, jadi node awal dan akhir belum lengkap dipilih.'
  } else if (!awal || !akhir || !profil) {
    statusLaporan = 'Belum dibuat: node awal dan akhir belum lengkap dipilih.'
  } else if (profil.keadaan === 'nodeSama') {
    statusLaporan = `Belum dibuat: node awal dan node akhir sama (${awal}), jadi tidak ada jalur profil.`
  } else if (profil.keadaan === 'nodeTidakAda') {
    statusLaporan = `Belum dibuat: node ${profil.id} sudah tidak ada pada model, jadi profil tidak dapat dibuat.`
  } else if (profil.keadaan === 'tidakAdaJalur') {
    statusLaporan = `Belum dibuat: tidak ada jalur topologi antara ${awal} dan ${akhir}, kedua node berada pada jaringan yang terputus.`
  }
  const profilOk =
    awal && akhir && profil && profil.keadaan === 'ok' ? profil : null
  if (profilOk) {
    barisLaporan.push(
      `Panjang total jalur: ${fmtLaporan(profilOk.panjangTotalM, 0)} m (${profilOk.titik.length} node, ${profilOk.segmen.length} segmen).`,
      `Titik tertinggi: ${profilOk.titikTertinggi.nodeId}${
        profilOk.titikTertinggi.nama ? ` (${profilOk.titikTertinggi.nama})` : ''
      } dengan elevasi ${fmtLaporan(profilOk.titikTertinggi.elevasiM, 1)} m.`,
      profilOk.tekananTerendah
        ? `Tekanan sisa terendah: ${profilOk.tekananTerendah.nodeId}${
            profilOk.tekananTerendah.nama ? ` (${profilOk.tekananTerendah.nama})` : ''
          } dengan ${fmtLaporan(profilOk.tekananTerendah.tekananM, 1)} m.`
        : keadaanHasil === 'segar'
          ? 'Tekanan sisa terendah: belum ada junction pada jalur ini dengan tekanan sisa pada hasil simulasi segar.'
          : 'Tekanan sisa terendah: belum ada data tekanan sisa pada jalur ini.',
    )
    if (keadaanHasil === 'segar' && profilOk.titik.some((t) => t.tekananM === null)) {
      barisLaporan.push(
        'Sebagian node pada jalur ini tidak punya tekanan pada hasil simulasi, jadi head hidroliknya kosong pada tabel titik.',
      )
    }
  }
  const bagianLaporan: BagianLaporan = {
    id: 'profil',
    judul: 'Profil memanjang',
    status: statusLaporan,
    baris: barisLaporan,
    profilTerpilih: profilOk
      ? {
          nodeIds: profilOk.titik.map((t) => t.nodeId),
          linkIds: profilOk.segmen.map((seg) => seg.linkId),
        }
      : undefined,
    tabel: profilOk
      ? [
          {
            judul: 'Titik profil',
            kolom: [
              'Node',
              'Jenis',
              'Jarak kumulatif (m)',
              'Elevasi (m)',
              'Tekanan sisa (m)',
              'Head hidrolik (m)',
            ],
            baris: profilOk.titik.map((t) => [
              t.nama ? `${t.nodeId} (${t.nama})` : t.nodeId,
              LABEL_NODE[t.jenis],
              fmtLaporan(t.jarakKumulatifM, 0),
              fmtLaporan(t.elevasiM, 1),
              fmtLaporan(t.tekananM, 1),
              fmtLaporan(t.headM, 1),
            ]),
          },
          {
            judul: 'Segmen profil',
            kolom: ['Link', 'Jenis', 'Dari ke', 'Panjang (m)', 'Diameter (mm)'],
            baris: profilOk.segmen.map((s) => [
              s.nama ? `${s.linkId} (${s.nama})` : s.linkId,
              LABEL_SEGMEN[s.jenis],
              `${s.dari} ke ${s.ke}`,
              fmtLaporan(s.panjangM, 0),
              fmtLaporan(s.diameterMm, 0),
            ]),
          },
        ]
      : [],
  }
  useEffect(() => {
    onBagianLaporan?.(bagianLaporan)
  })

  const pilihanNode = (label: string, nilai: string, onPilih: (id: string | null) => void) => (
    <label className="sim-page-field">
      {label}
      <select value={nilai} onChange={(e) => onPilih(e.target.value || null)}>
        <option value="">Pilih node</option>
        {model.nodes.map((n) => (
          <option key={n.id} value={n.id}>
            {n.id}
            {n.nama ? ` · ${n.nama}` : ''} ({LABEL_NODE[n.jenis]})
          </option>
        ))}
      </select>
    </label>
  )

  return (
    <section id="panel-bagian-profil" aria-label="Profil memanjang jalur">
      <h2>Profil memanjang</h2>
      <p className="sim-page-muted">
        Potongan memanjang jalur terpendek antara dua node menurut panjang link. Sumbu mendatar adalah
        jarak kumulatif dari node awal.
      </p>
      {model.nodes.length < 2 ? (
        <p className="sim-page-muted">Tambahkan minimal dua node yang terhubung untuk melihat profil jalur.</p>
      ) : (
        <>
          <div className="profil-pilih">
            {pilihanNode('Node awal', nilaiAwal, onAwal)}
            {pilihanNode('Node akhir', nilaiAkhir, onAkhir)}
          </div>
          <div className="sim-page-aksi profil-aksi">
            <button
              type="button"
              aria-pressed={modePilih}
              className={modePilih ? 'profil-mode-aktif' : undefined}
              onClick={() => onModePilih(!modePilih)}
            >
              <MousePointerClick size={15} aria-hidden="true" /> Pilih di peta
            </button>
            <button
              type="button"
              disabled={!awal && !akhir}
              onClick={() => {
                onAwal(akhir)
                onAkhir(awal)
              }}
            >
              <ArrowLeftRight size={15} aria-hidden="true" /> Tukar awal–akhir
            </button>
          </div>
          {modePilih && (
            <p className="sim-page-peringatan" role="status">
              Mode pilih profil aktif: klik node awal di peta, lalu klik node akhir. Klik tombol Pilih di
              peta lagi untuk keluar dari mode ini.
            </p>
          )}
          <IsiProfil
            profil={profil}
            awal={awal}
            akhir={akhir}
            keadaanHasil={keadaanHasil}
            sorot={sorot}
            onSorot={onSorot}
            onFokus={onFokus}
            namaBerkas={namaBerkas}
          />
        </>
      )}
    </section>
  )
}

function IsiProfil({
  profil,
  awal,
  akhir,
  keadaanHasil,
  sorot,
  onSorot,
  onFokus,
  namaBerkas,
}: {
  profil: ProfilJalur | null
  awal: string | null
  akhir: string | null
  keadaanHasil: KeadaanHasilProfil
  sorot: PilihanProfil | null
  onSorot: (pilihan: PilihanProfil | null) => void
  onFokus: (pilihan: PilihanProfil) => void
  namaBerkas: string
}) {
  const [galatGambar, setGalatGambar] = useState<string | null>(null)
  const [menyimpanGambar, setMenyimpanGambar] = useState(false)
  if (!awal || !akhir || !profil) {
    return (
      <p className="sim-page-muted">
        Pilih node awal dan node akhir dari daftar di atas, atau aktifkan Pilih di peta lalu klik dua node
        pada jaringan.
      </p>
    )
  }
  if (profil.keadaan === 'nodeSama') {
    return (
      <p className="sim-page-peringatan" role="status">
        Node awal dan node akhir sama ({awal}). Pilih node akhir yang berbeda untuk melihat profil jalurnya.
      </p>
    )
  }
  if (profil.keadaan === 'nodeTidakAda') {
    return (
      <p className="sim-page-peringatan" role="status">
        Node {profil.id} sudah tidak ada pada model. Pilih ulang node awal dan node akhir.
      </p>
    )
  }
  if (profil.keadaan === 'tidakAdaJalur') {
    return (
      <p className="sim-page-peringatan" role="status">
        Tidak ada jalur topologi antara {awal} dan {akhir}: kedua node berada pada jaringan yang terputus.
        Hubungkan dengan pipa, pompa, atau katup terlebih dahulu.
      </p>
    )
  }

  const sebagianTanpaTekanan =
    keadaanHasil === 'segar' && profil.titik.some((t) => t.tekananM === null)
  const simpanSebagaiGambar = async () => {
    setGalatGambar(null)
    setMenyimpanGambar(true)
    try {
      const dibuatPadaLabel = new Intl.DateTimeFormat('id-ID', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date())
      const svg = buatSvgProfilGambar(profil, { keadaan: keadaanHasil, dibuatPadaLabel })
      await unduhPngProfilGambar(svg, `${namaBerkas}-profil-${awal}-${akhir}.png`)
    } catch (e) {
      setGalatGambar(
        e instanceof Error
          ? `Gambar profil gagal disimpan: ${e.message}`
          : 'Gambar profil gagal disimpan.',
      )
    } finally {
      setMenyimpanGambar(false)
    }
  }

  return (
    <>
      {keadaanHasil === 'belum' && (
        <p className="sim-page-peringatan" role="status">
          Simulasi belum dijalankan, jadi grafik ini hanya profil elevasi. Garis head hidrolik dan tekanan
          sisa muncul setelah simulasi dijalankan.
        </p>
      )}
      {keadaanHasil === 'basi' && (
        <p className="sim-page-peringatan" role="status">
          Hasil simulasi basi karena model berubah, jadi garis head hidrolik dan tekanan sisa disembunyikan.
          Grafik ini hanya profil elevasi; jalankan ulang simulasi untuk hasil terbaru.
        </p>
      )}
      {sebagianTanpaTekanan && (
        <p className="sim-page-peringatan" role="status">
          Sebagian node pada jalur ini tidak punya tekanan pada hasil simulasi, jadi garis head terputus di
          node tersebut.
        </p>
      )}
      <dl className="sim-page-stat">
        <div>
          <dt>Panjang jalur</dt>
          <dd>{fmtJarak(profil.panjangTotalM)}</dd>
        </div>
        <div>
          <dt>Node / segmen</dt>
          <dd>
            {profil.titik.length} / {profil.segmen.length}
          </dd>
        </div>
        <div>
          <dt>Elevasi tertinggi</dt>
          <dd>
            {profil.titikTertinggi.nodeId} · {fmt(profil.titikTertinggi.elevasiM)} m
          </dd>
        </div>
        <div>
          <dt>Tekanan terendah</dt>
          <dd>
            {profil.tekananTerendah
              ? `${profil.tekananTerendah.nodeId} · ${fmt(profil.tekananTerendah.tekananM)} m`
              : '–'}
          </dd>
        </div>
      </dl>
      <GrafikProfil profil={profil} sorot={sorot} onSorot={onSorot} onFokus={onFokus} />
      <ul className="sim-page-legenda" aria-label="Legenda profil memanjang">
        <li>
          <span className="profil-swatch elevasi" aria-hidden="true" /> Elevasi node
        </li>
        <li>
          <span className="profil-swatch head" aria-hidden="true" /> Head hidrolik (elevasi + tekanan)
        </li>
        <li>
          <span className="profil-swatch tekanan" aria-hidden="true" /> Tekanan sisa
        </li>
      </ul>
      <p className="sim-page-muted">
        Arahkan atau klik titik dan segmen grafik untuk menyorot dan memfokuskan elemennya di peta.
      </p>
      <div className="sim-page-aksi">
        <button
          type="button"
          onClick={() => unduh(`${namaBerkas}-profil-${awal}-${akhir}.csv`, profilCsv(profil))}
        >
          <Download size={15} aria-hidden="true" /> Ekspor CSV profil
        </button>
        <button type="button" disabled={menyimpanGambar} onClick={() => void simpanSebagaiGambar()}>
          <ImageIcon size={15} aria-hidden="true" />{' '}
          {menyimpanGambar ? 'Menyimpan gambar...' : 'Simpan sebagai gambar'}
        </button>
      </div>
      {galatGambar && (
        <p className="sim-page-peringatan" role="alert">
          {galatGambar}
        </p>
      )}
    </>
  )
}

// ---------------------------------------------------------------------------
// Grafik SVG
// ---------------------------------------------------------------------------

const LEBAR = 680
const TINGGI = 320
const MARGIN = { kiri: 56, kanan: 16, atas: 30, bawah: 46 }

function GrafikProfil({
  profil,
  sorot,
  onSorot,
  onFokus,
}: {
  profil: Extract<ProfilJalur, { keadaan: 'ok' }>
  sorot: PilihanProfil | null
  onSorot: (pilihan: PilihanProfil | null) => void
  onFokus: (pilihan: PilihanProfil) => void
}) {
  const { titik, segmen, panjangTotalM } = profil
  const nilaiY = titik.flatMap((t) => (t.headM === null ? [t.elevasiM] : [t.elevasiM, t.headM]))
  const yMinMentah = Math.min(...nilaiY)
  const yMaksMentah = Math.max(...nilaiY)
  const rentang = Math.max(yMaksMentah - yMinMentah, 1)
  const bantalan = Math.max(rentang * 0.12, 1)
  const yMin = yMinMentah - bantalan
  const yMaks = yMaksMentah + bantalan

  const x = (jarakM: number) =>
    MARGIN.kiri + (panjangTotalM > 0 ? jarakM / panjangTotalM : 0) * (LEBAR - MARGIN.kiri - MARGIN.kanan)
  const y = (elevasiM: number) =>
    MARGIN.atas + (1 - (elevasiM - yMin) / (yMaks - yMin)) * (TINGGI - MARGIN.atas - MARGIN.bawah)

  const garisDari = (ambil: (t: TitikProfil) => number | null) => {
    // Garis terputus di titik tanpa nilai: mulai sub-garis baru sesudahnya.
    let d = ''
    let menyambung = false
    for (const t of titik) {
      const v = ambil(t)
      if (v === null) {
        menyambung = false
        continue
      }
      d += `${menyambung ? 'L' : 'M'}${x(t.jarakKumulatifM).toFixed(1)},${y(v).toFixed(1)} `
      menyambung = true
    }
    return d.trim()
  }

  const ticksY = [0, 1, 2, 3, 4].map((i) => yMin + ((yMaks - yMin) * i) / 4)
  const ticksX = [0, 1, 2, 3, 4].map((i) => (panjangTotalM * i) / 4)
  const jangkarTepi = (jarakM: number) =>
    jarakM <= panjangTotalM * 0.15 ? 'start' : jarakM >= panjangTotalM * 0.85 ? 'end' : 'middle'

  return (
    <div className="profil-grafik-bungkus">
      <svg
        className="profil-grafik"
        viewBox={`0 0 ${LEBAR} ${TINGGI}`}
        role="img"
        aria-label={`Grafik profil memanjang dari ${titik[0].nodeId} ke ${titik[titik.length - 1].nodeId}, panjang jalur ${fmtJarak(panjangTotalM)}`}
      >
        {ticksY.map((v) => (
          <g key={v}>
            <line
              x1={MARGIN.kiri}
              x2={LEBAR - MARGIN.kanan}
              y1={y(v)}
              y2={y(v)}
              className="profil-kisi"
            />
            <text x={MARGIN.kiri - 6} y={y(v) + 3} textAnchor="end" className="profil-sumbu">
              {fmt(v, 0)}
            </text>
          </g>
        ))}
        {ticksX.map((v) => (
          <text
            key={v}
            x={x(v)}
            y={TINGGI - MARGIN.bawah + 16}
            textAnchor="middle"
            className="profil-sumbu"
          >
            {fmtJarak(v)}
          </text>
        ))}
        <text x={MARGIN.kiri} y={14} className="profil-sumbu-judul">
          Elevasi / head (m)
        </text>
        <text x={LEBAR - MARGIN.kanan} y={TINGGI - 8} textAnchor="end" className="profil-sumbu-judul">
          Jarak kumulatif
        </text>

        {/* Tekanan sisa: jarak tegak antara elevasi dan head di tiap node. */}
        {titik.map(
          (t) =>
            t.headM !== null && (
              <line
                key={`tekanan-${t.nodeId}`}
                x1={x(t.jarakKumulatifM)}
                x2={x(t.jarakKumulatifM)}
                y1={y(t.elevasiM)}
                y2={y(t.headM)}
                className="profil-tekanan"
              />
            ),
        )}

        {/* Sasaran hover/klik segmen: garis lebar tak terlihat di atas garis elevasi. */}
        {segmen.map((s, i) => {
          const a = titik[i]
          const b = titik[i + 1]
          const aktif = sorot?.kind === 'link' && sorot.id === s.linkId
          return (
            <g key={s.linkId}>
              {aktif && (
                <line
                  x1={x(a.jarakKumulatifM)}
                  y1={y(a.elevasiM)}
                  x2={x(b.jarakKumulatifM)}
                  y2={y(b.elevasiM)}
                  className="profil-segmen-sorot"
                />
              )}
              <line
                x1={x(a.jarakKumulatifM)}
                y1={y(a.elevasiM)}
                x2={x(b.jarakKumulatifM)}
                y2={y(b.elevasiM)}
                className="profil-sasaran"
                onMouseEnter={() => onSorot({ kind: 'link', id: s.linkId })}
                onMouseLeave={() => onSorot(null)}
                onClick={() => onFokus({ kind: 'link', id: s.linkId })}
              >
                <title>
                  {LABEL_SEGMEN[s.jenis]} {s.linkId}
                  {s.nama ? ` · ${s.nama}` : ''} · {s.dari} → {s.ke} · panjang {fmtJarak(s.panjangM)}
                  {s.diameterMm !== null ? ` · diameter ${fmt(s.diameterMm, 0)} mm` : ''}
                </title>
              </line>
              <text
                x={x((s.jarakAwalM + s.jarakAkhirM) / 2)}
                y={Math.min(y(a.elevasiM), y(b.elevasiM)) + (i % 2 === 0 ? 18 : 32)}
                textAnchor="middle"
                className="profil-label-segmen"
              >
                {s.linkId}
                {s.diameterMm !== null ? ` · Ø${fmt(s.diameterMm, 0)}` : ` · ${LABEL_SEGMEN[s.jenis].toLowerCase()}`}
              </text>
            </g>
          )
        })}

        <path d={garisDari((t) => t.elevasiM)} className="profil-garis-elevasi" />
        <path d={garisDari((t) => t.headM)} className="profil-garis-head" />

        {titik.map((t, i) => {
          const aktif = sorot?.kind === 'node' && sorot.id === t.nodeId
          const tertinggi = profil.titikTertinggi.nodeId === t.nodeId
          const terendah = profil.tekananTerendah?.nodeId === t.nodeId
          return (
            <g key={t.nodeId}>
              {(tertinggi || terendah) && (
                <circle
                  cx={x(t.jarakKumulatifM)}
                  cy={y(t.elevasiM)}
                  r={10}
                  className={terendah ? 'profil-penanda-terendah' : 'profil-penanda-tertinggi'}
                />
              )}
              {t.headM !== null && (
                <circle cx={x(t.jarakKumulatifM)} cy={y(t.headM)} r={3.5} className="profil-titik-head" />
              )}
              <circle
                cx={x(t.jarakKumulatifM)}
                cy={y(t.elevasiM)}
                r={aktif ? 6 : 4.5}
                className={`profil-titik${aktif ? ' aktif' : ''}`}
              />
              <text
                x={x(t.jarakKumulatifM)}
                y={y(t.elevasiM) - (i % 2 === 0 ? 12 : 24)}
                textAnchor={jangkarTepi(t.jarakKumulatifM)}
                className="profil-label-node"
              >
                {t.nodeId}
              </text>
              {tertinggi && (
                <text
                  x={x(t.jarakKumulatifM)}
                  y={y(t.elevasiM) - 38}
                  textAnchor={jangkarTepi(t.jarakKumulatifM)}
                  className="profil-label-penanda"
                >
                  Tertinggi {fmt(t.elevasiM)} m
                </text>
              )}
              {terendah && (
                <text
                  x={x(t.jarakKumulatifM)}
                  y={y(t.elevasiM) + 46}
                  textAnchor={jangkarTepi(t.jarakKumulatifM)}
                  className="profil-label-penanda terendah"
                >
                  Tekanan terendah {fmt(t.tekananM)} m
                </text>
              )}
              <circle
                cx={x(t.jarakKumulatifM)}
                cy={y(t.elevasiM)}
                r={15}
                className="profil-sasaran-titik"
                tabIndex={0}
                role="button"
                aria-label={`Fokuskan node ${t.nodeId} di peta`}
                onMouseEnter={() => onSorot({ kind: 'node', id: t.nodeId })}
                onMouseLeave={() => onSorot(null)}
                onFocus={() => onSorot({ kind: 'node', id: t.nodeId })}
                onBlur={() => onSorot(null)}
                onClick={() => onFokus({ kind: 'node', id: t.nodeId })}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onFokus({ kind: 'node', id: t.nodeId })
                  }
                }}
              >
                <title>
                  {t.nodeId}
                  {t.nama ? ` · ${t.nama}` : ''} · {LABEL_NODE[t.jenis]} · jarak {fmtJarak(t.jarakKumulatifM)} ·
                  elevasi {fmt(t.elevasiM)} m
                  {t.tekananM !== null ? ` · tekanan sisa ${fmt(t.tekananM)} m · head ${fmt(t.headM)} m` : ''}
                </title>
              </circle>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
