// Satu-satunya fungsi serverless Vercel: semua permintaan /api/* diarahkan ke sini (lihat vercel.json).
import { handle } from '../server/app.js';

export default handle;
