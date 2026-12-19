## Ringkasan

{{summary}}

<!-- Lengkapi: apa yang diubah dan kenapa. Ringkasan di atas ter-generate dari commit. -->

## Jenis perubahan

- [ ] `feat` — fitur baru
- [ ] `fix` — perbaikan bug
- [ ] `docs` — dokumentasi saja
- [ ] `refactor` / `perf` / `chore` / `build`
- [ ] Breaking change (jelaskan dampak dan migrasinya di bawah)

## Commit

{{commits}}

## File berubah

{{files}}

Statistik diff: {{stats}} (branch `{{branch}}` → `{{base}}`)

## Checklist

- [ ] Branch dibuat dari `main` dan perubahan tetap pada satu domain
- [ ] `cargo test --workspace` lulus
- [ ] Di folder `web`: `bun run typecheck`, `bun run test`, dan `bun run build` lulus
- [ ] Sinkronisasi baca-saja dari APIAMIS tidak berubah arah; arsgis tidak menulis balik ke APIAMIS
- [ ] Tidak ada secret, `.env`, data produksi, atau data pribadi di diff dan screenshot
- [ ] Data existing tidak diubah; migrasi (bila ada) bersifat aditif
- [ ] Commit message mengikuti conventional commits

## Test plan

<!-- Langkah verifikasi yang benar-benar dijalankan, beserta hasilnya. Tulis apa adanya bila ada yang belum terverifikasi. -->

1.
2.

## Deploy notes

- [ ] Tidak perlu langkah deploy khusus
- [ ] Perlu variabel lingkungan baru (sebutkan namanya saja, bukan nilainya)
- [ ] Perlu migrasi / langkah manual setelah merge (jelaskan urutannya)

Deploy dilakukan manual setelah merge.
