#!/usr/bin/env python3
"""Konversi toponimi kampung RBI Kabupaten Cianjur menjadi JSON ringkas.

Sumber: arsip RBI 25K cadangan Lapak GIS (data BIG edisi 31 Desember
2022, dikemas ulang September 2025), tersimpan di server sebagai
/srv/arsgis/rbi-cianjur/cianjur-jawa-barat-25k-arsip2.zip. Skrip ini
membaca zip itu langsung — hanya pustaka standar Python:

    python3 scripts/konversi-toponimi-rbi.py \
        /srv/arsgis/rbi-cianjur/cianjur-jawa-barat-25k-arsip2.zip

Cara kerja:
- Batas desa diambil dari ADMINISTRASI_AR_DESAKEL, difilter
  KDBBPS = 3203 (Kabupaten Cianjur): 360 desa/kelurahan, 32 kecamatan.
- Titik TOPONIMI_PT_25K berjenis "Permukiman dan Tempat Kegiatan"
  dikaitkan ke desa dengan point-in-polygon terhadap batas desa RBI
  itu (atribut toponimi tidak memuat desa). Titik di luar Cianjur
  dibuang; nama ganda dalam satu desa disisakan satu.
- Hasil web/public/data/toponimi-kampung.json: daftar 360 desa
  (termasuk desa tanpa nama kampung, tampil jujur kosong) berisi
  nama kampung dan koordinatnya, untuk pilihan dusun form pelanggan,
  label peta, dan pencarian kampung.

Atribusi wajib di aplikasi: data RBI bersumber dari Badan Informasi
Geospasial (BIG), cadangan unduhan Lapak GIS, edisi data 2022.
Nama kampung RBI adalah daftar bantu; ejaan dan keadaan lapangan
bisa berbeda dari nama dusun administratif resmi desa.
"""

import argparse
import json
import struct
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from importlib import util

_spec = util.spec_from_file_location(
    "konversi_artesis", Path(__file__).resolve().parent / "konversi-artesis.py"
)
_artesis = util.module_from_spec(_spec)
_spec.loader.exec_module(_artesis)
baca_dbf = _artesis.baca_dbf


def baca_shp_poligon(data: bytes) -> list[list[list[tuple[float, float]]]]:
    """Baca SHP Polygon (5) dan PolygonZ (15); Z diabaikan.

    Sama seperti pembaca poligon konversi ARTESIS, ditambah tipe 15
    karena batas desa RBI tersimpan sebagai PolygonZ.
    """
    tipe = struct.unpack_from("<i", data, 32)[0]
    if tipe not in (5, 15):
        raise ValueError(f"tipe SHP {tipe} tidak didukung, hanya Polygon (5/15)")
    fitur = []
    pos = 100
    while pos + 8 <= len(data):
        panjang_kata = struct.unpack_from(">i", data, pos + 4)[0]
        awal = pos + 8
        tipe_rekaman = struct.unpack_from("<i", data, awal)[0]
        if tipe_rekaman == 0:
            fitur.append([])
        elif tipe_rekaman in (5, 15):
            jumlah_bagian, jumlah_titik = struct.unpack_from("<2i", data, awal + 36)
            mulai_bagian = struct.unpack_from(f"<{jumlah_bagian}i", data, awal + 44)
            titik_awal = awal + 44 + 4 * jumlah_bagian
            titik = [
                struct.unpack_from("<2d", data, titik_awal + 16 * i)
                for i in range(jumlah_titik)
            ]
            cincin = []
            for b in range(jumlah_bagian):
                dari = mulai_bagian[b]
                sampai = mulai_bagian[b + 1] if b + 1 < jumlah_bagian else jumlah_titik
                cincin.append(titik[dari:sampai])
            fitur.append(cincin)
        else:
            raise ValueError(f"tipe rekaman SHP {tipe_rekaman} tidak didukung")
        pos = awal + panjang_kata * 2
    return fitur

KODE_KABUPATEN_CIANJUR = "3203"
JENIS_PERMUKIMAN = "Permukiman dan Tempat Kegiatan"


def baca_shp_titik(data: bytes) -> list[tuple[float, float] | None]:
    """Baca SHP tipe Point (1): daftar (lon, lat), None untuk Null shape."""
    tipe = struct.unpack_from("<i", data, 32)[0]
    if tipe != 1:
        raise ValueError(f"tipe SHP {tipe} tidak didukung, hanya Point (1)")
    titik = []
    pos = 100
    while pos + 8 <= len(data):
        panjang_kata = struct.unpack_from(">i", data, pos + 4)[0]
        awal = pos + 8
        tipe_rekaman = struct.unpack_from("<i", data, awal)[0]
        if tipe_rekaman == 0:
            titik.append(None)
        elif tipe_rekaman == 1:
            titik.append(struct.unpack_from("<2d", data, awal + 4))
        else:
            raise ValueError(f"tipe rekaman SHP {tipe_rekaman} tidak didukung")
        pos = awal + panjang_kata * 2
    return titik


