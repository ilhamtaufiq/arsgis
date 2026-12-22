import { useEffect, useRef } from 'react'
import L from 'leaflet'
import type { FeatureCollection } from 'geojson'
import 'leaflet/dist/leaflet.css'
import { gayaPoligonDesa, type DesaGeo, type DesaProps } from './cakupanApi'
import { PUSAT_AWAL_PETA, ZOOM_AWAL_PETA, ZOOM_MAKS_PETA, type PilihanPetaDasar } from './petaDasar'
import { buatLapisanPetaDasar } from './PetaDasar'
import { formatPersen } from './format'
import { FEATURE_META } from './featureIcons'
import { markerIcon } from './featureMarker'
import { attachAsetEditing } from './asetEditing'
import { attachDrawing } from './drawing'
import { useMapStore } from './store'
import { warnaKecepatan, warnaTekanan } from './simulasi'
import { pasangPinLokasi, terbangKeLokasi } from './CariLokasi'
import type { Bbox, PipeFeature } from './types'
import {
  WARNA_CAT,
  popupCat,
  popupKonservasi,
  warnaZonaKonservasi,
  type PropertiCat,
  type PropertiKonservasi,
} from './artesis'
import type { LapisanDataAktif } from './LapisanData'
import { batasLabelKampung, kampungDiBbox, type DesaToponimi } from './toponimi'
import './toponimi.css'

/** Tampilan awal peta; juga tujuan reset saat pilihan unit dikosongkan. Sama dengan /simulasi. */
const AWAL = { center: PUSAT_AWAL_PETA, zoom: ZOOM_AWAL_PETA }

type Props = {
  features: PipeFeature[]
  /** Poligon desa dengan capaian SPM. Undefined selama belum dimuat. */
  desa?: DesaGeo
  showCakupan: boolean
  /** Desa unit yang dipilih. Peta dipusatkan ke batas desa ini saat unit berganti. */
  focusDesaId?: number | null
  /** Peta dasar terpilih (Peta/Satelit Esri), sama dengan /simulasi. */
  pilihanPetaDasar: PilihanPetaDasar
  /** Layer data tambahan: hillshade DEMNAS, CAT dan zona konservasi ARTESIS. */
  lapisanData: LapisanDataAktif
  /** GeoJSON Cekungan Air Tanah ARTESIS; undefined selama belum dimuat. */
  catGeo?: FeatureCollection
  /** GeoJSON Zona Konservasi ARTESIS; undefined selama belum dimuat. */
  konservasiGeo?: FeatureCollection
  /** GeoJSON cakupan layanan Perumdam hasil impor admin; kosong sampai diimpor. */
  perumdamGeo?: FeatureCollection
  /** Toponimi kampung RBI untuk label zoom dekat; undefined selama belum dimuat. */
  toponimi?: DesaToponimi[]
  onBboxChange: (bbox: Bbox) => void
}

function toBbox(map: L.Map): Bbox {
  const b = map.getBounds()
  return { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }
}

// Lebar pipa mengikuti diameter: 15 mm → 1.5 px, 150 mm → 6 px, di luar rentang itu dijepit.
function pipeWeight(diameterMm: number | null) {
  const d = diameterMm ?? 50
  return Math.min(6, Math.max(1.5, 1.5 + ((d - 15) * 4.5) / 135))
}

/** Teks tooltip fitur: nama (atau jenis bila tanpa nama) dan jenisnya. Nama dari input pengguna, di-escape. */
function tooltipFitur(p: PipeFeature['properties']): string {
  const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
  const jenis = FEATURE_META[p.feature_type].label
  const nama = p.nama ? esc(p.nama) : esc(jenis)
  return p.nama ? `<strong>${nama}</strong><br/><small>${esc(jenis)}</small>` : `<strong>${nama}</strong>`
}

function desaStyle(feature?: GeoJSON.Feature): L.PathOptions {
  const p = feature?.properties as DesaProps | undefined
  return gayaPoligonDesa(p?.cakupan_persen ?? null)
}

