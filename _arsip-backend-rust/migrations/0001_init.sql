-- Rakit: skema awal. Membutuhkan PostgreSQL 13+ (gen_random_uuid bawaan).

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_idx ON users (lower(email));

CREATE TABLE projects (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name               TEXT NOT NULL,
    key                TEXT NOT NULL DEFAULT '',
    description        TEXT NOT NULL DEFAULT '',
    status             TEXT NOT NULL DEFAULT 'active',      -- active | paused | archived
    start_date         DATE,
    target_date        DATE,
    methodology        TEXT NOT NULL DEFAULT 'hybrid',      -- hybrid | scrum | kanban
    sprint_length_days INT  NOT NULL DEFAULT 14,
    focus_factor       DOUBLE PRECISION NOT NULL DEFAULT 0.7,
    settings           JSONB NOT NULL DEFAULT '{}'::jsonb,   -- kolom board, WIP, DoD, seremoni
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX projects_owner_idx ON projects(owner_id);

CREATE TABLE teams (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name       TEXT NOT NULL,
    focus      TEXT NOT NULL DEFAULT '',
    color      TEXT NOT NULL DEFAULT '#6D3AE0',
    position   INT  NOT NULL DEFAULT 0
);
CREATE INDEX teams_project_idx ON teams(project_id);

CREATE TABLE roles (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name             TEXT NOT NULL,
    kind             TEXT NOT NULL DEFAULT 'developer',     -- product_owner | scrum_master | developer | stakeholder
    color            TEXT NOT NULL DEFAULT '#4A22D6',
    responsibilities TEXT[] NOT NULL DEFAULT '{}',
    position         INT NOT NULL DEFAULT 0
);
CREATE INDEX roles_project_idx ON roles(project_id);

CREATE TABLE members (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id     UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    team_id        UUID REFERENCES teams(id) ON DELETE SET NULL,
    role_id        UUID REFERENCES roles(id) ON DELETE SET NULL,
    name           TEXT NOT NULL,
    email          TEXT NOT NULL DEFAULT '',
    capacity_hours INT  NOT NULL DEFAULT 30,                -- jam kerja efektif per minggu
    color          TEXT NOT NULL DEFAULT '#6D3AE0'
);
CREATE INDEX members_project_idx ON members(project_id);

CREATE TABLE features (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id   UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    team_id      UUID REFERENCES teams(id) ON DELETE SET NULL,
    title        TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    priority     TEXT NOT NULL DEFAULT 'medium',            -- low | medium | high | critical
    status       TEXT NOT NULL DEFAULT 'todo',              -- todo | in_progress | blocked | done
    start_date   DATE,
    due_date     DATE,
    points       INT  NOT NULL DEFAULT 0,
    position     INT  NOT NULL DEFAULT 0,
    completed_at TIMESTAMPTZ,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX features_project_idx ON features(project_id);

CREATE TABLE feature_items (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    feature_id UUID NOT NULL REFERENCES features(id) ON DELETE CASCADE,
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    done       BOOLEAN NOT NULL DEFAULT false,
    position   INT NOT NULL DEFAULT 0,
    done_at    TIMESTAMPTZ
);
CREATE INDEX feature_items_feature_idx ON feature_items(feature_id);
CREATE INDEX feature_items_project_idx ON feature_items(project_id);

CREATE TABLE sprints (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    number           INT  NOT NULL,
    name             TEXT NOT NULL,
    goal             TEXT NOT NULL DEFAULT '',
    start_date       DATE NOT NULL,
    end_date         DATE NOT NULL,
    status           TEXT NOT NULL DEFAULT 'planned',       -- planned | active | completed
    committed_points INT NOT NULL DEFAULT 0,
    completed_points INT NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX sprints_project_idx ON sprints(project_id);
CREATE UNIQUE INDEX sprints_one_active_idx ON sprints(project_id) WHERE status = 'active';

CREATE TABLE tasks (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    feature_id       UUID REFERENCES features(id) ON DELETE SET NULL,
    sprint_id        UUID REFERENCES sprints(id) ON DELETE SET NULL,
    assignee_id      UUID REFERENCES members(id) ON DELETE SET NULL,
    title            TEXT NOT NULL,
    description      TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL DEFAULT 'backlog',       -- backlog | kunci kolom di pengaturan board | done
    priority         TEXT NOT NULL DEFAULT 'medium',
    points           INT  NOT NULL DEFAULT 0,
    estimate_minutes INT  NOT NULL DEFAULT 0,
    due_date         DATE,
    blocked          BOOLEAN NOT NULL DEFAULT false,
    blocked_reason   TEXT NOT NULL DEFAULT '',
    position         DOUBLE PRECISION NOT NULL DEFAULT 0,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    started_at       TIMESTAMPTZ,
    completed_at     TIMESTAMPTZ
);
CREATE INDEX tasks_project_idx ON tasks(project_id);
CREATE INDEX tasks_sprint_idx ON tasks(sprint_id);
CREATE INDEX tasks_feature_idx ON tasks(feature_id);

CREATE TABLE time_entries (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    task_id          UUID REFERENCES tasks(id) ON DELETE SET NULL,
    member_id        UUID REFERENCES members(id) ON DELETE SET NULL,
    user_id          UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    work_date        DATE NOT NULL,
    minutes          INT  NOT NULL DEFAULT 0,
    note             TEXT NOT NULL DEFAULT '',
    timer_started_at TIMESTAMPTZ                             -- terisi = timer sedang berjalan
);
CREATE INDEX time_entries_project_idx ON time_entries(project_id, work_date);
CREATE UNIQUE INDEX time_entries_one_running_idx ON time_entries(user_id) WHERE timer_started_at IS NOT NULL;

CREATE TABLE events (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id       UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sprint_id        UUID REFERENCES sprints(id) ON DELETE CASCADE,
    kind             TEXT NOT NULL DEFAULT 'meeting',        -- planning | review | retro | daily | milestone | release | meeting
    title            TEXT NOT NULL,
    starts_on        DATE NOT NULL,
    start_time       TIME NOT NULL DEFAULT '09:00',
    duration_minutes INT  NOT NULL DEFAULT 60,
    notes            TEXT NOT NULL DEFAULT ''
);
CREATE INDEX events_project_idx ON events(project_id, starts_on);

CREATE TABLE retro_items (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    sprint_id  UUID NOT NULL REFERENCES sprints(id) ON DELETE CASCADE,
    kind       TEXT NOT NULL,                                -- went_well | improve | action
    body       TEXT NOT NULL,
    votes      INT  NOT NULL DEFAULT 0,
    done       BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX retro_project_idx ON retro_items(project_id);

CREATE TABLE activity (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    UUID REFERENCES users(id) ON DELETE SET NULL,
    text       TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX activity_project_idx ON activity(project_id, created_at DESC);
