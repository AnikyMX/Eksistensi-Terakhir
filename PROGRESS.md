# PROGRESS — Eksistensi Terakhir

## Status
- **Episode 1**: Langkah 1 (ekstraksi) ✅ dikunci (`status: confirmed`). Langkah 2–3 belum.
- **Tahap Dasar**: CLAUDE.md ✅, Fondasi ✅, Sistem Karakter 3a (tubuh) ✅ + penyempurnaan model (sesi 4) ✅. Berikutnya 3b ekspresi, lalu 3c gerak, sistem lokasi & efek, dan cutscene player.
- `npm run build`: ✅ lulus. Ada peringatan ukuran chunk >500 kB (three.js); ini hanya peringatan dan belum ditangani.

## Riwayat sesi
| Sesi | Isi | Hasil |
|---|---|---|
| 1 | Ekstraksi Ep 1 + simpan CLAUDE.md | `tools/validate.py` LULUS, 0 error, 0 peringatan |
| 2 | Fondasi: setup Vite, scene, kamera, cahaya, pemuat data otomatis, sandbox | `validate.py` + `validate_code.py` LULUS 0/0, build ✅, smoke test ✅ |
| 3 | Sistem Karakter 3a (tubuh): gaya seni, generator VRM dari nol, ekspor VRM 1.0, runtime karakter | `validate.py`, `validate_code.py`, `validate_vrm.py` LULUS 0/0, build ✅, smoke ✅ (5 model termuat) |
| 4 | Penyempurnaan model (permintaan penulis): anatomi berprofil, ukuran dada & bokong per tokoh, tulang dada, wajah, rambut, pakaian; perbaikan bug bidikan kamera | ketiga validator LULUS 0/0 (+ uji mutasi cek baru), build ✅, smoke ✅ 3× (bidikan benar), build model deterministik ✅ |

## Rencana sesi berikutnya (urutan sesuai CLAUDE.md, bisa disesuaikan)
1. ~~Fondasi~~ ✅ (sesi 2).
2. **Sistem karakter** (dipecah 3 sesi, keputusan sesi 3):
   - 3a tubuh ✅ (sesi 3), disempurnakan di sesi 4.
   - **3b ekspresi (sesi berikutnya)**: 40 ekspresi Ep 1 (morph wajah + pemetaan ke preset/custom VRM di JSON), kedip otomatis, lip-sync vokal dari teks dialog, arah pandang (lookAt).
   - 3c gerak: pose dan animasi prosedural (idle, gestur, duduk, jalan), tulang pegas (VRMC_springBone) untuk rambut, rok, dan dada (tulang `leftBust`/`rightBust` sudah ada sejak sesi 4), transfer bobot antar-lapisan pakaian (lihat batasan), lalu kamera framing dengan pose non-T.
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
- **Gaya seni** (sesi 3): **anime cel-shaded** (shader MToon bawaan VRM + outline), berlaku untuk semua episode.
- **Sumber model tokoh** (sesi 3, instruksi penulis): Claude membuat model **.vrm dari nol, detail penuh**, lewat generator prosedural dari parameter JSON (bukan VRoid/unduhan).
- **Tone mapping** (sesi 3): ACES Filmic (dipilih dari perbandingan 4 opsi; selisih warna kulit terkecil).
- **Lisensi meta VRM** (sesi 3): paling ketat — hanya pemilik sebagai avatar, nonkomersial pribadi, wajib kredit, tidak boleh disebar ulang/diubah (VRM Public License 1.0).
- **Placeholder** (sesi 3): tokoh tanpa model sendiri memakai manekin uji sesuai gender (laki-laki → `manekin_l`, perempuan → `manekin_p`).
- **Usia** (sesi 4): lima sekawan (Nidzar, Ruhmi, Jayanur, Via, Syahid) mahasiswa semester akhir, ±22 tahun, dewasa. Keputusan penulis; petunjuk teks hanya dialog "semester akhir" (baris 20). Dicatat di `characters.json → age`. Usia Bang Udin belum ditentukan.
- **Bentuk tubuh perempuan / fan service** (sesi 4, permintaan penulis): ukuran dada dan bokong dibuat berbeda-beda per tokoh perempuan (hanya tokoh dewasa). Parameter `model.body.bust` dan `model.body.glutes` berupa tingkat `kecil` / `sedang` / `besar` / `sangat_besar` atau angka 0–1. Ukuran tiap tokoh cerita diputuskan di langkah aset. `manekin_p` = sedang/sedang.
- **Tulang goyang** (sesi 4): tulang tambahan **dada saja** (`leftBust`→`leftBustEnd`, `rightBust`→`rightBustEnd`, induk `upperChest`), dibuat bila besaran dada ≥ 0,05. Fisika pegasnya diaktifkan di 3c.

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

