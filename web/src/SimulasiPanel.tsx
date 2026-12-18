import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Play, Save, Trash2, Upload } from 'lucide-react'
import { canSeeCustomerData, fetchFeatures, fetchMe, fetchNetworks } from './api'
import { KonfirmasiDialog } from './KonfirmasiDialog'
import {
  ASUMSI_DEFAULT,
  BBOX_CIANJUR,
  JENIS_FITUR_SIMULASI,
  InpTidakValid,
  KEKASARAN_HW,
  LEGENDA_KECEPATAN,
  bangunModel,
  hasilCsv,
  parseInp,
  petakanKeAset,
  terapkanElevasiDem,
  warnaTekanan,
  type AsumsiSimulasi,
  type ModelImpor,
  type ModelSimulasi,
  type OverlaySimulasi,
} from './simulasi'
import {
  ImporDuplikat,
  daftarSimulasi,
  detailSimulasi,
  hapusSimulasi,
  imporAsetEpanet,
  simpanSimulasi,
  type SimulasiTersimpan,
} from './simulasiApi'
import { ATRIBUSI_ELEVASI, ambilElevasi } from './elevasi'
import { useMapStore } from './store'
import './simulasi.css'

const LABEL_JENIS_ASET: Record<string, string> = {
  pipa: 'Pipa',
  reservoir: 'Reservoir',
  menara_air: 'Menara air',
  pompa: 'Pompa',
  valve: 'Katup (valve)',
  sr: 'Sambungan rumah',
}

type HasilJalan = {
  laporan: string
  ringkasan: {
    tekananMinM: number | null
    tekananMaksM: number | null
    kecepatanMaksMps: number | null
    pipaTercepat: string | null
  }
  csv: string
}

function unduh(nama: string, isi: string, mime = 'text/plain') {
  const url = URL.createObjectURL(new Blob([isi], { type: `${mime};charset=utf-8` }))
  const a = document.createElement('a')
  a.href = url
  a.download = nama
  a.click()
  URL.revokeObjectURL(url)
}

function fmt(n: number | null | undefined, desimal = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '–'
  return n.toFixed(desimal).replace('.', ',')
}

function overlayDariModel(model: ModelSimulasi, hasil: Awaited<ReturnType<typeof import('./epanetRun').jalankanEpanet>> | null): OverlaySimulasi {
  return {
    pipa: model.pipes.map((p) => ({
      id: p.id,
      label: p.nama ?? p.id,
      coords: p.coords.map(([lng, lat]) => [lat, lng] as [number, number]),
      kecepatanMps: hasil?.pipes.get(p.id)?.kecepatanMps ?? null,
      debitLps: hasil?.pipes.get(p.id)?.debitLps ?? null,
    })),
    node: model.nodes.map((n) => ({
      id: n.id,
      label: n.nama ?? n.id,
      lat: n.lat,
      lng: n.lng,
      tekananM: hasil?.nodes.get(n.id)?.tekananM ?? null,
      jenis: n.jenis,
    })),
  }
}

function overlayDariImpor(model: ModelImpor, hasil: Awaited<ReturnType<typeof import('./epanetRun').jalankanEpanet>> | null): OverlaySimulasi {
  const nodePerId = new Map(model.nodes.map((n) => [n.id, n]))
  return {
    pipa: model.links.flatMap((l) => {
      const a = nodePerId.get(l.dari)?.koordinat
      const b = nodePerId.get(l.ke)?.koordinat
      if (!a || !b) return []
      return [
        {
          id: l.id,
          label: l.id,
          coords: [a, ...l.vertices, b].map(([x, y]) => [y, x] as [number, number]),
          kecepatanMps: hasil?.pipes.get(l.id)?.kecepatanMps ?? null,
          debitLps: hasil?.pipes.get(l.id)?.debitLps ?? null,
        },
      ]
    }),
    node: model.nodes.flatMap((n) =>
      n.koordinat
        ? [
            {
              id: n.id,
              label: n.id,
              lat: n.koordinat[1],
              lng: n.koordinat[0],
              tekananM: hasil?.nodes.get(n.id)?.tekananM ?? null,
              jenis: n.jenis,
            },
          ]
        : [],
    ),
  }
}

