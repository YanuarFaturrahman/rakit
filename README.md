# Rakit — manajemen proyek software (Agile · Scrum · Kanban)

Aplikasi web untuk mengelola proyek pengembangan software: atur jumlah tim, peran beserta job desk,
pilih cara kerja (Scrum, Kanban, atau campuran), centang fitur yang sudah selesai, atur tenggat,
dan catat waktu kerja.

**Teknologi:** React 18 + TypeScript (Vite) · API serverless Node.js (Vercel Functions) · PostgreSQL (Neon)

> **Deploy:** ikuti [TUTORIAL.md](TUTORIAL.md) (Vercel + Neon + verifikasi email + undangan anggota). Backend Rust lama diarsipkan di `_arsip-backend-rust/`.

## Fitur

| Area | Isi |
| --- | --- |
| Pembuatan proyek | Wizard 7 langkah: dasar → metodologi → jumlah tim → peran & job desk → anggota → fitur awal → tinjau |
| Tim & peran | Banyak tim berwarna, 11 templat peran (Product Owner, Scrum Master, Tech Lead, Frontend/Backend/Mobile, QA, UI/UX, DevOps, BA, Stakeholder) dengan job desk yang bisa diedit, kapasitas jam per anggota |
| Metodologi | Preset Scrum-ban, Scrum, Kanban: panjang sprint, kolom board, batas WIP (peringatan atau ditegakkan), seremoni, definition of done |
| Fitur | Checklist yang bisa dicentang; status fitur dan persentase dihitung otomatis; tenggat per fitur; penilaian risiko (sesuai jadwal / berisiko / terlambat) |
| Sprint | Backlog produk, perencanaan sprint, perbandingan estimasi vs kapasitas tim, burndown, velocity, selesaikan sprint dan pindahkan sisa tugas |
| Board | Kanban drag-and-drop (di layar sentuh memakai menu pindah), filter, penanda terhambat, batas WIP |
| Linimasa | Gantt: sprint, fitur dengan progres, tonggak, target rilis, garis hari ini |
| Waktu | Timer, catatan manual, rekap mingguan per anggota, agenda seremoni otomatis (planning, review, retro) |
| Undang anggota | Pemilik mengundang lewat email (halaman Tim → Undang); penerima masuk/daftar dengan email itu lalu menerima undangan dan bisa ikut mengerjakan proyek. Tab "Akses & undangan" untuk melihat siapa yang punya akses, kirim ulang, batalkan, atau mengeluarkan anggota |
| Retro | Catatan per sprint (berjalan baik / perlu diperbaiki / tindak lanjut), pemungutan suara |

## Menjalankan

Lihat bagian *Menjalankan di komputer sendiri* dan langkah deploy di [TUTORIAL.md](TUTORIAL.md).

## Verifikasi email

Akun baru **wajib memverifikasi email** sebelum bisa masuk. Setelah daftar, aplikasi mengirim tautan
(berlaku 24 jam) ke email tersebut; akun baru aktif setelah tautan dibuka. Ini mencegah pendaftaran dengan
email palsu atau milik orang lain.

Isi pengaturan SMTP di `.env` (lihat `.env.example`: `APP_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`,
`SMTP_PASSWORD`, `SMTP_TLS`, `SMTP_FROM`). Untuk uji lokal, kosongkan `SMTP_HOST`: email tidak dikirim dan
tautan verifikasi dicetak di log server (terminal `npm run dev:api` atau log fungsi di Vercel). Jangan dipakai di produksi.

Akun yang dibuat sebelum fitur ini ada tidak otomatis terverifikasi: saat masuk, pemiliknya diminta
memverifikasi email dulu (ada tombol kirim ulang).

## Undang anggota ke proyek

1. Pemilik proyek buka **Tim → Undang** (atau tombol **Undang** di samping anggota di tab Anggota), isi email, lalu kirim.
2. Penerima mendapat email berisi tautan `/undangan?token=...` (berlaku 7 hari). Ia harus **masuk atau mendaftar dengan email yang sama**
   dengan yang diundang; setelah itu klik **Terima undangan**.
3. Setelah diterima, proyek muncul di daftar proyeknya (berlabel "Dibagikan"). Akun otomatis dihubungkan ke anggota
   proyek yang dipilih saat mengundang, atau yang emailnya sama.

Hak akses: anggota yang diundang bisa membuka dan mengubah tugas, fitur, sprint, waktu, agenda, dan retro. **Hanya pemilik** yang bisa
mengubah pengaturan proyek, menghapus proyek, serta mengundang/membatalkan/mengeluarkan anggota. Anggota boleh keluar sendiri.

Email undangan memakai pengaturan SMTP yang sama dengan verifikasi email. Bila `SMTP_HOST` kosong atau pengiriman gagal, aplikasi
menampilkan **tautan undangan** yang bisa disalin dan dibagikan manual (tautan juga dicatat di log server).

## Struktur

```
api/index.js   fungsi serverless Vercel (semua /api/*)
server/        logika API Node: auth, verifikasi email, undangan, proyek, planning, tracking, mail
migrations/    skema SQL (0001 inti, 0002 verifikasi email, 0003 undangan); diterapkan oleh scripts/migrate.mjs
frontend/      React + Vite (src/pages, src/components, src/lib)
tests/run.mjs  uji end-to-end (npm test)
vercel.json    build, rewrite /api, fallback SPA
_arsip-backend-rust/  backend Rust/Axum lama (arsip, tidak dipakai)
```

## Catatan

- Pengguna hanya bisa melihat proyek miliknya atau proyek yang ia terima undangannya (otorisasi di setiap endpoint).
- Kata sandi di-hash dengan scrypt; sesi memakai JWT 14 hari di `localStorage`. Token verifikasi dan undangan acak 256-bit,
  hanya hash-nya yang disimpan, sekali pakai, dan pengiriman ulang dibatasi.
- Uji otomatis (`npm test`) memakai database uji; 39 langkah mencakup seluruh alur termasuk verifikasi dan undangan.
