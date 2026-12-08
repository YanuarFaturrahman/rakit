// Muat berkas .env di folder proyek (bila ada) tanpa menimpa variabel yang sudah diatur.
try {
  process.loadEnvFile(new URL('../.env', import.meta.url));
} catch {
  /* tidak ada .env: pakai environment bawaan (mis. di Vercel) */
}
