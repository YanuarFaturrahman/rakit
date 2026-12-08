import type { Methodology, RoleKind, Settings } from './types';
import { DEFAULT_COLUMNS, DEFAULT_DOD } from './util';

export interface RoleTemplate {
  name: string;
  kind: RoleKind;
  color: string;
  summary: string;
  responsibilities: string[];
}

export const ROLE_TEMPLATES: RoleTemplate[] = [
  {
    name: 'Product Owner',
    kind: 'product_owner',
    color: '#6D3AE0',
    summary: 'Pemilik nilai produk dan urutan prioritas.',
    responsibilities: [
      'Menyusun dan memprioritaskan product backlog',
      'Menjelaskan visi dan tujuan sprint kepada tim',
      'Menerima atau menolak hasil kerja saat sprint review',
      'Menjadi penghubung dengan klien dan pemangku kepentingan',
      'Mengukur nilai bisnis dari setiap rilis',
    ],
  },
  {
    name: 'Scrum Master',
    kind: 'scrum_master',
    color: '#0EA5C6',
    summary: 'Penjaga proses dan penyingkir hambatan.',
    responsibilities: [
      'Memfasilitasi daily scrum, planning, review, dan retrospektif',
      'Menyingkirkan hambatan yang dialami tim',
      'Menjaga kesepakatan proses (batas WIP, definition of done)',
      'Memantau alur kerja: cycle time, tugas macet, beban tim',
      'Melindungi tim dari gangguan di tengah sprint',
    ],
  },
  {
    name: 'Tech Lead',
    kind: 'developer',
    color: '#4A22D6',
    summary: 'Arah teknis dan kualitas kode.',
    responsibilities: [
      'Menentukan arsitektur dan standar teknis',
      'Mereview desain dan pull request yang kritis',
      'Memecah fitur besar menjadi tugas teknis yang bisa dikerjakan',
      'Mengelola utang teknis dan risikonya',
      'Membimbing engineer lain',
    ],
  },
  {
    name: 'Frontend Engineer',
    kind: 'developer',
    color: '#3B6CF6',
    summary: 'Antarmuka web yang cepat dan mudah diakses.',
    responsibilities: [
      'Mengimplementasikan antarmuka sesuai desain',
      'Mengintegrasikan API dan mengelola state aplikasi',
      'Menjaga aksesibilitas dan performa halaman',
      'Menulis tes komponen',
      'Menjaga konsistensi design system',
    ],
  },
  {
    name: 'Backend Engineer',
    kind: 'developer',
    color: '#1FBF8F',
    summary: 'API, data, dan logika bisnis.',
    responsibilities: [
      'Merancang dan membangun API',
      'Merancang skema database dan migrasi',
      'Menerapkan autentikasi dan otorisasi',
      'Menjaga performa, log, dan observabilitas layanan',
      'Mendokumentasikan kontrak API',
    ],
  },
  {
    name: 'Mobile Engineer',
    kind: 'developer',
    color: '#F0568B',
    summary: 'Aplikasi Android dan iOS.',
    responsibilities: [
      'Membangun fitur aplikasi mobile',
      'Mengelola penyimpanan lokal dan mode offline',
      'Mengurus build, signing, dan rilis ke store',
      'Memantau crash dan performa di perangkat nyata',
    ],
  },
  {
    name: 'QA Engineer',
    kind: 'developer',
    color: '#F5A524',
    summary: 'Memastikan fitur benar-benar memenuhi kriteria.',
    responsibilities: [
      'Menyusun skenario uji dari kriteria penerimaan',
      'Pengujian eksploratif dan regresi',
      'Membuat otomasi tes API dan end-to-end',
      'Melaporkan dan memverifikasi perbaikan bug',
      'Memastikan definition of done terpenuhi sebelum tugas ditutup',
    ],
  },
  {
    name: 'UI/UX Designer',
    kind: 'developer',
    color: '#EF6C4D',
    summary: 'Alur pengguna dan tampilan.',
    responsibilities: [
      'Riset pengguna dan pemetaan alur',
      'Wireframe, prototipe, dan desain visual',
      'Merawat design system',
      'Uji kegunaan bersama pengguna',
      'Serah terima desain ke developer',
    ],
  },
  {
    name: 'DevOps Engineer',
    kind: 'developer',
    color: '#8B5CF6',
    summary: 'Pipeline rilis dan keandalan sistem.',
    responsibilities: [
      'Membangun dan merawat pipeline CI/CD',
      'Mengelola infrastruktur dan lingkungan (dev, staging, produksi)',
      'Memasang monitoring dan alert',
      'Backup, keamanan, dan rencana pemulihan',
      'Menjalankan rilis dan rollback',
    ],
  },
  {
    name: 'Business Analyst',
    kind: 'developer',
    color: '#0F9D75',
    summary: 'Menerjemahkan kebutuhan bisnis menjadi spesifikasi.',
    responsibilities: [
      'Menggali kebutuhan dan menuliskan user story',
      'Menyusun kriteria penerimaan yang bisa diuji',
      'Memetakan proses bisnis',
      'Menjaga keterlacakan kebutuhan hingga rilis',
      'Mendampingi UAT bersama klien',
    ],
  },
  {
    name: 'Klien / Stakeholder',
    kind: 'stakeholder',
    color: '#7C8199',
    summary: 'Pihak yang memberi masukan dan persetujuan.',
    responsibilities: [
      'Memberi masukan saat sprint review',
      'Menyetujui ruang lingkup dan anggaran',
      'Menyediakan akses dan informasi bisnis yang dibutuhkan',
    ],
  },
];