def titik_di_cincin(titik, cincin) -> bool:
    x, y = titik
    hasil = False
    for (x1, y1), (x2, y2) in zip(cincin, cincin[1:] + cincin[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hasil = not hasil
    return hasil


def titik_di_poligon(titik, cincin_daftar) -> bool:
    """Di dalam cincin luar mana pun dan tidak di dalam lubangnya.

    Arah putar cincin SHP: luar searah jarum jam (luas bertanda
    negatif), lubang sebaliknya; sama seperti konversi ARTESIS.
    """
    luar = [c for c in cincin_daftar if len(c) >= 4 and _artesis.luas_cincin(c) < 0]
    lubang = [c for c in cincin_daftar if len(c) >= 4 and _artesis.luas_cincin(c) >= 0]
    if not luar:
        luar, lubang = lubang, []
    return any(titik_di_cincin(titik, c) for c in luar) and not any(
        titik_di_cincin(titik, c) for c in lubang
    )


def bbox_cincin(cincin_daftar):
    xs = [x for c in cincin_daftar for x, _ in c]
    ys = [y for c in cincin_daftar for _, y in c]
    return min(xs), min(ys), max(xs), max(ys)


def konversi(zip_path: Path) -> dict:
    with zipfile.ZipFile(zip_path) as z:
        nama = set(z.namelist())
        for wajib in (
            "ADMINISTRASI_AR_DESAKEL.shp",
            "ADMINISTRASI_AR_DESAKEL.dbf",
            "TOPONIMI_PT_25K.shp",
            "TOPONIMI_PT_25K.dbf",
        ):
            if wajib not in nama:
                raise ValueError(f"{zip_path}: layer {wajib} tidak ditemukan")
        desa_geom = baca_shp_poligon(z.read("ADMINISTRASI_AR_DESAKEL.shp"))
        desa_attr = baca_dbf(z.read("ADMINISTRASI_AR_DESAKEL.dbf"))
        topo_titik = baca_shp_titik(z.read("TOPONIMI_PT_25K.shp"))
        topo_attr = baca_dbf(z.read("TOPONIMI_PT_25K.dbf"))

    desa = []
    for cincin, props in zip(desa_geom, desa_attr):
        if props is None or str(props.get("KDBBPS")) != KODE_KABUPATEN_CIANJUR:
            continue
        desa.append(
            {
                "kodeBPS": props.get("KDEBPS"),
                "nama": props.get("WADMKD") or props.get("NAMOBJ"),
                "kecamatan": props.get("WADMKC"),
                "cincin": cincin,
                "bbox": bbox_cincin(cincin),
                "kampung": [],
            }
        )
    desa.sort(key=lambda d: ((d["kecamatan"] or "").lower(), (d["nama"] or "").lower()))

    # Indeks grid kasar per 0,05 derajat supaya point-in-polygon cepat.
    grid: dict[tuple[int, int], list[int]] = {}
    for i, d in enumerate(desa):
        minx, miny, maxx, maxy = d["bbox"]
        for gx in range(int(minx / 0.05), int(maxx / 0.05) + 1):
            for gy in range(int(miny / 0.05), int(maxy / 0.05) + 1):
                grid.setdefault((gx, gy), []).append(i)

    terlihat: set[tuple[int, str]] = set()
    for titik, props in zip(topo_titik, topo_attr):
        if titik is None or props is None:
            continue
        if props.get("FTYPE") != JENIS_PERMUKIMAN:
            continue
        nama_kampung = (props.get("NAMOBJ") or "").strip()
        if not nama_kampung:
            continue
        kandidat = grid.get((int(titik[0] / 0.05), int(titik[1] / 0.05)), [])
        for i in kandidat:
            d = desa[i]
            minx, miny, maxx, maxy = d["bbox"]
            if not (minx <= titik[0] <= maxx and miny <= titik[1] <= maxy):
                continue
            if titik_di_poligon(titik, d["cincin"]):
                kunci = (i, nama_kampung.lower())
                if kunci not in terlihat:
                    terlihat.add(kunci)
                    d["kampung"].append(
                        [nama_kampung, round(titik[0], 6), round(titik[1], 6)]
                    )
                break

    for d in desa:
        d["kampung"].sort(key=lambda k: k[0].lower())
        del d["cincin"], d["bbox"]

    return {
        "sumber": "Toponimi RBI 25K Badan Informasi Geospasial (BIG), cadangan unduhan Lapak GIS",
        "edisiData": "2022-12-31",
        "desa": desa,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("rbi_zip", type=Path, help="zip RBI 25K arsip 2 (Jawa Barat)")
    parser.add_argument(
        "--keluar",
        type=Path,
        default=Path(__file__).resolve().parent.parent
        / "web"
        / "public"
        / "data"
        / "toponimi-kampung.json",
        help="berkas JSON keluaran (bawaan web/public/data/toponimi-kampung.json)",
    )
    args = parser.parse_args()
    hasil = konversi(args.rbi_zip)
    args.keluar.parent.mkdir(parents=True, exist_ok=True)
    args.keluar.write_text(
        json.dumps(hasil, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    total = sum(len(d["kampung"]) for d in hasil["desa"])
    berisi = sum(1 for d in hasil["desa"] if d["kampung"])
    print(
        f"{args.keluar}: {len(hasil['desa'])} desa, {total} nama kampung "
        f"di {berisi} desa, {len(hasil['desa']) - berisi} desa kosong, "
        f"{args.keluar.stat().st_size} byte"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