## Sistem Karakter 3a — Tubuh (sesi 3)
- **Generator** `src/charagen/` (semua bentuk & angka dari `data/config/charagen.json`):
  - Tubuh, tangan, kepala, pakaian, dan tas dibuat sebagai SDF dari primitif (elipsoid, kapsul meruncing, torus, frustum, kotak membulat), digabung dengan *smooth union*.
  - SDF dipoligonisasi dengan surface nets, disederhanakan dengan `MeshoptSimplifier` bawaan three (batas error absolut per bagian), lalu normalnya diambil dari gradien SDF.
  - Kerangka memakai 55 tulang humanoid VRM (`VRMHumanBoneList`/`VRMHumanBoneParentMap` dari three-vrm), T-pose, menghadap +Z, rotasi lokal identitas.
  - Bobot skin dihitung dari jarak ke primitif: softmin per tulang, maksimal 4 tulang per vertex.
  - Wajah anime terdiri dari *patch* bertekstur kanvas (mata beriris + kilau + bulu mata, alis, mulut) yang diproyeksikan ke kepala. Morph `blinkLeft`/`blinkRight` tersedia.
  - Rambut: topi SDF (dipotong garis rambut) + gumpalan runcing yang mengalir mengikuti gravitasi dan bertumbukan dengan kepala/tubuh. Gaya: `short`, `long`.
  - Pakaian: `tshirt`, `longsleeve`, `jacket` (kerah, bukaan depan), `pants`, `skirt`, `sneakers`, berlapis menurut `garmentLayers`. Kulit/lapisan dalam yang tertutup dibuang.
  - Aksesori: `glasses`, `slingBag`.
- **Ekspor** `src/charagen/export.js`:
  - Format VRM 1.0 (GLB) dengan ekstensi `VRMC_vrm` (meta, humanoid, ekspresi, lookAt, firstPerson) dan `VRMC_materials_mtoon` di semua material.
  - `asset.extras` menyimpan desain + config + versi generator, supaya validator bisa mendeteksi model usang.
- **Build model**:
  - `npm run build:models [id…]` menulis `public/models/<id>.vrm` + manifest otomatis `index.json`. Skrip ini menjalankan Vite + Chromium headless.
  - Alternatif manual: `npm run dev`, buka `/tools/vrm-builder.html`, lalu tombol "Unduh .vrm".
  - Build terbukti deterministik (hash identik pada dua kali build).
- **Runtime** `src/core/characters.js` (`CharacterSystem`):
  - Memuat VRM lewat `GLTFLoader` + `VRMLoaderPlugin`. Model milik tokoh dipakai kalau ada; kalau tidak, placeholder per gender.
  - `vrm.update(dt)` dipanggil tiap frame. Ini wajib: alpha cutoff MToon pada fitur wajah baru aktif setelah update.
  - Sandbox kini menampilkan pemeran adegan dengan model VRM.
- **Hasil uji** (setelah sesi 4): `manekin_l` ±2,1 MB, 57 rb segitiga, 13 material, 6 tekstur; `manekin_p` ±2,1 MB, 57 rb segitiga, 55 tulang + 4 tulang dada; 3 ekspresi (blink, blinkLeft, blinkRight).
- **Desain tokoh cerita**: lewat field `model` di `characters.json` (skema sama dengan `testModels`), diisi di langkah aset setelah celah desain diputuskan penulis.
- **Batasan yang menunggu sesi berikutnya**:
  - Ekspresi selain kedip (3b).
  - Rambut, rok, dan dada masih kaku mengikuti tulang, tanpa pegas (3c).
  - Model masih T-pose (3c). Uji pose sesi 4 (A-pose, siku ditekuk, duduk, membungkuk) tidak menunjukkan sobekan, tetapi pada duduk 90° pinggang celana bisa menembus ujung kaos (pakaian berlapis); perlu transfer bobot dari lapisan luar ke lapisan dalam di 3c.
  - Sepatu masih sederhana (bentuk kaki dipertebal + sol).
  - Di Chromium headless (render perangkat lunak) shader MToon butuh beberapa detik untuk dikompilasi sebelum model tampil; cutscene player perlu mengompilasi shader lebih dulu (`renderer.compileAsync`) sebelum episode mulai.