export const ROLE_KIND_LABEL: Record<RoleKind, string> = {
  product_owner: 'Product Owner',
  scrum_master: 'Scrum Master',
  developer: 'Tim pengembang',
  stakeholder: 'Pemangku kepentingan',
};

export const TEAM_COLORS = ['#6D3AE0', '#1FBF8F', '#3B6CF6', '#F5A524', '#F0568B', '#0EA5C6', '#8B5CF6', '#EF6C4D'];

export const TEAM_FOCUS_IDEAS = ['Frontend', 'Backend', 'Mobile', 'QA', 'Platform', 'Desain', 'Produk', 'Data'];

// ───────── preset metodologi (Agile · Scrum · Kanban) ─────────

export interface MethodPreset {
  key: Methodology;
  title: string;
  tagline: string;
  points: string[];
  sprint: number;
  settings: Settings;
}

const baseCeremonies: Settings['ceremonies'] = {
  daily: { on: true, time: '09:30', duration: 15 },
  planning: { on: true, time: '09:00', duration: 120 },
  review: { on: true, time: '14:00', duration: 60 },
  retro: { on: true, time: '15:30', duration: 60 },
};

export const METHOD_PRESETS: MethodPreset[] = [
  {
    key: 'hybrid',
    title: 'Scrum-ban (campuran)',
    tagline: 'Sprint berirama tetap, alur kerja dibatasi WIP seperti Kanban.',
    points: [
      'Sprint 2 minggu dengan planning, review, dan retrospektif',
      'Kolom board dengan batas WIP untuk mencegah pekerjaan menumpuk',
      'Backlog diprioritaskan terus-menerus; cycle time dipantau',
    ],
    sprint: 14,
    settings: {
      columns: DEFAULT_COLUMNS,
      dod: DEFAULT_DOD,
      ceremonies: baseCeremonies,
      auto_ceremonies: true,
      enforce_wip: false,
      board_scope: 'sprint',
    },
  },
  {
    key: 'scrum',
    title: 'Scrum',
    tagline: 'Sprint dengan komitmen jelas dan seremoni lengkap.',
    points: [
      'Tim berkomitmen pada sejumlah poin di setiap sprint',
      'Board hanya menampilkan isi sprint aktif',
      'Tanpa batas WIP; kecepatan diukur lewat velocity',
    ],
    sprint: 14,
    settings: {
      columns: DEFAULT_COLUMNS.map((c) => ({ ...c, wip: 0 })),
      dod: DEFAULT_DOD,
      ceremonies: baseCeremonies,
      auto_ceremonies: true,
      enforce_wip: false,
      board_scope: 'sprint',
    },
  },
  {
    key: 'kanban',
    title: 'Kanban',
    tagline: 'Aliran kerja berkelanjutan tanpa komitmen sprint.',
    points: [
      'Board menampilkan semua pekerjaan yang sedang mengalir',
      'Batas WIP ketat dan ditegakkan',
      'Retrospektif berkala, tanpa planning dan review per sprint',
    ],
    sprint: 14,
    settings: {
      columns: [
        { key: 'todo', label: 'Akan dikerjakan', wip: 0 },
        { key: 'doing', label: 'Dikerjakan', wip: 3 },
        { key: 'review', label: 'Review', wip: 2 },
        { key: 'testing', label: 'Pengujian', wip: 2 },
        { key: 'done', label: 'Selesai', wip: 0 },
      ],
      dod: DEFAULT_DOD,
      ceremonies: {
        ...baseCeremonies,
        planning: { on: false, time: '09:00', duration: 60 },
        review: { on: false, time: '14:00', duration: 60 },
      },
      auto_ceremonies: true,
      enforce_wip: true,
      board_scope: 'all',
    },
  },
];

// ───────── daftar fitur awal (opsional) ─────────

export interface StarterFeature {
  title: string;
  description: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  items: string[];
  focus?: string; // dicocokkan dengan fokus tim bila ada
}