export function SimulasiPanel() {
  const networkId = useMapStore((s) => s.networkId)
  const setNetwork = useMapStore((s) => s.setNetwork)
  const setOverlay = useMapStore((s) => s.setSimulasiOverlay)
  const queryClient = useQueryClient()

  const [mode, setMode] = useState<'unit' | 'impor'>('unit')
  const [asumsi, setAsumsi] = useState<AsumsiSimulasi>(ASUMSI_DEFAULT)
  const [berjalan, setBerjalan] = useState(false)
  const [galat, setGalat] = useState<string | null>(null)
  const [hasil, setHasil] = useState<HasilJalan | null>(null)
  const [namaSimpan, setNamaSimpan] = useState('')
  const [pesanSimpan, setPesanSimpan] = useState<string | null>(null)
  const [hapusTarget, setHapusTarget] = useState<SimulasiTersimpan | null>(null)

  const [impor, setImpor] = useState<{ namaFile: string; model: ModelImpor } | null>(null)
  const [unitTujuanImpor, setUnitTujuanImpor] = useState<number | null>(null)
  const [konfirmasiAset, setKonfirmasiAset] = useState(false)
  const [duplikat, setDuplikat] = useState<ImporDuplikat | null>(null)
  const [pesanImporAset, setPesanImporAset] = useState<string | null>(null)
  const berkasRef = useRef<HTMLInputElement>(null)

  // Lapisan hasil dibersihkan saat panel ditutup.
  useEffect(() => () => setOverlay(null), [setOverlay])

  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe })
  const bolehKelola = canSeeCustomerData(me.data ?? null)
  const networks = useQuery({ queryKey: ['networks'], queryFn: fetchNetworks })
  const units = useMemo(() => (networks.data ?? []).filter((n) => n.unit_spam_id !== null), [networks.data])
  const unitAktif = units.find((n) => n.id === networkId) ?? null

  const jenisDiminta = JENIS_FITUR_SIMULASI.filter((t) => bolehKelola || t !== 'sr')
  const fiturUnit = useQuery({
    queryKey: ['simulasi-fitur', networkId, bolehKelola],
    queryFn: ({ signal }) => fetchFeatures(networkId, BBOX_CIANJUR, jenisDiminta, signal),
    enabled: mode === 'unit' && networkId !== null,
  })

  const modelDasar = useMemo<ModelSimulasi | null>(() => {
    if (mode !== 'unit' || !fiturUnit.data || !unitAktif) return null
    return bangunModel(fiturUnit.data, asumsi, `Simulasi ${unitAktif.nama}`, {
      networkId: unitAktif.id,
      unitSpamId: unitAktif.unit_spam_id,
      namaUnit: unitAktif.nama,
    })
  }, [mode, fiturUnit.data, unitAktif, asumsi])

  // Junction turunan yang tidak punya elevasi dari aset terdekat diambilkan
  // dari DEM (batch), menggantikan asumsi 0 m. Gagal deteksi jatuh ke model
  // dasar dengan peringatan asalnya; simulasi tetap bisa dijalankan.
  const [modelDem, setModelDem] = useState<{ untuk: ModelSimulasi; model: ModelSimulasi } | null>(null)
  const [statusElevasi, setStatusElevasi] = useState<'diam' | 'memuat' | 'gagal'>('diam')
  useEffect(() => {
    if (!modelDasar) {
      setStatusElevasi('diam')
      return
    }
    const kosong = modelDasar.nodes.filter((n) => n.jenis === 'junction' && n.elevasiM === null)
    if (kosong.length === 0) {
      setStatusElevasi('diam')
      return
    }
    let batal = false
    setStatusElevasi('memuat')
    ambilElevasi(kosong.map((n) => ({ lat: n.lat, lng: n.lng })))
      .then((hasil) => {
        if (batal) return
        if (hasil.some((v) => v !== null)) {
          const perId = new Map(kosong.map((n, i) => [n.id, hasil[i]]))
          setModelDem({ untuk: modelDasar, model: terapkanElevasiDem(modelDasar, perId, asumsi) })
          setStatusElevasi('diam')
        } else {
          setStatusElevasi('gagal')
        }
      })
      .catch(() => {
        if (!batal) setStatusElevasi('gagal')
      })
    return () => {
      batal = true
    }
    // asumsi sudah tercermin di modelDasar; tidak perlu memicu ulang sendiri.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modelDasar])
  const model = modelDem && modelDem.untuk === modelDasar ? modelDem.model : modelDasar

  const tersimpan = useQuery({
    queryKey: ['simulasi-tersimpan', networkId],
    queryFn: () => daftarSimulasi(networkId as number),
    enabled: bolehKelola && networkId !== null,
  })

  function gantiMode(m: 'unit' | 'impor') {
    setMode(m)
    setHasil(null)
    setGalat(null)
    setPesanSimpan(null)
    setOverlay(null)
  }

  async function jalankan() {
    setBerjalan(true)
    setGalat(null)
    setHasil(null)
    try {
      const { jalankanEpanet } = await import('./epanetRun')
      if (mode === 'unit') {
        if (!model) return
        const h = await jalankanEpanet(
          model.inp,
          model.nodes.map((n) => n.id),
          model.pipes.map((p) => p.id),
        )
        setOverlay(overlayDariModel(model, h))
        setHasil(ringkasHasil(model, h))
      } else {
        if (!impor) return
        const m = impor.model
        const h = await jalankanEpanet(
          m.inp,
          m.nodes.map((n) => n.id),
          m.links.map((l) => l.id),
        )
        if (m.koordinatGeografis) setOverlay(overlayDariImpor(m, h))
        setHasil(ringkasHasilImpor(m, h))
      }
    } catch (e) {
      setGalat(
        `Simulasi gagal dijalankan: ${e instanceof Error ? e.message : String(e)}. Periksa peringatan model, lalu coba lagi.`,
      )
    } finally {
      setBerjalan(false)
    }
  }

  function ringkasHasil(
    m: ModelSimulasi,
    h: Awaited<ReturnType<typeof import('./epanetRun').jalankanEpanet>>,
  ): HasilJalan {
    const tekanan = m.nodes
      .filter((n) => n.jenis === 'junction')
      .map((n) => h.nodes.get(n.id)?.tekananM)
      .filter((v): v is number => v !== null && v !== undefined)
    const pipaHasil = m.pipes.map((p) => ({ p, r: h.pipes.get(p.id) }))
    const tercepat = pipaHasil.reduce<(typeof pipaHasil)[number] | null>(
      (best, cur) =>
        Math.abs(cur.r?.kecepatanMps ?? 0) > Math.abs(best?.r?.kecepatanMps ?? 0) ? cur : best,
      null,
    )
    return {
      laporan: h.laporan,
      ringkasan: {
        tekananMinM: tekanan.length ? Math.min(...tekanan) : null,
        tekananMaksM: tekanan.length ? Math.max(...tekanan) : null,
        kecepatanMaksMps: tercepat?.r?.kecepatanMps ?? null,
        pipaTercepat: tercepat ? (tercepat.p.nama ?? tercepat.p.id) : null,
      },
      csv: hasilCsv(
        m.nodes.map((n) => ({
          id: n.id,
          jenis: n.jenis,
          elevasiM: n.jenis === 'reservoir' ? n.headM : n.elevasiM,
          demandLps: h.nodes.get(n.id)?.demandLps ?? n.demandLps,
          tekananM: h.nodes.get(n.id)?.tekananM ?? null,
        })),
        m.pipes.map((p) => ({
          id: p.id,
          dari: p.dari,
          ke: p.ke,
          panjangM: p.panjangM,
          diameterMm: p.diameterMm,
          debitLps: h.pipes.get(p.id)?.debitLps ?? null,
          kecepatanMps: h.pipes.get(p.id)?.kecepatanMps ?? null,
        })),
      ),
    }
  }

  function ringkasHasilImpor(
    m: ModelImpor,
    h: Awaited<ReturnType<typeof import('./epanetRun').jalankanEpanet>>,
  ): HasilJalan {
    const tekanan = m.nodes
      .filter((n) => n.jenis === 'junction')
      .map((n) => h.nodes.get(n.id)?.tekananM)
      .filter((v): v is number => v !== null && v !== undefined)
    const linkHasil = m.links.map((l) => ({ l, r: h.pipes.get(l.id) }))
    const tercepat = linkHasil.reduce<(typeof linkHasil)[number] | null>(
      (best, cur) =>
        Math.abs(cur.r?.kecepatanMps ?? 0) > Math.abs(best?.r?.kecepatanMps ?? 0) ? cur : best,
      null,
    )
    return {
      laporan: h.laporan,
      ringkasan: {
        tekananMinM: tekanan.length ? Math.min(...tekanan) : null,
        tekananMaksM: tekanan.length ? Math.max(...tekanan) : null,
        kecepatanMaksMps: tercepat?.r?.kecepatanMps ?? null,
        pipaTercepat: tercepat?.l.id ?? null,
      },
      csv: hasilCsv(
        m.nodes.map((n) => ({
          id: n.id,
          jenis: n.jenis,
          elevasiM: n.jenis === 'reservoir' ? n.headM : n.elevasiM,
          demandLps: h.nodes.get(n.id)?.demandLps ?? n.demandLps,
          tekananM: h.nodes.get(n.id)?.tekananM ?? null,
        })),
        m.links.map((l) => ({
          id: l.id,
          dari: l.dari,
          ke: l.ke,
          panjangM: l.panjangM,
          diameterMm: l.diameterMm,
          debitLps: h.pipes.get(l.id)?.debitLps ?? null,
          kecepatanMps: h.pipes.get(l.id)?.kecepatanMps ?? null,
        })),
      ),
    }
  }

  async function pilihBerkas(file: File) {
    setGalat(null)
    setHasil(null)
    setPesanImporAset(null)
    setDuplikat(null)
    if (!file.name.toLowerCase().endsWith('.inp')) {
      setGalat('Berkas harus berekstensi .inp (model EPANET).')
      return
    }
    try {
      const teks = await file.text()
      const parsed = parseInp(teks)
      setImpor({ namaFile: file.name, model: parsed })
      setOverlay(parsed.koordinatGeografis ? overlayDariImpor(parsed, null) : null)
    } catch (e) {
      setImpor(null)
      setOverlay(null)
      setGalat(e instanceof InpTidakValid ? e.message : `Berkas tidak bisa dibaca: ${String(e)}`)
    }
  }

  const simpanMutasi = useMutation({
    mutationFn: async () => {
      const inp = mode === 'unit' ? model?.inp : impor?.model.inp
      if (!inp || networkId === null) throw new Error('Pilih unit SPAM tujuan penyimpanan dulu.')
      return simpanSimulasi({
        networkId,
        nama: namaSimpan.trim() || (mode === 'unit' ? `Simulasi ${unitAktif?.nama ?? ''}` : impor?.model.judul ?? 'Simulasi impor'),
        sumber: mode === 'unit' ? 'jaringan_arsgis' : 'impor_inp',
        inp,
        asumsi,
        ringkasan: {
          ...(hasil?.ringkasan ?? {}),
          peringatan: mode === 'unit' ? (model?.peringatan ?? []) : (impor?.model.peringatan ?? []),
          demand_total_lps: mode === 'unit' ? (model?.statistik.demandTotalLps ?? null) : null,
        },
      })
    },
    onSuccess: (s) => {
      setPesanSimpan(`Simulasi "${s.nama}" tersimpan untuk ${s.nama_unit ?? 'unit terpilih'}.`)
      setNamaSimpan('')
      queryClient.invalidateQueries({ queryKey: ['simulasi-tersimpan', networkId] })
    },
    onError: (e) => setPesanSimpan(e instanceof Error ? e.message : String(e)),
  })

  async function bukaTersimpan(id: number) {
    setGalat(null)
    try {
      const detail = await detailSimulasi(id)
      if (!detail.inp) throw new Error('Simulasi tersimpan tidak memuat teks .inp.')
      const parsed = parseInp(detail.inp)
      setAsumsi({ ...ASUMSI_DEFAULT, ...detail.asumsi })
      setMode('impor')
      setImpor({ namaFile: `${detail.nama}.inp`, model: parsed })
      setHasil(null)
      setOverlay(parsed.koordinatGeografis ? overlayDariImpor(parsed, null) : null)
      setPesanSimpan(`Simulasi "${detail.nama}" dibuka. Jalankan ulang untuk melihat hasil di peta.`)
    } catch (e) {
      setGalat(e instanceof Error ? e.message : String(e))
    }
  }

  const hapusMutasi = useMutation({
    mutationFn: (id: number) => hapusSimulasi(id),
    onSuccess: () => {
      setHapusTarget(null)
      queryClient.invalidateQueries({ queryKey: ['simulasi-tersimpan', networkId] })
    },
    onError: (e) => setPesanSimpan(e instanceof Error ? e.message : String(e)),
  })

  const asetImpor = useMemo(
    () => (impor && impor.model.koordinatGeografis ? petakanKeAset(impor.model) : null),
    [impor],
  )
  const unitTujuan = units.find((n) => n.id === (unitTujuanImpor ?? networkId)) ?? null

  const imporAsetMutasi = useMutation({
    mutationFn: async (izinkanGanda: boolean) => {
      if (!impor || !asetImpor || !unitTujuan) throw new Error('Pilih unit SPAM tujuan dulu.')
      return imporAsetEpanet({
        networkId: unitTujuan.id,
        namaFile: impor.namaFile,
        inp: impor.model.inp,
        izinkanGanda,
        aset: asetImpor.aset,
      })
    },
    onSuccess: (h) => {
      setKonfirmasiAset(false)
      setDuplikat(null)
      const rincian = Object.entries(h.per_jenis)
        .map(([jenis, jumlah]) => `${jumlah} ${LABEL_JENIS_ASET[jenis] ?? jenis}`)
        .join(', ')
      setPesanImporAset(
        `${h.ditulis} aset ditambahkan ke ${unitTujuan?.nama} (${rincian})` +
          (h.dilewati_luar_batas > 0
            ? `. ${h.dilewati_luar_batas} aset dilewati karena di luar batas desa unit.`
            : '.'),
      )
      if (unitTujuan) setNetwork(unitTujuan.id)
      queryClient.invalidateQueries({ queryKey: ['features'] })
      queryClient.invalidateQueries({ queryKey: ['simulasi-fitur'] })
    },
    onError: (e) => {
      setKonfirmasiAset(false)
      if (e instanceof ImporDuplikat) {
        setDuplikat(e)
      } else {
        setPesanImporAset(e instanceof Error ? e.message : String(e))
      }
    },
  })

  const bisaJalan =
    !berjalan &&
    (mode === 'unit' ? model !== null && model.kesalahan.length === 0 : impor !== null)
  const inpAktif = mode === 'unit' ? model?.inp : impor?.model.inp
  const namaBerkasDasar =
    mode === 'unit'
      ? `simulasi-${(unitAktif?.nama ?? 'unit').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : (impor?.namaFile.replace(/\.inp$/i, '') ?? 'model-impor')

  return (
    <div className="stack simulasi">
      <p className="panel-muted">
        Simulasi hidrolik EPANET steady-state berjalan di browser. Pipa diwarnai menurut kecepatan, node
        menurut tekanan. Hasil indikatif mengikuti asumsi di bawah. Untuk menggambar dan mengedit model
        sendiri, <a href="/simulasi">buka halaman simulasi</a>.
      </p>

      <div className="simulasi-tab" role="tablist" aria-label="Sumber model simulasi">
        <button type="button" role="tab" aria-selected={mode === 'unit'} onClick={() => gantiMode('unit')}>
          Jaringan unit SPAM
        </button>
        <button type="button" role="tab" aria-selected={mode === 'impor'} onClick={() => gantiMode('impor')}>
          Impor .inp
        </button>
      </div>

      {mode === 'unit' && (
        <>
          <label className="simulasi-field">
            Unit SPAM
            <select
              value={networkId === null ? '' : String(networkId)}
              onChange={(e) => {
                setNetwork(e.target.value === '' ? null : Number(e.target.value))
                setHasil(null)
                setOverlay(null)
              }}
            >
              <option value="">Pilih unit SPAM…</option>
              {units.map((n) => (
                <option key={n.id} value={n.id}>
                  {n.nama}
                </option>
              ))}
            </select>
          </label>
          {networkId === null && <p className="panel-muted">Pilih satu unit SPAM untuk menyusun model dari jaringannya.</p>}
          {fiturUnit.isPending && networkId !== null && <p className="panel-muted" role="status">Memuat jaringan unit…</p>}
          {fiturUnit.isError && <p className="panel-error" role="alert">{(fiturUnit.error as Error).message}</p>}
          {!bolehKelola && networkId !== null && (
            <p className="panel-muted">
              Peran Anda tidak membaca data sambungan rumah; isi jumlah SR manual pada asumsi agar demand terhitung.
            </p>
          )}
        </>
      )}

      {mode === 'impor' && (
        <>
          <input
            ref={berkasRef}
            type="file"
            accept=".inp"
            className="simulasi-file"
            aria-label="Pilih berkas .inp"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void pilihBerkas(f)
              e.target.value = ''
            }}
          />
          <button type="button" className="simulasi-btn" onClick={() => berkasRef.current?.click()}>
            <Upload size={16} aria-hidden="true" /> Pilih berkas .inp
          </button>
          {impor && (
            <p className="panel-muted">
              {impor.namaFile}: {impor.model.nodes.length} node, {impor.model.links.length} link. Judul model:{' '}
              {impor.model.judul}.
            </p>
          )}
          {impor?.model.peringatan.map((p) => (
            <p key={p} className="simulasi-peringatan">{p}</p>
          ))}
        </>
      )}

      {mode === 'unit' && model && (
        <>
          <dl className="simulasi-stat">
            <div><dt>Junction</dt><dd>{model.statistik.jumlahJunction}</dd></div>
            <div><dt>Sumber</dt><dd>{model.statistik.jumlahSumber}</dd></div>
            <div><dt>Ruas pipa</dt><dd>{model.statistik.jumlahPipa}</dd></div>
            <div><dt>Demand total</dt><dd>{fmt(model.statistik.demandTotalLps, 3)} L/detik</dd></div>
            <div><dt>SR teralokasi</dt><dd>{model.statistik.srTeralokasi}</dd></div>
          </dl>
          {model.kesalahan.map((k) => (
            <p key={k} className="panel-error" role="alert">{k}</p>
          ))}
          {model.peringatan.map((p) => (
            <p key={p} className="simulasi-peringatan">{p}</p>
          ))}
          {statusElevasi === 'memuat' && (
            <p className="panel-muted" role="status">
              Mendeteksi elevasi junction tanpa data dari DEM…
            </p>
          )}
          {statusElevasi === 'gagal' && (
            <p className="simulasi-peringatan">
              Deteksi elevasi DEM gagal (jaringan atau layanan tidak menjawab); junction tanpa elevasi
              tetap dianggap 0 m.
            </p>
          )}
          {model.statistik.elevasiDariDem > 0 && <p className="panel-muted">{ATRIBUSI_ELEVASI}</p>}
          {model.belumDimodelkan.length > 0 && (
            <p className="panel-muted">
              Belum dimodelkan hidroliknya:{' '}
              {model.belumDimodelkan.map((b) => `${b.jumlah} ${b.label}`).join(', ')}.
            </p>
          )}
        </>
      )}

      {mode === 'unit' && (
        <details className="simulasi-asumsi">
          <summary>Asumsi model</summary>
          <div className="simulasi-grid">
            <AngkaField label="Demand per SR (L/detik)" nilai={asumsi.demandPerSrLps} langkah={0.001}
              onChange={(v) => setAsumsi({ ...asumsi, demandPerSrLps: v ?? 0 })} />
            <AngkaField label="Jumlah SR manual" nilai={asumsi.jumlahSrManual} langkah={1}
              onChange={(v) => setAsumsi({ ...asumsi, jumlahSrManual: v })} />
            <AngkaField label="Diameter asumsi pipa kosong (mm)" nilai={asumsi.diameterAsumsiMm} langkah={5}
              onChange={(v) => setAsumsi({ ...asumsi, diameterAsumsiMm: v ?? 50 })} />
            <AngkaField label="Head sumber manual (m)" nilai={asumsi.headSumberManualM} langkah={1}
              onChange={(v) => setAsumsi({ ...asumsi, headSumberManualM: v })} />
            <AngkaField label="Toleransi snap ujung pipa (m)" nilai={asumsi.toleransiSnapM} langkah={0.5}
              onChange={(v) => setAsumsi({ ...asumsi, toleransiSnapM: v ?? 2 })} />
            <AngkaField label="Radius alokasi SR (m)" nilai={asumsi.radiusSrM} langkah={10}
              onChange={(v) => setAsumsi({ ...asumsi, radiusSrM: v ?? 100 })} />
            <AngkaField label="Radius sambungan sumber (m)" nilai={asumsi.radiusSumberM} langkah={10}
              onChange={(v) => setAsumsi({ ...asumsi, radiusSumberM: v ?? 100 })} />
          </div>
          <p className="panel-muted">
            Kekasaran Hazen-Williams per material:{' '}
            {Object.entries(KEKASARAN_HW).map(([m, c]) => `${m} ${c}`).join(', ')}, material tidak dikenal 130.
          </p>
        </details>
      )}

      <button type="button" className="simulasi-btn utama simulasi-jalan" disabled={!bisaJalan} onClick={() => void jalankan()}>
        <Play size={16} aria-hidden="true" /> {berjalan ? 'Menjalankan simulasi…' : 'Jalankan simulasi'}
      </button>
      {galat && <p className="panel-error" role="alert">{galat}</p>}

      {hasil && (
        <section aria-label="Hasil simulasi">
          <h3 className="panel-subhead">Hasil</h3>
          <dl className="simulasi-stat">
            <div><dt>Tekanan terendah</dt><dd>{fmt(hasil.ringkasan.tekananMinM, 1)} m</dd></div>
            <div><dt>Tekanan tertinggi</dt><dd>{fmt(hasil.ringkasan.tekananMaksM, 1)} m</dd></div>
            <div>
              <dt>Kecepatan tertinggi</dt>
              <dd>
                {fmt(hasil.ringkasan.kecepatanMaksMps)} m/detik
                {hasil.ringkasan.pipaTercepat ? ` (${hasil.ringkasan.pipaTercepat})` : ''}
              </dd>
            </div>
          </dl>
          <ul className="simulasi-legenda" aria-label="Legenda kecepatan pipa">
            {LEGENDA_KECEPATAN.map((l) => (
              <li key={l.label}>
                <span className="simulasi-swatch" style={{ background: l.warna }} aria-hidden="true" /> {l.label}
              </li>
            ))}
          </ul>
          <ul className="simulasi-legenda" aria-label="Legenda tekanan node">
            {[
              ['< 0 m', -1],
              ['0–10 m', 5],
              ['10–20 m', 15],
              ['20–40 m', 30],
              ['> 40 m', 50],
            ].map(([label, nilai]) => (
              <li key={label as string}>
                <span className="simulasi-swatch bulat" style={{ background: warnaTekanan(nilai as number) }} aria-hidden="true" />{' '}
                {label}
              </li>
            ))}
          </ul>
          <p className="panel-muted">Klik pipa atau node di peta untuk melihat debit, kecepatan, dan tekanannya.</p>
        </section>
      )}

      {inpAktif && (
        <div className="simulasi-aksi">
          <button type="button" className="simulasi-btn" onClick={() => unduh(`${namaBerkasDasar}.inp`, inpAktif)}>
            <Download size={16} aria-hidden="true" /> Unduh .inp
          </button>
          {hasil && (
            <>
              <button type="button" className="simulasi-btn" onClick={() => unduh(`${namaBerkasDasar}.rpt`, hasil.laporan)}>
                <Download size={16} aria-hidden="true" /> Unduh laporan .rpt
              </button>
              <button
                type="button"
                className="simulasi-btn"
                onClick={() => unduh(`${namaBerkasDasar}-hasil.csv`, hasil.csv, 'text/csv')}
              >
                <Download size={16} aria-hidden="true" /> Unduh hasil CSV
              </button>
            </>
          )}
        </div>
      )}

      {bolehKelola && inpAktif && (
        <section aria-label="Simpan ke unit SPAM">
          <h3 className="panel-subhead">Simpan ke unit SPAM</h3>
          {networkId === null ? (
            <p className="panel-muted">Pilih unit SPAM pada tab Jaringan unit SPAM sebagai tujuan penyimpanan.</p>
          ) : (
            <>
              <label className="simulasi-field">
                Nama simulasi
                <input
                  type="text"
                  value={namaSimpan}
                  maxLength={120}
                  placeholder={mode === 'unit' ? `Simulasi ${unitAktif?.nama ?? ''}` : impor?.model.judul}
                  onChange={(e) => setNamaSimpan(e.target.value)}
                />
              </label>
              <button
                type="button"
                className="simulasi-btn"
                disabled={simpanMutasi.isPending}
                onClick={() => simpanMutasi.mutate()}
              >
                <Save size={16} aria-hidden="true" />{' '}
                {simpanMutasi.isPending ? 'Menyimpan…' : `Simpan ke ${unitAktif?.nama ?? 'unit terpilih'}`}
              </button>
            </>
          )}
          {pesanSimpan && <p className="panel-muted" role="status">{pesanSimpan}</p>}
        </section>
      )}

      {bolehKelola && networkId !== null && (
        <section aria-label="Simulasi tersimpan unit ini">
          <h3 className="panel-subhead">Simulasi tersimpan {unitAktif ? `· ${unitAktif.nama}` : ''}</h3>
          {tersimpan.isPending && <p className="panel-muted">Memuat daftar…</p>}
          {tersimpan.isError && <p className="panel-error">{(tersimpan.error as Error).message}</p>}
          {tersimpan.data?.length === 0 && <p className="panel-muted">Belum ada simulasi tersimpan untuk unit ini.</p>}
          <ul className="simulasi-daftar">
            {(tersimpan.data ?? []).map((s) => (
              <li key={s.id}>
                <button type="button" className="simulasi-buka" onClick={() => void bukaTersimpan(s.id)}>
                  <strong>{s.nama}</strong>
                  <span>
                    {s.sumber === 'jaringan_arsgis' ? 'Jaringan arsgis' : s.sumber === 'gambar_sendiri' ? 'Gambar sendiri' : s.sumber === 'impor_peta' ? 'Impor peta' : 'Impor .inp'} · {s.dibuat_oleh} ·{' '}
                    {new Date(s.created_at).toLocaleDateString('id-ID')}
                  </span>
                </button>
                <button
                  type="button"
                  className="simulasi-hapus"
                  aria-label={`Hapus simulasi ${s.nama}`}
                  onClick={() => setHapusTarget(s)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {mode === 'impor' && impor && (
        <section aria-label="Jadikan aset unit SPAM">
          <h3 className="panel-subhead">Jadikan aset unit SPAM</h3>
          {!impor.model.koordinatGeografis ? (
            <p className="panel-muted">
              Tidak bisa dijadikan aset: koordinat berkas bukan bujur/lintang yang wajar, jadi geometri aset tidak
              bisa ditulis tanpa mengarang posisi.
            </p>
          ) : !bolehKelola ? (
            <p className="panel-muted">Menulis aset butuh peran operator atau admin.</p>
          ) : (
            <>
              <p className="panel-muted">
                Pratinjau aset dari model ini:{' '}
                {Object.entries(asetImpor?.perJenis ?? {})
                  .map(([jenis, jumlah]) => `${jumlah} ${LABEL_JENIS_ASET[jenis] ?? jenis}`)
                  .join(', ')}
                . Junction tanpa demand hanya menjadi ujung pipa. Aset existing tidak ditimpa.
              </p>
              <label className="simulasi-field">
                Unit SPAM tujuan
                <select
                  value={unitTujuan ? String(unitTujuan.id) : ''}
                  onChange={(e) => setUnitTujuanImpor(e.target.value === '' ? null : Number(e.target.value))}
                >
                  <option value="">Pilih unit SPAM…</option>
                  {units.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.nama}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="simulasi-btn"
                disabled={!unitTujuan || imporAsetMutasi.isPending}
                onClick={() => setKonfirmasiAset(true)}
              >
                Tambahkan ke unit SPAM
              </button>
              {duplikat && (
                <div>
                  <p className="panel-error" role="alert">{duplikat.message}</p>
                  <button
                    type="button"
                    className="simulasi-btn"
                    disabled={imporAsetMutasi.isPending}
                    onClick={() => imporAsetMutasi.mutate(true)}
                  >
                    Tetap impor lagi
                  </button>
                </div>
              )}
              {pesanImporAset && <p className="panel-muted" role="status">{pesanImporAset}</p>}
            </>
          )}
        </section>
      )}

      {konfirmasiAset && impor && asetImpor && unitTujuan && (
        <KonfirmasiDialog
          judul="Tambahkan aset ke unit SPAM?"
          pesan={
            `${asetImpor.aset.length} aset dari ${impor.namaFile} akan ditambahkan ke ${unitTujuan.nama}: ` +
            Object.entries(asetImpor.perJenis)
              .map(([jenis, jumlah]) => `${jumlah} ${LABEL_JENIS_ASET[jenis] ?? jenis}`)
              .join(', ') +
            '. Aset di luar batas desa unit dilewati dan dilaporkan. Aset existing tidak ditimpa atau dihapus. ' +
            'Bila berkas yang sama pernah diimpor, penulisan ditolak sampai Anda menyetujui impor ulang.'
          }
          labelAksi="Tambahkan aset"
          nada="utama"
          sibuk={imporAsetMutasi.isPending}
          onBatal={() => setKonfirmasiAset(false)}
          onKonfirmasi={() => imporAsetMutasi.mutate(false)}
        />
      )}
      {hapusTarget && (
        <KonfirmasiDialog
          judul="Hapus simulasi tersimpan?"
          pesan={`Simulasi "${hapusTarget.nama}" untuk ${hapusTarget.nama_unit ?? 'unit ini'} akan dihapus permanen.`}
          labelAksi="Hapus"
          nada="bahaya"
          sibuk={hapusMutasi.isPending}
          onBatal={() => setHapusTarget(null)}
          onKonfirmasi={() => hapusMutasi.mutate(hapusTarget.id)}
        />
      )}
    </div>
  )
}

function AngkaField({
  label,
  nilai,
  langkah,
  onChange,
}: {
  label: string
  nilai: number | null
  langkah: number
  onChange: (v: number | null) => void
}) {
  return (
    <label className="simulasi-field">
      {label}
      <input
        type="number"
        step={langkah}
        value={nilai === null ? '' : nilai}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
      />
    </label>
  )
}
