## Chore / dokumentasi / tooling

{{summary}}

**Alasan**

## File berubah

{{files}}

Statistik diff: {{stats}}

## Risiko

- [ ] Tidak mengubah perilaku runtime produksi
- [ ] Mengubah build/deploy/variabel lingkungan (jelaskan di bawah)

## Checklist

- [ ] `cargo test --workspace` lulus
- [ ] Di folder `web`: `bun run typecheck`, `bun run test`, dan `bun run build` lulus
- [ ] Tidak ada secret baru di repo atau image