export interface StarterTemplate {
  key: string;
  title: string;
  hint: string;
  features: StarterFeature[];
}

export const STARTERS: StarterTemplate[] = [
  { key: 'blank', title: 'Mulai kosong', hint: 'Anda yang menyusun fitur sendiri.', features: [] },
  {
    key: 'web',
    title: 'Aplikasi web',
    hint: 'Autentikasi, dashboard, notifikasi, rilis.',
    features: [
      {
        title: 'Autentikasi dan akun',
        description: 'Masuk, daftar, dan pengelolaan sesi pengguna.',
        priority: 'high',
        focus: 'Backend',
        items: ['Halaman masuk dan daftar', 'Reset kata sandi lewat email', 'Pengelolaan sesi dan token', 'Peran dan hak akses'],
      },
      {
        title: 'Dashboard utama',
        description: 'Halaman pertama setelah masuk dengan ringkasan data penting.',
        priority: 'high',
        focus: 'Frontend',
        items: ['Kerangka dan navigasi', 'Widget ringkasan data', 'Filter rentang tanggal', 'Keadaan kosong dan memuat'],
      },
      {
        title: 'Notifikasi',
        description: 'Pemberitahuan di aplikasi dan email.',
        priority: 'medium',
        items: ['Model data dan API notifikasi', 'Pusat notifikasi di antarmuka', 'Email transaksional'],
      },
      {
        title: 'Pengaturan akun',
        description: 'Profil dan preferensi pengguna.',
        priority: 'low',
        items: ['Ubah profil', 'Preferensi tampilan dan bahasa', 'Hapus akun'],
      },
      {
        title: 'Rilis dan operasional',
        description: 'Agar aplikasi bisa dirilis dan dipantau dengan aman.',
        priority: 'high',
        focus: 'Platform',
        items: ['Pipeline CI/CD', 'Monitoring dan alert', 'Backup basis data', 'Catatan rilis dan rencana rollback'],
      },
    ],
  },
  {
    key: 'mobile',
    title: 'Aplikasi mobile',
    hint: 'Onboarding, akun, offline, rilis ke store.',
    features: [
      {
        title: 'Onboarding',
        description: 'Pengenalan aplikasi untuk pengguna baru.',
        priority: 'medium',
        items: ['Rancangan alur onboarding', 'Layar sambutan dan izin', 'Pelacakan penyelesaian onboarding'],
      },
      {
        title: 'Akun dan masuk',
        description: 'Autentikasi dari aplikasi mobile.',
        priority: 'high',
        items: ['Masuk dengan email', 'Penyimpanan token yang aman', 'Pemulihan akun'],
      },
      {
        title: 'Mode offline',
        description: 'Aplikasi tetap berguna tanpa koneksi.',
        priority: 'medium',
        items: ['Penyimpanan lokal', 'Antrian sinkronisasi', 'Penanganan konflik data'],
      },
      {
        title: 'Notifikasi push',
        description: 'Pesan yang dikirim ke perangkat.',
        priority: 'medium',
        items: ['Registrasi perangkat', 'Pengiriman dari server', 'Preferensi notifikasi'],
      },
      {
        title: 'Rilis ke store',
        description: 'Persiapan publikasi.',
        priority: 'high',
        items: ['Aset dan deskripsi store', 'Build dan signing', 'Uji beta tertutup', 'Peninjauan store'],
      },
    ],
  },
  {
    key: 'api',
    title: 'Layanan API',
    hint: 'Kontrak, keamanan, data, observabilitas.',
    features: [
      {
        title: 'Kontrak API',
        description: 'Disepakati sebelum implementasi dimulai.',
        priority: 'high',
        items: ['Rancangan endpoint (OpenAPI)', 'Konvensi error dan paginasi', 'Strategi versi'],
      },
      {
        title: 'Keamanan dan akses',
        description: 'Melindungi data dan layanan.',
        priority: 'critical',
        items: ['Autentikasi token', 'Otorisasi per sumber daya', 'Pembatasan laju (rate limiting)', 'Audit log'],
      },
      {
        title: 'Model data dan migrasi',
        description: 'Skema basis data yang bisa berkembang.',
        priority: 'high',
        items: ['Rancangan skema', 'Migrasi otomatis', 'Data awal untuk pengembangan'],
      },
      {
        title: 'Observabilitas',
        description: 'Agar masalah terlihat sebelum pengguna mengeluh.',
        priority: 'medium',
        items: ['Log terstruktur', 'Metrik dan dashboard', 'Alert untuk error dan latensi'],
      },
      {
        title: 'Dokumentasi dan uji beban',
        description: 'Siap dipakai tim lain.',
        priority: 'medium',
        items: ['Dokumentasi untuk konsumen API', 'Skenario uji beban', 'Panduan operasional'],
      },
    ],
  },
];
