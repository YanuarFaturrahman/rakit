# Tutorial: deploy Rakit ke Vercel + database Neon

Hasil akhirnya: aplikasi online di `https://nama-proyek.vercel.app`, lengkap dengan daftar akun, **verifikasi email**,
dan **undang anggota ke tim** lewat email.

## Apa yang berubah dari proyek asli

Vercel tidak bisa menjalankan server Rust/Axum yang hidup terus-menerus. Karena itu API ditulis ulang sebagai
**fungsi serverless Node.js** (folder `server/` + `api/index.js`) dengan endpoint, bentuk JSON, dan skema database yang
sama, sehingga **frontend tidak berubah**. Kode Rust lama disimpan di `_arsip-backend-rust/` (tidak ikut di-deploy).

```
rakit/
├─ api/index.js         satu fungsi Vercel; semua /api/* masuk ke sini
├─ server/              logika API (auth, verifikasi, undangan, proyek, sprint, tugas, waktu, retro)
├─ migrations/          skema database (diterapkan otomatis saat build)
├─ scripts/migrate.mjs  penerap migrasi · dev-server.mjs: API lokal
├─ frontend/            React + Vite (tidak berubah)
├─ tests/run.mjs        uji end-to-end (npm test)
└─ vercel.json          build, rewrite /api, fallback SPA
```

## Yang perlu disiapkan (semua ada paket gratis)

1. Akun **GitHub**, **Vercel**, **Neon**.
2. Satu layanan **SMTP** untuk kirim email. Pilih salah satu:
   - **Brevo** (disarankan, 300 email/hari gratis, tidak butuh domain sendiri), atau
   - **Gmail** dengan *App Password* (butuh verifikasi 2 langkah aktif).

> Tanpa SMTP aplikasi tetap jalan, tetapi pengguna baru **tidak menerima tautan verifikasi** sehingga tidak bisa masuk.
> Jadi langkah 2 wajib.

## Langkah 1 — Buat database di Neon

1. Masuk ke https://console.neon.tech → **Create project**.
2. Nama bebas (mis. `rakit`), Postgres versi 16 atau 17, **Region: Asia Pacific (Singapore)** (dekat dengan Vercel `sin1` yang dipakai di `vercel.json`).
3. Di dashboard klik **Connect**. Nyalakan **Connection pooling** lalu salin connection string. Bentuknya:
   `postgresql://user:password@ep-xxxx-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require`
   (ada `-pooler` di host). Simpan, ini `DATABASE_URL`.
4. Tabel **tidak perlu dibuat manual**: dibuat otomatis oleh migrasi saat deploy.

## Langkah 2 — Siapkan SMTP

### Opsi A: Brevo
1. Daftar di https://www.brevo.com.
2. **Senders, Domains & Dedicated IPs → Senders → Add a sender**: isi nama dan alamat email Anda, lalu buka email konfirmasinya. Alamat inilah `SMTP_FROM`.
3. **SMTP & API → SMTP → Generate a new SMTP key**. Catat:
   - `SMTP_HOST` = `smtp-relay.brevo.com`, `SMTP_PORT` = `587`, `SMTP_TLS` = `starttls`
   - `SMTP_USERNAME` = *Login* yang tertera di halaman itu (berbentuk `xxxx@smtp-brevo.com`)
   - `SMTP_PASSWORD` = SMTP key tadi
   - `SMTP_FROM` = `Rakit <alamat-sender-yang-terverifikasi>`

### Opsi B: Gmail
1. Aktifkan verifikasi 2 langkah, lalu buat *App password* di https://myaccount.google.com/apppasswords.
2. `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_TLS=starttls`, `SMTP_USERNAME=alamat@gmail.com`, `SMTP_PASSWORD=` (16 karakter app password), `SMTP_FROM=Rakit <alamat@gmail.com>`.

## Langkah 3 — Unggah kode ke GitHub

Ekstrak zip, lalu dari folder `rakit`:

```bash
git init
git add .
git commit -m "Rakit untuk Vercel + Neon"
git branch -M main
git remote add origin https://github.com/USERNAME/rakit.git   # buat repo kosong dulu di GitHub
git push -u origin main
```

(`.env` sudah di `.gitignore`, rahasia tidak ikut terunggah.)

## Langkah 4 — Deploy di Vercel

1. https://vercel.com/new → **Import** repo `rakit`.
2. **Framework Preset: Other**. Biarkan *Root Directory* kosong (`./`). Build/Output sudah diatur oleh `vercel.json`.
3. Buka **Environment Variables** dan isi (semua environment: Production, Preview, Development):

| Nama | Nilai |
| --- | --- |
| `DATABASE_URL` | connection string Neon (pooled) dari Langkah 1 |
| `JWT_SECRET` | string acak ≥16 karakter, mis. hasil `openssl rand -hex 32` |
| `SMTP_HOST` `SMTP_PORT` `SMTP_TLS` `SMTP_USERNAME` `SMTP_PASSWORD` `SMTP_FROM` | dari Langkah 2 |
| `APP_URL` | *(opsional)* kosongkan dulu; isi hanya bila memakai domain sendiri, mis. `https://rakit.contoh.com` |

   Alternatif: di tab **Storage** Vercel pilih **Neon → Connect**; `DATABASE_URL` dan `DATABASE_URL_UNPOOLED` terisi otomatis.
