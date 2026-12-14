# SmartTryout System

Provided by mrdevip15. Aplikasi tryout berbahasa Indonesia dengan React, Vite, Fastify, TypeScript, dan PostgreSQL.

## Jalankan secara lokal

Siapkan Node.js 22.12 atau lebih baru dan PostgreSQL. Konfigurasi Docker Compose di bawah menggunakan database lokal dengan volume persisten.

```sh
npm ci
cp .env.example .env
docker compose up -d db
npm run db:migrate
npm run db:seed
npm run dev
```

Buka [SmartTryout lokal](http://localhost:5173). Peserta bisa daftar langsung. Buat akun admin lewat terminal dan masukkan password lewat stdin.

```sh
read -rs smarttryout_admin_password
printf '%s\n' "$smarttryout_admin_password" | npm run admin:create -- admin@example.com "Admin SmartTryout"
unset smarttryout_admin_password
```

Seed memasukkan 12 paket lama dengan total 331 soal. Latihan Andi dan AKMIL tersimpan di tab **Arsip** admin. Kedinasan 01 SUPER masuk sebagai satu draf dengan tiga bagian dan 110 soal. Admin dapat meninjau dan menerbitkannya lewat dashboard. Lima soal TIU memuat gambar dari URL sumber yang disimpan di workbook.

## Akses tryout dengan token

Buka **Dashboard admin → Paket → Kelola → Akses peserta**. Pilih **Peserta dengan token**, simpan pengaturan, lalu buat dan bagikan token paket. Satu token bisa dibagikan ke beberapa peserta. Setelah paket terbit, peserta bisa menukarkan token lewat tombol **Masukkan token** di katalog. Akses tersimpan pada akun mereka.

Mencabut token menghapus akses peserta yang bergantung pada token itu. Pilih **Nonaktif** untuk menutup akses hingga admin membukanya kembali. Admin bisa mengarsipkan paket untuk menyembunyikannya dari katalog dan menghentikan percobaan baru. Riwayat hasil tetap tersedia.

## Impor dan ekspor soal

Di **Dashboard admin → Impor Excel**, pilih workbook, atur nama dan durasi, lalu periksa pratinjau sebelum menyimpan. Workbook contoh ada di `data/soal-kedinasan-01-super.xlsx`.

- Setiap sheet menjadi satu bagian. Gunakan kolom `No`, `Soal`, dan opsi `A` sampai `E` sesuai jumlah opsi.
- Untuk kunci tunggal, isi `Kunci` dengan huruf opsi. Untuk soal berbobot, isi semua `Skor A` sampai `Skor E` dengan angka 1–5.
- `Kategori`, `Pembahasan`, `Gambar 1`, `Gambar 2`, dan `Tingkat` bersifat opsional. Kolom gambar menerima URL HTTP(S).
- Tombol **Ekspor Excel** mengunduh isi paket yang tersimpan, termasuk draf bila tersedia.

## Koneksi MCP

Buat token di **Dashboard admin → Akses MCP**. Pilih transport **Streamable HTTP** di client dan isi URL server yang berakhir dengan `/mcp`. Sertakan header `Authorization: Bearer TOKEN`. Gunakan HTTPS di deployment.

Contoh konfigurasi Codex. Simpan token di environment variable `SMARTTRYOUT_MCP_TOKEN`.

```toml
[mcp_servers.smarttryout]
url = "https://tryout.example.com/mcp"
bearer_token_env_var = "SMARTTRYOUT_MCP_TOKEN"
```

1. Panggil `create_draft` dengan `title`, `mode` seperti `simulation`, dan `durationMinutes`.
2. Gunakan ID dan revision dari respons untuk `upsert_questions`. Pakai UUID per soal, nomor unik per bagian, dan `scoring` bertipe `single` dengan indeks `correct` berbasis nol atau `weighted` dengan array `points`.
3. Panggil `validate_draft`. Admin meninjau draf dan menerbitkan dari dashboard.

## Build dan verifikasi

Untuk deployment, isi `DATABASE_URL` dan `APP_ORIGIN` dengan origin HTTPS publik. Jalankan migrasi dan seed, lalu `npm run build` dan `npm start`. Jalankan Fastify dari root repo di belakang reverse proxy HTTPS yang meneruskan `/api`, `/mcp`, dan rute web ke proses yang sama. API default mendengarkan di `127.0.0.1:3000`.

`npm test` menguji format Excel. Jalankan seluruh tes dengan `TEST_DATABASE_URL` yang menunjuk ke PostgreSQL uji. Tes integrasi membuat dan menghapus schema tersendiri di database tersebut.

```sh
TEST_DATABASE_URL=postgres://smarttryout:smarttryout@localhost:5432/smarttryout npm test
```

## Deployment Tencent

Deployment berada di `/srv/smarttryout` dan memakai [Docker Compose produksi](deploy/compose.yaml) dengan project `smarttryout`. File `.env` server berisi origin publik, sandi Postgres, jaringan Caddy, dan alamat proxy tepercaya. Caddy meneruskan `smart-tryout.digiserv.my.id` ke `smarttryout-app:3000` lewat jaringan Docker bersama. PostgreSQL memakai volume persisten dan jaringan internal.

Setelah menyalin versi baru ke server, build image, jalankan migrasi, lalu aktifkan versi baru dari direktori deployment.

```sh
docker compose --project-name smarttryout --env-file .env -f deploy/compose.yaml build app
docker compose --project-name smarttryout --env-file .env -f deploy/compose.yaml run --rm -T --no-deps app node build/server/cli.js migrate
docker compose --project-name smarttryout --env-file .env -f deploy/compose.yaml up -d --wait
```

Pada deployment pertama, paket disalin dari database lokal dan aksesnya disetel ke **Nonaktif**. Pengaturan akses di server tersimpan di database dan tetap berlaku saat image diganti.