## Penyempurnaan model (sesi 4)
- **Tubuh**: primitif `limb` baru di `sdf.js`, yaitu kapsul berprofil (jari-jari, rasio penampang depan/samping, dan geseran pusat mengikuti spline sepanjang poros), dengan tutup ujung, `cut` + `cutBand`, `dilate` berprofil, dan `range`.
  - Torso kini satu `limb` dari pinggul ke leher dengan profil lebar/kedalaman/lengkung tulang belakang [maskulin, feminin].
  - Untuk bobot skin, torso dipecah menjadi ruas per tulang (`weights`: hips, spine, chest, upperChest; batas = proyeksi sendi) dengan `weightTau` lebih lebar. Primitif berperan `shape`/`weight` (`shapePrims`/`weightPrims`).
  - Lengan, paha, dan betis berprofil (biseps, betis menonjol ke belakang, pergelangan pipih). Tempurung lutut dan dada laki-laki (pektoral) halus.
  - Elipsoid boleh diputar (`rotation`, dicerminkan untuk sisi kanan).
- **Ukuran dada & bokong**: `charagen.bodyShape` berisi `levels` dan `bust`/`glutes` (`at0`/`at1` = radii/offset/rotasi pada besaran 0 dan 1, pasangan [maskulin, feminin]). Besaran dibaca di `buildSkeleton` (`sk.shape`).
  - Atasan (`tshirt`, `longsleeve`, `jacket`) punya `drape`: kapsul dari pusat dada ke perut, sehingga kain menjuntai dari puncak dada dan tidak masuk ke lipatan bawahnya.
- **Tulang tambahan**: `charagen.extraBones` → `sk.extraBones`, ikut di urutan skeleton/skin. Primitif dada memakai `extraBone`, sehingga bobot dada jatuh ke `leftBust`/`rightBust`.
- **Wajah**:
  - Kepala dibentuk dari kranium, wajah, rahang (kapsul), pipi, moncong, dan dagu, dengan versi maskulin/feminin. Telinga lebih kecil dan diputar.
  - Normal kulit wajah dan patch fitur dicampur dengan normal proxy elipsoid (`face.shadingProxy`), sehingga bayangan toon di wajah bersih.
  - Mata digambar dengan kuas (lebar berubah di sepanjang kurva Bezier): kelopak atas tebal, kelopak bawah, lipatan kelopak, bulu mata, iris bergradasi + cincin, pupil, pantulan, bayangan kelopak, dan kilau. Kanvas mengikuti rasio patch, 512 px.
  - Preset `face.eyeShapes` (`lembut`, `tajam`, `sayu`) dan `face.browShapes` (`lembut`, `tegas`). Desain memilih lewat `face.eyeShape`/`face.browShape`; default per build ada di `face.defaults`.
  - Patch hidung baru (`Hidung`), mulut dengan bibir bawah. Bayangan kulit pakai `mtoon.shadeSkin`, fitur wajah pakai `mtoon.shadeFeature`.
- **Rambut**:
  - Volume = kranium dipertebal, tipis di garis rambut dan tebal di ubun-ubun (`hair.cap`, boleh ditimpa per gaya).
  - Parameter grup gumpalan baru: `lift`, `margin`, `sweep` (arah sapuan), `flick` (ujung melentik), dan `layer: inner` (lapisan pengisi celah).
  - UV per helai: u melingkari penampang, v = tinggi dunia yang digeser acak per helai. Tekstur warna + tekstur bayangan dibuat per model: tepi helai dan sisi dalam lebih gelap, ada garis helai, dan kilau lensa runcing pada pita ketinggian kepala (angel ring).
  - Gaya `short` (laki-laki): poni tersapu, volume atas, tengkuk meruncing. Gaya `long`: poni, rambut samping depan/belakang, punggung + lapisan dalam.
- **Pakaian**:
  - Potongan boleh punya `band`, yaitu keliman/ban pinggang/plaket yang menebal. `cutBand` untuk lengan, manset, dan ujung celana; `ease` berprofil per bagian (celana lurus, jaket longgar).
  - Rok punya `folds` (gelombang kain). Sepatu punya `sole` (mesh sol terpisah; warna bisa ditimpa lewat `item.sole.color`).
  - Tali tas direlaksasi (`slingBag.relax`) supaya mulus melewati bahu dan dada.
