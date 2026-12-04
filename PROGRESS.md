# PROGRESS — Eksistensi Terakhir

## Status
- **Episode 1**: Langkah 1 (ekstraksi) ✅ dikunci (`status: confirmed`). Langkah 2–3 belum.
- **Tahap Dasar**: CLAUDE.md ✅, Fondasi ✅. Sistem karakter, sistem lokasi & efek, dan cutscene player belum.
- `npm run build`: ✅ lulus. Ada peringatan ukuran chunk >500 kB (three.js); ini hanya peringatan dan belum ditangani.

## Riwayat sesi
| Sesi | Isi | Hasil |
|---|---|---|
| 1 | Ekstraksi Ep 1 + simpan CLAUDE.md | `tools/validate.py` LULUS, 0 error, 0 peringatan |
| 2 | Fondasi: setup Vite, scene, kamera, cahaya, pemuat data otomatis, sandbox | `validate.py` + `validate_code.py` LULUS 0/0, build ✅, smoke test ✅ |

## Rencana sesi berikutnya (urutan sesuai CLAUDE.md, bisa disesuaikan)
1. ~~Fondasi~~ ✅ (sesi 2).
2. **Sistem karakter**: tubuh, ekspresi, gerak. **Buka sesi dengan diskusi gaya seni** (disepakati di sesi 2), lalu tetapkan ulang nilai render/cahaya sementara di `data/config/`.
3. **Sistem lokasi & efek**: cuaca, langit, transisi, sfx.
4. **Cutscene player** untuk keempat tipe baris (dialogue, narration, sfx, effect).
5. **Ep 1 langkah 2**: aset yang belum ada (tokoh, lokasi, efek).
6. **Ep 1 langkah 3**: rakit dan pastikan Ep 1 terputar dari awal sampai akhir.

## Keputusan yang disepakati
- **Gender**: Nidzar laki-laki; Ruhmi dan Via perempuan (keputusan penulis, sesi 1). Jayanur dan Syahid laki-laki (teks Ep 1 menyebut "cowok"). Bang Udin laki-laki (sebutan "Bang"/"abang warkop").
- **Ekstraksi Ep 1** dikunci: 6 adegan. sc01 Rebutan Bakwan dan sc02 Syahid Meledak (warkop_bang_udin); sc03 Dunia Membisu dan sc04 Langit Terbelah (gang_warkop); sc05 Dunia Asing dan sc06 Mata Kuning di Balik Kabut (hutan_purba).
- **Pembicara yang disimpulkan** (ditandai `speakerInferred`): baris novel 12, 13, 24, 35, 55. Disetujui.
- **Repo publik**: file teks novel **tidak** di-commit (`novel/` ada di `.gitignore`). Data JSON (berisi teks verbatim) di-push. Untuk validasi silang, novel dilampirkan ulang tiap sesi dan ditaruh di `novel/ep-XX.txt` (lokal) atau ditunjuk lewat `--novel-dir`.

- **Mode aplikasi** (sesi 2): player yang memutar episode + mode kamera bebas ala Blender untuk memeriksa adegan. Bukan editor.
- **Rasio layar** (sesi 2): 16:9 letterbox.
- **Preset desain mesin** (sesi 2): disimpan di `data/config/*.json` (render, camera, lighting, dev), dimuat otomatis, tanpa angka desain di kode.
- **Gaya seni** (sesi 2): dibahas di awal sesi Sistem Karakter. Sampai saat itu, render dan cahaya memakai nilai netral sementara (`note` di JSON menandainya).

## Fondasi (sesi 2)
- **Versi terkunci** (`package.json` exact + `package-lock.json`): three 0.187.0, @pixiv/three-vrm 3.6.1, vite 8.4.1. Node 22.
- **Fakta API three 0.187** (diverifikasi dari source via Python): `Clock` deprecated, jadi dipakai `Timer` (`update(timestamp)`, `getDelta`, `getElapsed`, `connect(document)`). `PCFSoftShadowMap` sudah dihapus, jadi dipakai `PCFShadowMap`. Parameter `height` pada `CapsuleGeometry` adalah tinggi bagian tengah (total = height + 2×radius). Kalau `OrbitControls.mouseButtons.MIDDLE = ROTATE`, maka Shift+tombol tengah = pan (seperti Blender).
- **Struktur kode**:
  - `src/core/data.js`: `Registry` dari `import.meta.glob('/data/**/*.json')`. `data/<x>.json` → koleksi per array ber-`id`; `data/<folder>/<f>.json` → item koleksi (kalau ada `id`) atau dokumen (`config`). Episode diurutkan menurut `number`.
  - `src/core/app.js`: renderer (dari `render.json`), scene, `Timer`, daftar sistem `update(dt, t)`, label CSS2D.
  - `src/core/stage.js`: bingkai letterbox sesuai `render.aspect`.
  - `src/core/camera.js`: `CameraRig.shot(req, {transition: 'cut'|'blend'})`. Solver: `framing`, `over_shoulder`, `pov`. Gerak: push, truck, crane, orbit. Kamera bebas: toggle, tampilan depan/samping/atas, bingkai semua (`userData.frameIgnore` untuk mengecualikan objek).
  - `src/core/lighting.js`: `LightingRig.apply(preset, detik)` dengan hemisphere, key/fill/rim, kabut exp2/linear, latar, dan lampu praktis point/spot. Preset bisa mewarisi lewat `base`. `setFocus(titik)` untuk cakupan bayangan.
  - `src/core/{easing,input,three-const}.js`: easing bernama, pemetaan tombol dari JSON, konstanta three dari nama di JSON.
  - `src/dev/sandbox.js` + `src/ui/hud.js`: tampilan uji. Stand-in kapsul untuk pemeran adegan pertama episode pertama; tombolnya ditampilkan di HUD.
- **Menjalankan**: `npm run dev` (pengembangan), `npm run build`, `npm run preview`.
- **Kontrol sandbox**: 1–8 jenis shot, `[` `]` ganti subjek, M demo gerak orbit, L ganti cahaya siang/malam, Numpad0 atau ` kamera bebas, Numpad1/3/7 tampilan, Home atau Num. bingkai semua, H HUD. Kamera bebas: tombol kiri/tengah = putar, Shift+tengah/kanan = geser, roda = zoom.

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
- `python3 tools/validate_code.py`: cek kode ↔ three.js terkunci, yaitu:
  - import dan ekspor;
  - API deprecated/removed, dibaca dari pesan peringatan di source three;
  - member yang tidak dikenal sebagai ERROR, dengan pengecualian API web terverifikasi di `tools/js_allowlist.txt`;
  - kecocokan config ↔ three/kode;
  - bentrok tombol;
  - aturan kode: tidak ada nama/id/judul cerita di `src/` dan tidak ada rujukan file data manual.
- `npm run validate`: kedua validator di atas.
- `node tools/smoke.cjs <url> [folder] [key:Kode|wait:ms|shot:nama ...]`: uji jalan build di Chromium headless (butuh Playwright). Gagal bila aplikasi tidak siap, ada error/peringatan konsol, atau frame tidak berjalan.
