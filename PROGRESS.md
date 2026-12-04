# PROGRESS — Eksistensi Terakhir

## Status
- **Episode 1**: Langkah 1 (ekstraksi) ✅ dikunci (`status: confirmed`). Langkah 2–3 belum.
- **Tahap Dasar**: CLAUDE.md ✅. Fondasi, sistem karakter, sistem lokasi & efek, cutscene player belum.
- `npm run build`: belum berlaku (proyek Vite belum dibuat; dibuat di sesi Fondasi).

## Riwayat sesi
| Sesi | Isi | Hasil |
|---|---|---|
| 1 | Ekstraksi Ep 1 + simpan CLAUDE.md | `tools/validate.py` LULUS, 0 error, 0 peringatan |

## Rencana sesi berikutnya (urutan sesuai CLAUDE.md, bisa disesuaikan)
1. **Fondasi**: setup Vite + three + @pixiv/three-vrm (versi dikunci di package-lock), scene, kamera, pencahayaan, loader otomatis `data/**` (tanpa daftar manual).
2. **Sistem karakter**: tubuh, ekspresi, gerak. Sebelum mulai, **gaya seni perlu didiskusikan dan diputuskan** (belum ada keputusan).
3. **Sistem lokasi & efek**: cuaca, langit, transisi, sfx.
4. **Cutscene player** untuk keempat tipe baris (dialogue, narration, sfx, effect).
5. **Ep 1 langkah 2**: aset yang belum ada (tokoh, lokasi, efek).
6. **Ep 1 langkah 3**: rakit dan pastikan Ep 1 terputar dari awal sampai akhir.

## Keputusan yang disepakati
- **Gender**: Nidzar laki-laki; Ruhmi dan Via perempuan (keputusan penulis, sesi 1). Jayanur dan Syahid laki-laki (teks Ep 1 menyebut "cowok"). Bang Udin laki-laki (sebutan "Bang"/"abang warkop").
- **Ekstraksi Ep 1** dikunci: 6 adegan. sc01 Rebutan Bakwan dan sc02 Syahid Meledak (warkop_bang_udin); sc03 Dunia Membisu dan sc04 Langit Terbelah (gang_warkop); sc05 Dunia Asing dan sc06 Mata Kuning di Balik Kabut (hutan_purba).
- **Pembicara yang disimpulkan** (ditandai `speakerInferred`): baris novel 12, 13, 24, 35, 55. Disetujui.
- **Repo publik**: file teks novel **tidak** di-commit (`novel/` ada di `.gitignore`). Data JSON (berisi teks verbatim) di-push. Untuk validasi silang, novel dilampirkan ulang tiap sesi dan ditaruh di `novel/ep-XX.txt` (lokal) atau ditunjuk lewat `--novel-dir`.

## Konvensi data (dipakai sejak sesi 1)
- `src` = nomor baris pada file novel episode (baris 1 = judul).
- id tokoh, entitas, dan lokasi memakai snake_case dari nama di novel. id ekspresi, delivery, efek, dan suara memakai snake_case Inggris sebagai kosakata mesin yang dipetakan oleh sistem Tahap Dasar.
- Baris `dialogue`: `text` verbatim, `tag` = potongan tag verbatim, `action` = ringkasan aksi, plus `speaker`, `target`, `expression`, `delivery`, `gesture`, `props`, `interrupted`, `speakerInferred`.
- Baris `narration`: monolog narator (`speaker` = narator episode), `text` verbatim, plus `focus` dan `actions[]`.
- Baris `sfx`: `sound` (id), `text` (onomatope verbatim, opsional), `source`, `desc`. Baris `effect`: `effect` (id), `target`, `params`.
- Emoji hanya ada di `emoji` (isyarat per baris) dan `titleCues`, tidak pernah di teks.
- Desain dasar ada di `characters.json`. Perubahan per episode (pakaian, luka, kemampuan, kondisi) ada di `characterStates` episode.
- Entitas tanpa nama: `characters.json → entities`.

## Kosakata yang dipakai Ep 1 (harus didukung sistem Tahap Dasar)
- **expression (40)**: angry, annoyed, anxious, awed, calm, cold, concerned, craving, crying, desperate, dismissive, dizzy, eye_roll, flustered, gentle_smile, glaring, innocent, laughing, mock_disgust, nervous_smile, pain, pale_tense, panicked, pleading, pout_holding_smile, relieved, remorseful, scared, serious, shocked, sincere, sleepy, smug, stern, stunned, teasing, tense, terrified, uneasy, wary
- **delivery (23)**: calling, calm, command, cough, cracking, flat, hiss, loud, low, low_trembling, murmur, quip, quip_soft, scream, sharp, shout, soft, soft_firm, tease, tense, trembling, whisper, whisper_in_head
- **effect (15)**: ambience, audio_mute, eye_darken, eyes_glow, fade, gravity_fall, ground_vortex, light_flash, miasma, phone_glitch, phone_off, rain_freeze, sky_rift, streetlights_flicker_out, weather
- **sound (8)**: bush_crack, footsteps_heavy, group_scream, growl_low, metal_clank, motorbike_pass, rumble_low, table_slam
- **mood (7)**: bewildered, eerie, horror, playful, relieved, tense, threat

## Celah desain (tidak ada di teks Ep 1; perlu diputuskan penulis saat langkah aset)
- Semua tokoh: usia, warna kulit, rambut (kecuali Ruhmi: sepunggung), warna mata, tinggi/postur, pakaian lengkap.
- Bang Udin: tidak ada deskripsi fisik.
- Makhluk bermata kuning: wujud tubuh (yang tertulis di teks hanya langkah berat, dentingan logam, geraman, dan mata kuning menyala).
- Gaya seni keseluruhan: belum diputuskan.

## Alat
- `python3 tools/validate.py [--novel-dir DIR] [--episode ep-01]`: cek silang JSON ↔ novel (judul, penanda akhir, cakupan adegan, dialog verbatim, cakupan narasi/tag, emoji, alias, referensi id). Tanpa novel, yang dicek hanya struktur dan referensi.