- **Ekspor**:
  - Material ber-`shadeMap` mengekspor tekstur bayangan sendiri ke `shadeMultiplyTexture`.
  - Salinan `userData.mtoon` di `extras` dibuang.
  - GLB dikanonisasi (`canonicalGLB`): bufferView gambar disusun menurut urutan `json.images`. Tanpa ini, urutan encoding PNG asinkron membuat file berbeda antar-build.
  - `GENERATOR_VERSION` = 2. Build terbukti deterministik (hash identik pada dua kali build).
- **Bug kamera diperbaiki** (`CameraRig.#measure`): kotak batas `SkinnedMesh` disimpan sekali, dan `bindMatrixInverse` hanya diperbarui oleh `updateMatrixWorld`. Kalau subjek diukur sebelum frame pertama setelah model dipasang, kotaknya bergeser ganda dan kamera membidik ruang kosong (gejala "shot awal kosong" di sesi 3). Sekarang subjek diperbarui dengan `updateMatrixWorld`, lalu kotak batas mesh ber-skin dihitung ulang dari pose saat itu.
- **Alat builder**: `window.__builder` bertambah `design(id)` (salinan desain), `build`/`exportModel` (menerima objek desain), `lineup(desain[], jarak)`, `pose(nama)` dari `dev.builder.poses`, dan `panel(on)`. Ada juga sudut kamera baru (torso, pinggul, kaki, wajah 3/4/belakang, lineup). Desain dengan `hair.style: null` dibangun tanpa rambut (untuk uji).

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
- Semua tokoh: warna kulit, rambut (kecuali Ruhmi: sepunggung), warna mata, tinggi/postur, pakaian lengkap, bentuk mata/alis (preset), dan untuk Ruhmi & Via ukuran dada/bokong. Usia lima sekawan sudah diputuskan (sesi 4).
- Bang Udin: tidak ada deskripsi fisik; usia belum ditentukan.
- Makhluk bermata kuning: wujud tubuh (yang tertulis di teks hanya langkah berat, dentingan logam, geraman, dan mata kuning menyala).

## Alat
- `python3 tools/validate.py [--novel-dir DIR] [--episode ep-01]`: cek silang JSON ↔ novel (judul, penanda akhir, cakupan adegan, dialog verbatim, cakupan narasi/tag, emoji, alias, referensi id). Tanpa novel, yang dicek hanya struktur dan referensi.
- `python3 tools/validate_code.py`: cek kode ↔ three.js terkunci, yaitu:
  - import dan ekspor;
  - API deprecated/removed, dibaca dari pesan peringatan di source three;
  - member yang tidak dikenal sebagai ERROR, dengan pengecualian API web terverifikasi di `tools/js_allowlist.txt`;
  - kecocokan config ↔ three/kode;
  - bentrok tombol;
  - aturan kode: tidak ada nama/id/judul cerita di `src/` dan tidak ada rujukan file data manual.
- `python3 tools/validate_vrm.py`: cek file VRM, yaitu:
  - nilai desain: tingkat/angka bentuk tubuh, bentuk mata/alis, gaya rambut, jenis pakaian/aksesori (sesi 4);
  - tulang tambahan (dada) wajib ada dan menjadi joint skin bila besaran desain memenuhi syarat, dan tidak boleh ada bila tidak (sesi 4);
  - indeks `shadeMultiplyTexture` MToon (sesi 4);
  - header GLB dan `VRMC_vrm` 1.0;
  - field wajib meta;
  - 55 tulang dan hierarkinya;
  - preset ekspresi dan indeks morph;
  - MToon di semua material;
  - desain/config/versi generator di file cocok dengan JSON (kalau tidak, model usang);
  - manifest dan placeholder.
- `npm run validate`: ketiga validator di atas.
- `npm run build:models [id…]`: membangun ulang model VRM (wajib setelah mengubah `charagen.json`, desain `model` tokoh, atau kode generator).
- `node tools/smoke.cjs <url> [folder] [key:Kode|wait:ms|shot:nama ...]`: uji jalan build di Chromium headless (butuh Playwright). Gagal bila aplikasi tidak siap, model VRM gagal dimuat, ada error/peringatan konsol, atau frame tidak berjalan.