4. Klik **Deploy**. Saat build, `npm run build` akan:
   menerapkan migrasi ke Neon → memasang dependensi frontend → membangun frontend.
   Di log harus muncul `[migrate] selesai: 3 migrasi baru diterapkan.`

## Langkah 5 — Periksa

Buka `https://nama-proyek.vercel.app/api/health`. Harus tampil:

```json
{"ok":true,"db":true,"jwt_secret_set":true,"smtp_configured":true,"app_url":"https://nama-proyek.vercel.app"}
```

Bila ada yang `false`, lihat bagian *Troubleshooting*.

## Langkah 6 — Uji semua fitur

1. **Daftar** akun A → email berisi tombol *Verifikasi email* tiba (cek folder Spam bila perlu) → klik → **Masuk**.
2. Buat proyek lewat wizard; coba Board, Sprint, Linimasa, Waktu, Retro.
3. **Undang anggota**: halaman *Tim → Undang*, isi email orang kedua (B). Email undangan terkirim; jika email gagal, tautan undangan tetap ditampilkan untuk disalin.
4. B membuka tautan → **mendaftar dengan email yang sama persis** (atau masuk bila sudah punya akun) → verifikasi → buka lagi tautan undangan → *Terima undangan*. Proyek muncul di daftar B.
5. Hak akses: anggota bisa melihat dan mengubah tugas, fitur, sprint, waktu, retro. Hanya pemilik yang boleh mengubah pengaturan, menghapus proyek, dan mengelola undangan atau mengeluarkan anggota (tab *Akses & undangan*).

Aturan penting: tautan verifikasi berlaku 24 jam, undangan 7 hari, keduanya sekali pakai; undangan hanya bisa diterima oleh akun
ber-email sama dengan yang diundang.

## Pembaruan berikutnya

`git push` ke `main` → Vercel build ulang otomatis. Migrasi baru (file `.sql` berikutnya di `migrations/`) diterapkan otomatis; yang sudah pernah jalan dilewati.
Preview deployment memakai database yang sama kecuali Anda mengatur `DATABASE_URL` khusus Preview (disarankan: buat *branch* Neon terpisah).

## Domain sendiri

Vercel → Settings → Domains → tambahkan domain. Lalu set `APP_URL=https://domain-anda` dan deploy ulang agar tautan email memakai domain itu.
Untuk `SMTP_FROM` dengan domain sendiri, verifikasi domain (SPF/DKIM) di Brevo agar email tidak masuk Spam.

## Menjalankan di komputer sendiri

```bash
cp .env.example .env        # isi DATABASE_URL (boleh pakai Neon), JWT_SECRET; SMTP boleh kosong
npm install
npm --prefix frontend install
npm run migrate
npm run dev:api             # terminal 1: API di :8080
npm run dev:web             # terminal 2: http://localhost:5173
```

Bila `SMTP_HOST` kosong, tautan verifikasi/undangan dicetak di terminal `dev:api`. Uji otomatis (pakai database uji, bukan produksi): `npm test`.

## Troubleshooting

| Gejala | Penyebab & solusi |
| --- | --- |
| Build gagal: `DATABASE_URL belum diatur` | Env var belum diisi untuk environment itu. Isi, lalu **Redeploy**. |
| Build gagal saat migrasi / `password authentication failed` | Connection string salah/kedaluwarsa; salin ulang dari Neon. |
| `/api/health` → `db:false` | `DATABASE_URL` salah, atau project Neon baru bangun dari tidur: coba lagi beberapa detik. |
| `jwt_secret_set:false` | `JWT_SECRET` kosong atau <16 karakter. |
| Daftar berhasil tapi email tak datang | Cek `smtp_configured` di `/api/health`; lihat Vercel → Logs (cari `gagal mengirim email`). Pastikan `SMTP_FROM` adalah sender yang terverifikasi di Brevo, atau app password Gmail benar. Cek folder Spam. |
| Pesan "Email verifikasi gagal dikirim" | Kredensial SMTP salah. Setelah dibenahi dan redeploy, klik *kirim ulang* di halaman masuk. |
| Tautan email menuju alamat salah | Atur `APP_URL` ke alamat publik yang benar. |
| Tautan verifikasi/undangan "tidak valid" | Sudah dipakai atau kedaluwarsa. Minta kirim ulang (verifikasi) atau pemilik mengundang ulang. |
| 404 pada `/api/...` | Pastikan `vercel.json` ada di root repo dan Root Directory proyek Vercel kosong. |
| Halaman putih / 404 saat refresh di `/proyek/...` | Pastikan `outputDirectory` `frontend/dist` terbaca (cek log build); rewrite SPA ada di `vercel.json`. |
| Preview deployment tak bisa dibuka | Preview dilindungi login Vercel (Deployment Protection); gunakan URL Production. |
