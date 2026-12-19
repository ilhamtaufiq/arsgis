#!/usr/bin/env python3
"""Konversi SHP ARTESIS (Badan Geologi, Kementerian ESDM) menjadi GeoJSON.

Sumber unduhan ARTESIS tersimpan di server sebagai zip apa adanya
(/srv/arsgis/artesis-cianjur/). Skrip ini membaca zip itu langsung —
tanpa GDAL/ogr2ogr, hanya pustaka standar Python — dan menulis GeoJSON
yang disajikan frontend sebagai berkas statis:

    python3 scripts/konversi-artesis.py \
        /srv/arsgis/artesis-cianjur/cekungan-air-tanah-cianjur.zip \
        /srv/arsgis/artesis-cianjur/zona-konservasi-air-tanah-cianjur.zip

Hasil bawaan: web/public/data/artesis-cat.geojson dan
web/public/data/artesis-konservasi.geojson. Jalankan ulang skrip ini
setiap kali unduhan ARTESIS diperbarui, lalu commit hasilnya.

Kedua SHP berkoordinat WGS84 (GCS_WGS_1984), jadi tidak ada reproyeksi.
Koordinat dibulatkan 6 desimal (~0,1 m) dan cincin poligon disederhanakan
Douglas-Peucker dengan toleransi bawaan 0,00003 derajat (~3 m) supaya
berkas yang diunduh peramban tetap kecil; bentuk poligon pada skala peta
kabupaten tidak berubah. Atribut DBF dibawa apa adanya.
"""

import argparse
import json
import struct
import sys
import zipfile
from pathlib import Path


def baca_dbf(data: bytes) -> list[dict]:
    """Baca tabel DBF III menjadi daftar dict per baris."""
    jumlah_baris = struct.unpack_from("<I", data, 4)[0]
    panjang_header = struct.unpack_from("<H", data, 8)[0]
    panjang_baris = struct.unpack_from("<H", data, 10)[0]
    kolom = []
    pos = 32
    while data[pos] != 0x0D:
        nama = data[pos : pos + 11].split(b"\x00")[0].decode("ascii", "replace")
        tipe = chr(data[pos + 11])
        lebar = data[pos + 16]
        desimal = data[pos + 17]
        kolom.append((nama, tipe, lebar, desimal))
        pos += 32
    baris = []
    for i in range(jumlah_baris):
        awal = panjang_header + i * panjang_baris
        rekaman = data[awal : awal + panjang_baris]
        if not rekaman or rekaman[0:1] == b"*":  # baris terhapus
            baris.append(None)
            continue
        isi = {}
        geser = 1
        for nama, tipe, lebar, desimal in kolom:
            mentah = rekaman[geser : geser + lebar].decode("utf-8", "replace").strip()
            geser += lebar
            if mentah == "" or mentah.strip("*") == "":
                isi[nama] = None
            elif tipe in "NF":
                try:
                    nilai = float(mentah)
                except ValueError:
                    isi[nama] = mentah
                else:
                    isi[nama] = int(nilai) if desimal == 0 and nilai == int(nilai) else nilai
            elif tipe == "L":
                isi[nama] = mentah.lower() in ("t", "y", "1")
            else:
                isi[nama] = mentah
        baris.append(isi)
    return baris


def baca_shp_poligon(data: bytes) -> list[list[list[tuple[float, float]]]]:
    """Baca SHP tipe Polygon (5): daftar fitur, tiap fitur daftar cincin."""
    tipe = struct.unpack_from("<i", data, 32)[0]
    if tipe != 5:
        raise ValueError(f"tipe SHP {tipe} tidak didukung, hanya Polygon (5)")
    fitur = []
    pos = 100
    while pos + 8 <= len(data):
        panjang_kata = struct.unpack_from(">i", data, pos + 4)[0]
        awal = pos + 8
        akhir = awal + panjang_kata * 2
        tipe_rekaman = struct.unpack_from("<i", data, awal)[0]
        if tipe_rekaman == 0:  # Null shape
            fitur.append([])
        elif tipe_rekaman == 5:
            jumlah_bagian, jumlah_titik = struct.unpack_from("<2i", data, awal + 36)
            mulai_bagian = struct.unpack_from(f"<{jumlah_bagian}i", data, awal + 44)
            titik_awal = awal + 44 + 4 * jumlah_bagian
            titik = [
                struct.unpack_from("<2d", data, titik_awal + 16 * i) for i in range(jumlah_titik)
            ]
            cincin = []
            for b in range(jumlah_bagian):
                dari = mulai_bagian[b]
                sampai = mulai_bagian[b + 1] if b + 1 < jumlah_bagian else jumlah_titik
                cincin.append(titik[dari:sampai])
            fitur.append(cincin)
        else:
            raise ValueError(f"tipe rekaman SHP {tipe_rekaman} tidak didukung")
        pos = akhir
    return fitur


def _jarak_tegak_lurus(titik, a, b) -> float:
    (x, y), (x1, y1), (x2, y2) = titik, a, b
    dx, dy = x2 - x1, y2 - y1
    if dx == 0 and dy == 0:
        return ((x - x1) ** 2 + (y - y1) ** 2) ** 0.5
    t = max(0.0, min(1.0, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)))
    return ((x - (x1 + t * dx)) ** 2 + (y - (y1 + t * dy)) ** 2) ** 0.5


