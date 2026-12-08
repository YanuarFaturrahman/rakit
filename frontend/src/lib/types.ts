export interface User {
  id: string;
  email: string;
  name: string;
  email_verified_at?: string | null;
}

export interface Column {
  key: string;
  label: string;
  wip: number; // 0 = tanpa batas
}

export interface CeremonyCfg {
  on: boolean;
  time: string;
  duration: number;
}

export interface Settings {
  columns: Column[];
  dod: string[];
  ceremonies: { daily: CeremonyCfg; planning: CeremonyCfg; review: CeremonyCfg; retro: CeremonyCfg };
  auto_ceremonies: boolean;
  enforce_wip: boolean;
  board_scope: 'sprint' | 'all';
}

export type Methodology = 'hybrid' | 'scrum' | 'kanban';

export interface Project {
  id: string;
  name: string;
  key: string;
  description: string;
  status: 'active' | 'paused' | 'archived';
  start_date: string | null;
  target_date: string | null;
  methodology: Methodology;
  sprint_length_days: number;
  focus_factor: number;
  settings: Partial<Settings>;
  created_at: string;
}

export interface ProjectSummary extends Project {
  member_count: number;
  feature_total: number;
  feature_done: number;
  task_total: number;
  task_done: number;
  /** false bila proyek ini dibagikan oleh orang lain. */
  is_owner: boolean;
}

export interface Team {
  id: string;
  project_id: string;
  name: string;
  focus: string;
  color: string;
  position: number;
}

export type RoleKind = 'product_owner' | 'scrum_master' | 'developer' | 'stakeholder';

export interface Role {
  id: string;
  project_id: string;
  name: string;
  kind: RoleKind;
  color: string;
  responsibilities: string[];
  position: number;
}

export interface Member {
  id: string;
  project_id: string;
  team_id: string | null;
  role_id: string | null;
  name: string;
  email: string;
  capacity_hours: number;
  color: string;
  /** Akun yang terhubung ke anggota ini (terisi setelah undangan diterima). */
  user_id: string | null;
}

export type Priority = 'low' | 'medium' | 'high' | 'critical';
export type FeatureStatus = 'todo' | 'in_progress' | 'blocked' | 'done';

export interface Feature {
  id: string;
  project_id: string;
  team_id: string | null;
  title: string;
  description: string;
  priority: Priority;
  status: FeatureStatus;
  start_date: string | null;
  due_date: string | null;
  points: number;
  position: number;
  completed_at: string | null;
  created_at: string;
}

export interface FeatureItem {
  id: string;
  feature_id: string;
  project_id: string;
  title: string;
  done: boolean;
  position: number;
  done_at: string | null;
}

export interface Sprint {
  id: string;
  project_id: string;
  number: number;
  name: string;
  goal: string;
  start_date: string;
  end_date: string;
  status: 'planned' | 'active' | 'completed';
  committed_points: number;
  completed_points: number;
  created_at: string;
}

export interface Task {
  id: string;
  project_id: string;
  feature_id: string | null;
  sprint_id: string | null;
  assignee_id: string | null;
  title: string;
  description: string;
  status: string;
  priority: Priority;
  points: number;
  estimate_minutes: number;
  due_date: string | null;
  blocked: boolean;
  blocked_reason: string;
  position: number;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface TimeRow {
  id: string;
  project_id: string;
  task_id: string | null;
  member_id: string | null;
  user_id: string;
  work_date: string;
  minutes: number;
  note: string;
  timer_started_at: string | null;
  task_title: string | null;
  project_name: string | null;
}

export type EventKind = 'planning' | 'review' | 'retro' | 'daily' | 'milestone' | 'release' | 'meeting';

export interface EventRow {
  id: string;
  project_id: string;
  sprint_id: string | null;
  kind: EventKind;
  title: string;
  starts_on: string;
  start_time: string;
  duration_minutes: number;
  notes: string;
}

export type RetroKind = 'went_well' | 'improve' | 'action';

export interface RetroItem {
  id: string;
  project_id: string;
  sprint_id: string;
  kind: RetroKind;
  body: string;
  votes: number;
  done: boolean;
  created_at: string;
}

export interface Activity {
  id: string;
  project_id: string;
  text: string;
  created_at: string;
  actor: string | null;
}

export interface Bundle {
  project: Project;
  teams: Team[];
  roles: Role[];
  members: Member[];
  features: Feature[];
  items: FeatureItem[];
  sprints: Sprint[];
  tasks: Task[];
  events: EventRow[];
  my_role: 'owner' | 'member';
}

// ───────── akses & undangan ─────────

export interface AccessPerson {
  user_id: string;
  name: string;
  email: string;
  joined_at: string;
  is_owner: boolean;
}

export interface PendingInvite {
  id: string;
  email: string;
  member_id: string | null;
  invited_by_name: string | null;
  created_at: string;
  expires_at: string;
}

export interface AccessInfo {
  is_owner: boolean;
  people: AccessPerson[];
  invitations: PendingInvite[];
}

export interface InviteResult {
  id: string;
  email: string;
  link: string;
  email_sent: boolean;
}

export interface InvitePreview {
  email: string;
  project_name: string;
  inviter_name: string | null;
}