export function MapView({ features, desa, showCakupan, focusDesaId, pilihanPetaDasar, lapisanData, catGeo, konservasiGeo, perumdamGeo, toponimi, onBboxChange }: Props) {
  const container = useRef<HTMLDivElement>(null)
  const mapRef = useRef<L.Map | null>(null)
  const layerRef = useRef<L.GeoJSON | null>(null)
  const titikRef = useRef<L.LayerGroup | null>(null)
  const fiturRef = useRef<PipeFeature[]>([])
  // Lapisan klik tak terlihat di atas pipa: area sentuh pipa jauh lebih lebar dari garisnya.
  const hitRef = useRef<L.GeoJSON | null>(null)
  const desaLayerRef = useRef<L.GeoJSON | null>(null)
  const petaDasarRef = useRef<L.LayerGroup | null>(null)
  const pilihanPetaDasarRef = useRef(pilihanPetaDasar)
  pilihanPetaDasarRef.current = pilihanPetaDasar
  const petaDasarTerpasangRef = useRef<PilihanPetaDasar | null>(null)
  const simulasiRef = useRef<L.LayerGroup | null>(null)
  const hillshadeRef = useRef<L.TileLayer | null>(null)
  const catRef = useRef<L.GeoJSON | null>(null)
  const konservasiRef = useRef<L.GeoJSON | null>(null)
  const perumdamRef = useRef<L.GeoJSON | null>(null)
  const labelKampungRef = useRef<L.LayerGroup | null>(null)
  const toponimiRef = useRef<DesaToponimi[] | undefined>(toponimi)
  toponimiRef.current = toponimi
  const focus = useMapStore((s) => s.focus)
  const onBboxChangeRef = useRef(onBboxChange)
  onBboxChangeRef.current = onBboxChange

  useEffect(() => {
    if (!container.current) return
    const map = L.map(container.current, { center: AWAL.center, zoom: AWAL.zoom, zoomControl: false, maxZoom: ZOOM_MAKS_PETA })
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Perbesar', zoomOutTitle: 'Perkecil' }).addTo(map)
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(map)
    // Peta dasar bersama /simulasi; lapisan desa/fitur di pane overlay tetap di atasnya.
    petaDasarRef.current = buatLapisanPetaDasar(pilihanPetaDasarRef.current).addTo(map)
    petaDasarTerpasangRef.current = pilihanPetaDasarRef.current

    // Lapisan desa lebih dulu, supaya pipa dan titik selalu tergambar di atasnya.
    // Mode cek titik: klik di mana pun (termasuk di atas desa/fitur) menaruh pin cek,
    // bukan memilih desa/fitur. Mengembalikan true bila klik sudah ditangani mode ini.
    const klikCekTitik = (e: L.LeafletMouseEvent): boolean => {
      if (!useMapStore.getState().cekTitikAktif) return false
      L.DomEvent.stopPropagation(e)
      useMapStore.getState().setTitikCek({ lat: e.latlng.lat, lng: e.latlng.lng })
      return true
    }

    const desaLayer = L.geoJSON(undefined, {
      style: desaStyle,
      onEachFeature: (feature, l) => {
        const props = feature.properties as DesaProps
        l.bindTooltip(`${props.nama} · ${props.cakupan_persen === null ? 'tanpa target' : formatPersen(props.cakupan_persen)}`, {
          sticky: true,
          direction: 'top',
        })
        l.on('click', (e) => {
          if (klikCekTitik(e)) return
          L.DomEvent.stopPropagation(e)
          useMapStore.getState().selectDesa(props)
        })
        l.on('mouseover', () => (l as L.Path).setStyle({ weight: 3, opacity: 1 }))
        l.on('mouseout', () => (l as L.Path).setStyle(desaStyle(feature)))
        // Nama aksesibel untuk poligon: tanpa ini pembaca layar hanya mendengar
        // ratusan tombol tanpa nama. Alternatif keyboard: pencarian desa di
        // kotak cari (hasil berkelompok Desa) membuka kartu yang sama.
        l.on('add', () => {
          const el = (l as L.Path).getElement()
          if (!el) return
          el.setAttribute('role', 'button')
          el.setAttribute(
            'aria-label',
            `Desa ${props.nama}, Kecamatan ${props.kecamatan}, cakupan SPM ${props.cakupan_persen === null ? 'tanpa target' : formatPersen(props.cakupan_persen)}`,
          )
          el.setAttribute('tabindex', '-1')
        })
      },
    })

    // Hillshade DEMNAS dari backend; tile di luar cakupan transparan.
    // Berada di pane tile di atas peta dasar, di bawah lapisan data.
    const hillshade = L.tileLayer('/api/v1/demnas/hillshade/{z}/{x}/{y}', {
      attribution: 'Hillshade DEMNAS &copy; Ina-Geoportal, Badan Informasi Geospasial (BIG)',
      opacity: 0.55,
      minNativeZoom: 8,
      maxNativeZoom: 16,
      maxZoom: ZOOM_MAKS_PETA,
    })

    // Poligon air tanah ARTESIS. Klik membuka popup atribut; mode cek titik
    // tetap menang seperti pada poligon desa.
    const klikArtesis = (l: L.Layer) => (e: L.LeafletMouseEvent) => {
      if (klikCekTitik(e)) {
        l.closePopup()
        return
      }
      L.DomEvent.stopPropagation(e)
    }
    const catLayer = L.geoJSON(undefined, {
      style: { color: WARNA_CAT, weight: 2, fillColor: WARNA_CAT, fillOpacity: 0.08 },
      onEachFeature: (feature, l) => {
        l.bindPopup(popupCat(feature.properties as PropertiCat))
        l.on('click', klikArtesis(l))
      },
    })
    // Cakupan layanan Perumdam hasil impor admin (KAK tahap 6): poligon
    // ungu putus-putus, klik membuka nama wilayah, sumber, tanggal data.
    const perumdamLayer = L.geoJSON(undefined, {
      style: { color: '#6d28d9', weight: 2, dashArray: '6 4', fillColor: '#6d28d9', fillOpacity: 0.12 },
      onEachFeature: (feature, l) => {
        const p = feature.properties as {
          nama_wilayah?: string
          sumber?: string
          tanggal_data?: string
          luas_km2?: number
        }
        l.bindPopup(
          `<strong>${p.nama_wilayah ?? 'Cakupan Perumdam'}</strong><br/>Sumber: ${p.sumber ?? '-'}<br/>Tanggal data: ${p.tanggal_data ?? '-'}<br/>Luas pendekatan: ${p.luas_km2?.toLocaleString('id-ID', { maximumFractionDigits: 2 }) ?? '-'} km²`,
        )
        l.on('click', klikArtesis(l))
      },
    })
    const konservasiLayer = L.geoJSON(undefined, {
      style: (feature) => {
        const warna = warnaZonaKonservasi((feature?.properties as PropertiKonservasi | undefined)?.ZONA)
        return { color: warna, weight: 1.5, fillColor: warna, fillOpacity: 0.35 }
      },
      onEachFeature: (feature, l) => {
        l.bindPopup(popupKonservasi(feature.properties as PropertiKonservasi))
        l.on('click', klikArtesis(l))
      },
    })

    // Klik pada fitur tidak boleh ikut dianggap klik kosong di peta, dan tidak boleh menutup pilihan lain.
    const pilihFitur = (feature: PipeFeature, e: L.LeafletMouseEvent) => {
      if (klikCekTitik(e)) return
      // Saat menambah pipa, klik pada pipa yang ada dipakai sebagai titik jalur baru, jadi diteruskan ke peta.
      if (useMapStore.getState().editor?.kind === 'tambah') return
      L.DomEvent.stopPropagation(e)
      useMapStore.getState().select(feature)
    }

    const layer = L.geoJSON(undefined, {
      // Titik digambar terpisah dengan pengelompokan (lihat gambarTitik); lapisan ini hanya garis.
      filter: (feature) => feature.geometry.type !== 'Point',
      style: (feature) => {
        const p = (feature as PipeFeature).properties
        return {
          color: p.kondisi === 'perlu cek' ? '#d9603b' : '#1d4ed8',
          weight: pipeWeight(p.diameter_mm),
          lineCap: 'round',
          lineJoin: 'round',
        }
      },
      pointToLayer: (feature, latlng) => {
        const p = (feature as PipeFeature).properties
        return L.marker(latlng, { icon: markerIcon(p.feature_type, p.terlayani), keyboard: true })
      },
      onEachFeature: (feature, l) => {
        const p = (feature as PipeFeature).properties
        l.bindTooltip(tooltipFitur(p), { sticky: true, direction: 'top', opacity: 0.95 })
        l.on('click', (e) => pilihFitur(feature as PipeFeature, e))
      },
    }).addTo(map)

    // Pipa tipis sulit dikenai. Lapisan ini memberi area sentuh selebar 14 px, hanya untuk garis.
    const hit = L.geoJSON(undefined, {
      filter: (feature) => feature.geometry.type === 'LineString',
      style: { weight: 14, opacity: 0, lineCap: 'round', lineJoin: 'round' },
      onEachFeature: (feature, l) => {
        const p = (feature as PipeFeature).properties
        l.bindTooltip(tooltipFitur(p), { sticky: true, direction: 'top', opacity: 0.95 })
        l.on('click', (e) => pilihFitur(feature as PipeFeature, e))
      },
    }).addTo(map)

    const titik = L.layerGroup().addTo(map)
    const simulasiLayer = L.layerGroup().addTo(map)
    // Label nama kampung toponimi RBI, hanya zoom dekat dan di area tampil.
    const labelKampung = L.layerGroup().addTo(map)
    const gambarLabelKampung = () => {
      labelKampung.clearLayers()
      const dataset = toponimiRef.current
      if (!dataset) return
      const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
      const ukuran = map.getSize()
      const label = kampungDiBbox(dataset, toBbox(map), map.getZoom(), {
        petaDasar: pilihanPetaDasarRef.current,
        lebarPx: ukuran.x,
        tinggiPx: ukuran.y,
      })
      for (const k of label) {
        L.marker([k.lat, k.lon], {
          interactive: false,
          keyboard: false,
          icon: L.divIcon({
            className:
              pilihanPetaDasarRef.current === 'satelit-esri' ? 'label-kampung label-kampung-satelit' : 'label-kampung',
            html: `<span title="${esc(k.nama)}, Desa ${esc(k.desa)}, Kec. ${esc(k.kecamatan)}">${esc(k.nama)}</span>`,
            iconSize: [0, 0],
          }),
        }).addTo(labelKampung)
      }
      if (batasLabelKampung(map.getZoom(), pilihanPetaDasarRef.current) > 0) {
        map.attributionControl.addAttribution(
          'Nama kampung: toponimi RBI 25K BIG, cadangan Lapak GIS, edisi 2022',
        )
      } else {
        map.attributionControl.removeAttribution(
          'Nama kampung: toponimi RBI 25K BIG, cadangan Lapak GIS, edisi 2022',
        )
      }
    }
    map.on('moveend zoomend', gambarLabelKampung)

    map.on('click', (e) => {
      if (klikCekTitik(e)) return
      useMapStore.getState().select(null)
      useMapStore.getState().selectDesa(null)
    })
    map.on('moveend', () => onBboxChangeRef.current(toBbox(map)))
    onBboxChangeRef.current(toBbox(map))

    const detachDrawing = attachDrawing(map)
    const detachEditing = attachAsetEditing(map)

    mapRef.current = map
    layerRef.current = layer
    titikRef.current = titik
    hitRef.current = hit
    desaLayerRef.current = desaLayer
    simulasiRef.current = simulasiLayer
    hillshadeRef.current = hillshade
    catRef.current = catLayer
    konservasiRef.current = konservasiLayer
    perumdamRef.current = perumdamLayer
    labelKampungRef.current = labelKampung
    gambarLabelKampung()
    return () => {
      detachEditing()
      detachDrawing()
      map.remove()
      mapRef.current = null
      layerRef.current = null
      titikRef.current = null
      hitRef.current = null
      desaLayerRef.current = null
      simulasiRef.current = null
      hillshadeRef.current = null
      catRef.current = null
      konservasiRef.current = null
      perumdamRef.current = null
      labelKampungRef.current = null
      petaDasarRef.current = null
      petaDasarTerpasangRef.current = null
    }
  }, [])

  // Ganti peta dasar tanpa menyentuh lapisan data, pusat, atau zoom.
  useEffect(() => {
    const map = mapRef.current
    if (!map || !petaDasarRef.current || petaDasarTerpasangRef.current === pilihanPetaDasar) return
    const baru = buatLapisanPetaDasar(pilihanPetaDasar)
    baru.addTo(map)
    petaDasarRef.current.remove()
    petaDasarRef.current = baru
    petaDasarTerpasangRef.current = pilihanPetaDasar
    // Kepadatan label kampung bergantung peta dasar: gambar ulang.
    map.fire('moveend')
  }, [pilihanPetaDasar])

  useEffect(() => {
    const map = mapRef.current
    const desaLayer = desaLayerRef.current
    if (!map || !desaLayer) return
    if (showCakupan) {
      if (!map.hasLayer(desaLayer)) desaLayer.addTo(map)
      // Pastikan pipa tetap di atas poligon setelah lapisan desa ditambahkan ulang.
      layerRef.current?.bringToFront()
      hitRef.current?.bringToFront()
    } else {
      desaLayer.remove()
    }
  }, [showCakupan])

  useEffect(() => {
    const desaLayer = desaLayerRef.current
    if (!desaLayer) return
    desaLayer.clearLayers()
    if (desa) desaLayer.addData(desa as FeatureCollection)
    layerRef.current?.bringToFront()
    hitRef.current?.bringToFront()
  }, [desa])

  // Layer data tambahan dinyalakan/dimatikan tanpa menyentuh lapisan lain.
  // Poligon ARTESIS di atas poligon desa, pipa tetap paling atas.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const atur = (layer: L.Layer | null, nyala: boolean) => {
      if (!layer) return
      if (nyala && !map.hasLayer(layer)) layer.addTo(map)
      if (!nyala && map.hasLayer(layer)) layer.remove()
    }
    atur(hillshadeRef.current, lapisanData.hillshade)
    atur(konservasiRef.current, lapisanData.konservasi)
    atur(catRef.current, lapisanData.cat)
    atur(perumdamRef.current, lapisanData.perumdam)
    catRef.current?.bringToFront()
    layerRef.current?.bringToFront()
    hitRef.current?.bringToFront()
  }, [lapisanData])

  // Dataset toponimi tiba sesudah peta jadi: gambar ulang label kampung.
  useEffect(() => {
    mapRef.current?.fire('moveend')
  }, [toponimi])

  useEffect(() => {
    const layer = catRef.current
    if (!layer) return
    layer.clearLayers()
    if (catGeo) layer.addData(catGeo)
    layerRef.current?.bringToFront()
    hitRef.current?.bringToFront()
  }, [catGeo])

  useEffect(() => {
    const layer = konservasiRef.current
    if (!layer) return
    layer.clearLayers()
    if (konservasiGeo) layer.addData(konservasiGeo)
    catRef.current?.bringToFront()
    layerRef.current?.bringToFront()
    hitRef.current?.bringToFront()
  }, [konservasiGeo])

  useEffect(() => {
    const layer = perumdamRef.current
    if (!layer) return
    layer.clearLayers()
    if (perumdamGeo) layer.addData(perumdamGeo)
    catRef.current?.bringToFront()
    layerRef.current?.bringToFront()
    hitRef.current?.bringToFront()
  }, [perumdamGeo])

  // Unit dipilih: pusatkan ke batas desanya. Dilakukan sekali per pilihan, bukan saat poligon dimuat ulang.
  // Pilihan dikosongkan ("Semua unit SPAM"): kembali ke tampilan awal, supaya bbox dan fitur semua unit termuat lagi.
  const prevFocusDesaId = useRef<number | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    if (focusDesaId == null) {
      if (prevFocusDesaId.current != null) map.setView(AWAL.center, AWAL.zoom)
      prevFocusDesaId.current = null
      return
    }
    prevFocusDesaId.current = focusDesaId
    if (!desa) return
    const poligon = desa.features.find((f) => f.properties.id === focusDesaId)
    if (!poligon) return
    const bounds = L.geoJSON(poligon).getBounds()
    if (bounds.isValid()) map.fitBounds(bounds, { maxZoom: 16, padding: [40, 40] })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusDesaId])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !focus) return
    // Titik tunggal menghasilkan batas nol, jadi dibatasi zoom maksimum agar tidak terlalu dekat.
    map.fitBounds(L.geoJSON(focus).getBounds(), { maxZoom: 17, padding: [60, 60] })
  }, [focus])

  // Titik yang berdekatan dikelompokkan dalam sel piksel 64px pada zoom saat ini, supaya
  // ikon tidak menumpuk di zoom kabupaten. Klik kelompok memperbesar peta ke anggotanya.
  // Pada zoom >= 17 semua titik tampil sendiri-sendiri.
  const gambarTitik = () => {
    const map = mapRef.current
    const titik = titikRef.current
    if (!map || !titik) return
    titik.clearLayers()
    const zoom = map.getZoom()
    const grup = new Map<string, PipeFeature[]>()
    for (const f of fiturRef.current) {
      if (f.geometry.type !== 'Point') continue
      const [lng, lat] = f.geometry.coordinates
      const px = map.project([lat, lng], zoom)
      const kunci = zoom >= 17 ? `tunggal-${f.id}` : `${Math.floor(px.x / 64)}:${Math.floor(px.y / 64)}`
      grup.set(kunci, [...(grup.get(kunci) ?? []), f])
    }
    for (const anggota of grup.values()) {
      if (anggota.length === 1) {
        const f = anggota[0]
        const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates
        const m = L.marker([lat, lng], {
          icon: markerIcon(f.properties.feature_type, f.properties.terlayani),
          keyboard: true,
        })
        m.bindTooltip(tooltipFitur(f.properties), { sticky: true, direction: 'top', opacity: 0.95 })
        m.on('click', (e) => {
          if (useMapStore.getState().cekTitikAktif) {
            L.DomEvent.stopPropagation(e)
            useMapStore.getState().setTitikCek({ lat: e.latlng.lat, lng: e.latlng.lng })
            return
          }
          if (useMapStore.getState().editor?.kind === 'tambah') return
          L.DomEvent.stopPropagation(e)
          useMapStore.getState().select(f)
        })
        m.addTo(titik)
      } else {
        const latlngs = anggota.map((f) => {
          const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates
          return L.latLng(lat, lng)
        })
        const tengah = L.latLngBounds(latlngs).getCenter()
        const ikon = L.divIcon({
          className: 'klaster-titik',
          html: `<span>${anggota.length}</span>`,
          iconSize: [34, 34],
        })
        const m = L.marker(tengah, { icon: ikon, keyboard: true, title: `${anggota.length} fitur — klik untuk memperbesar` })
        m.bindTooltip(`${anggota.length} fitur di area ini — klik untuk memperbesar`, { direction: 'top' })
        m.on('click', (e) => {
          L.DomEvent.stopPropagation(e)
          if (useMapStore.getState().cekTitikAktif) {
            useMapStore.getState().setTitikCek({ lat: e.latlng.lat, lng: e.latlng.lng })
            return
          }
          map.fitBounds(L.latLngBounds(latlngs), { padding: [60, 60], maxZoom: Math.min(zoom + 3, 17) })
        })
        m.addTo(titik)
      }
    }
  }
  const gambarTitikRef = useRef(gambarTitik)
  gambarTitikRef.current = gambarTitik

  useEffect(() => {
    const layer = layerRef.current
    const hit = hitRef.current
    if (!layer || !hit) return
    fiturRef.current = features
    layer.clearLayers()
    hit.clearLayers()
    const collection: FeatureCollection = { type: 'FeatureCollection', features }
    layer.addData(collection)
    hit.addData(collection)
    gambarTitikRef.current()
    hit.bringToFront()
  }, [features])

  // Kelompok titik dihitung ulang tiap zoom berubah.
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    const ulang = () => gambarTitikRef.current()
    map.on('zoomend', ulang)
    return () => {
      map.off('zoomend', ulang)
    }
  }, [])

  // Tombol kontrol peta: tampilan awal dan lokasi saya.
  const perintahPeta = useMapStore((s) => s.perintahPeta)
  useEffect(() => {
    const map = mapRef.current
    if (!map || !perintahPeta) return
    if (perintahPeta.jenis === 'awal') {
      map.setView(AWAL.center, AWAL.zoom)
    } else {
      map.locate({ setView: true, maxZoom: 16 })
      map.once('locationerror', () => {
        window.alert('Lokasi tidak bisa ditentukan. Periksa izin lokasi di browser.')
      })
    }
  }, [perintahPeta])

  // Pin titik yang sedang dicek, mengikuti pilihan titik di store.
  const titikCek = useMapStore((s) => s.titikCek)
  const cekTitikAktif = useMapStore((s) => s.cekTitikAktif)
  const pinRef = useRef<L.Marker | null>(null)
  useEffect(() => {
    const map = mapRef.current
    if (!map) return
    pinRef.current?.remove()
    pinRef.current = null
    if (cekTitikAktif && titikCek) {
      pinRef.current = L.marker([titikCek.lat, titikCek.lng], {
        icon: L.divIcon({ className: '', html: '<div class="cek-titik-pin" aria-hidden="true"></div>', iconSize: [30, 30], iconAnchor: [15, 28] }),
        keyboard: false,
        interactive: false,
      }).addTo(map)
    }
  }, [cekTitikAktif, titikCek])

  // Pin hasil cari lokasi: peta terbang ke titiknya, pin lama diganti pin baru.
  const lokasiPin = useMapStore((s) => s.lokasiPin)
  const lokasiPinRef = useRef<L.Marker | null>(null)
  useEffect(() => {
    const map = mapRef.current
    lokasiPinRef.current?.remove()
    lokasiPinRef.current = null
    if (!map || !lokasiPin) return
    const marker = pasangPinLokasi(map, lokasiPin, () => useMapStore.getState().setLokasiPin(null))
    lokasiPinRef.current = marker
    terbangKeLokasi(map, lokasiPin, marker)
    return () => {
      marker.remove()
      if (lokasiPinRef.current === marker) lokasiPinRef.current = null
    }
  }, [lokasiPin])

  // Lapisan hasil simulasi EPANET / jaringan impor .inp: pipa diwarnai menurut
  // kecepatan, node menurut tekanan. Klik menampilkan nilai pada tooltip.
  const simulasiOverlay = useMapStore((s) => s.simulasiOverlay)
  useEffect(() => {
    const grup = simulasiRef.current
    if (!grup) return
    grup.clearLayers()
    if (!simulasiOverlay) return
    const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
    for (const pipa of simulasiOverlay.pipa) {
      const garis = L.polyline(pipa.coords, {
        color: warnaKecepatan(pipa.kecepatanMps),
        weight: 5,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      })
      const detail =
        pipa.kecepatanMps === null
          ? 'belum disimulasikan'
          : `kecepatan ${Math.abs(pipa.kecepatanMps).toFixed(2).replace('.', ',')} m/detik` +
            (pipa.debitLps === null ? '' : `, debit ${Math.abs(pipa.debitLps).toFixed(2).replace('.', ',')} L/detik`)
      garis.bindTooltip(`<strong>${esc(pipa.label)}</strong><br/><small>${detail}</small>`, { sticky: true, direction: 'top' })
      garis.addTo(grup)
    }
    for (const node of simulasiOverlay.node) {
      const titikNode = L.circleMarker([node.lat, node.lng], {
        radius: node.jenis === 'junction' ? 5 : 8,
        color: '#fff',
        weight: 1.5,
        fillColor: warnaTekanan(node.tekananM),
        fillOpacity: 0.95,
      })
      const detail =
        node.tekananM === null
          ? node.jenis
          : `${node.jenis}, tekanan ${node.tekananM.toFixed(1).replace('.', ',')} m`
      titikNode.bindTooltip(`<strong>${esc(node.label)}</strong><br/><small>${detail}</small>`, { sticky: true, direction: 'top' })
      titikNode.addTo(grup)
    }
  }, [simulasiOverlay])

  return <div ref={container} className="map" style={cekTitikAktif ? { cursor: 'crosshair' } : undefined} />
}