def sederhanakan(titik: list, toleransi: float) -> list:
    """Douglas-Peucker iteratif; titik ujung selalu dipertahankan."""
    if toleransi <= 0 or len(titik) <= 2:
        return titik
    simpan = [False] * len(titik)
    simpan[0] = simpan[-1] = True
    tumpukan = [(0, len(titik) - 1)]
    while tumpukan:
        awal, akhir = tumpukan.pop()
        if akhir <= awal + 1:
            continue
        terjauh, jarak_maks = None, toleransi
        for i in range(awal + 1, akhir):
            jarak = _jarak_tegak_lurus(titik[i], titik[awal], titik[akhir])
            if jarak > jarak_maks:
                terjauh, jarak_maks = i, jarak
        if terjauh is not None:
            simpan[terjauh] = True
            tumpukan.append((awal, terjauh))
            tumpukan.append((terjauh, akhir))
    return [t for t, s in zip(titik, simpan) if s]


def luas_cincin(cincin) -> float:
    """Luas bertanda cincin (shoelace). SHP: cincin luar searah jarum jam."""
    total = 0.0
    for (x1, y1), (x2, y2) in zip(cincin, cincin[1:] + cincin[:1]):
        total += x1 * y2 - x2 * y1
    return total / 2


def cincin_ke_poligon(cincin_daftar, toleransi: float):
    """Kelompokkan cincin SHP menjadi Polygon/MultiPolygon GeoJSON.

    Di SHP cincin luar berputar searah jarum jam (luas bertanda negatif)
    dan lubang berlawanan arah; lubang dipasangkan ke cincin luar yang
    memuat titik pertamanya. GeoJSON menginginkan arah sebaliknya
    (aturan tangan kanan), jadi tiap cincin dibalik.
    """
    luar, lubang = [], []
    for cincin in cincin_daftar:
        if len(cincin) < 4:
            continue
        (luar if luas_cincin(cincin) < 0 else lubang).append(cincin)
    if not luar:  # arah tidak konsisten: perlakukan semua sebagai cincin luar
        luar, lubang = lubang, []

    def di_dalam(titik, cincin) -> bool:
        x, y = titik
        hasil = False
        for (x1, y1), (x2, y2) in zip(cincin, cincin[1:] + cincin[:1]):
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                hasil = not hasil
        return hasil

    poligon = [[c] for c in luar]
    for lub in lubang:
        for poly in poligon:
            if di_dalam(lub[0], poly[0]):
                poly.append(lub)
                break
        else:
            poligon.append([lub])

    def rapikan(cincin):
        sederhana = sederhanakan(cincin, toleransi)
        koordinat = [[round(x, 6), round(y, 6)] for x, y in reversed(sederhana)]
        if koordinat[0] != koordinat[-1]:
            koordinat.append(koordinat[0])
        return koordinat

    hasil = [[rapikan(c) for c in poly] for poly in poligon]
    if len(hasil) == 1:
        return {"type": "Polygon", "coordinates": hasil[0]}
    return {"type": "MultiPolygon", "coordinates": hasil}


def konversi(zip_path: Path, toleransi: float) -> dict:
    with zipfile.ZipFile(zip_path) as z:
        nama = z.namelist()
        shp_nama = next(n for n in nama if n.lower().endswith(".shp"))
        dbf_nama = next(n for n in nama if n.lower().endswith(".dbf"))
        geometri = baca_shp_poligon(z.read(shp_nama))
        atribut = baca_dbf(z.read(dbf_nama))
    if len(geometri) != len(atribut):
        raise ValueError(
            f"{zip_path}: jumlah geometri {len(geometri)} != baris DBF {len(atribut)}"
        )
    fitur = []
    for cincin, props in zip(geometri, atribut):
        if not cincin or props is None:
            continue
        fitur.append(
            {
                "type": "Feature",
                "properties": props,
                "geometry": cincin_ke_poligon(cincin, toleransi),
            }
        )
    return {"type": "FeatureCollection", "features": fitur}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("cat_zip", type=Path, help="zip SHP Cekungan Air Tanah ARTESIS")
    parser.add_argument("konservasi_zip", type=Path, help="zip SHP Zona Konservasi ARTESIS")
    parser.add_argument(
        "--keluar",
        type=Path,
        default=Path(__file__).resolve().parent.parent / "web" / "public" / "data",
        help="folder keluaran GeoJSON (bawaan web/public/data)",
    )
    parser.add_argument(
        "--toleransi",
        type=float,
        default=0.00003,
        help="toleransi penyederhanaan derajat (bawaan 0.00003, ~3 m)",
    )
    args = parser.parse_args()
    args.keluar.mkdir(parents=True, exist_ok=True)
    for zip_path, nama_keluar in [
        (args.cat_zip, "artesis-cat.geojson"),
        (args.konservasi_zip, "artesis-konservasi.geojson"),
    ]:
        koleksi = konversi(zip_path, args.toleransi)
        tujuan = args.keluar / nama_keluar
        tujuan.write_text(
            json.dumps(koleksi, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
        )
        print(f"{tujuan}: {len(koleksi['features'])} fitur, {tujuan.stat().st_size} byte")
    return 0


if __name__ == "__main__":
    sys.exit(main())
