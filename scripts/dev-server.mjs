// Server API lokal (port 8080) untuk pengembangan: jalankan bersama `npm run dev:web` (Vite memproksi /api ke sini).
import './loadenv.mjs';
import http from 'node:http';
import { handle } from '../server/app.js';

const port = Number(process.env.PORT) || 8080;
http.createServer((req, res) => void handle(req, res)).listen(port, () => {
  console.log(`API Rakit lokal: http://localhost:${port}/api/health`);
});
