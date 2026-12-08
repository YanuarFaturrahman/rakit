-- Undangan anggota: pemilik proyek mengundang orang lewat email; setelah menerima,
-- orang itu menjadi kolaborator dan bisa membuka serta mengubah proyek (kecuali hapus proyek,
-- ubah pengaturan proyek, dan mengelola undangan, yang tetap hanya untuk pemilik).

CREATE TABLE project_collaborators (
    project_id UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    added_by   UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (project_id, user_id)
);
CREATE INDEX project_collaborators_user_idx ON project_collaborators(user_id);

CREATE TABLE project_invitations (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  UUID NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    email       TEXT NOT NULL,                    -- selalu huruf kecil
    member_id   UUID REFERENCES members(id) ON DELETE SET NULL,  -- anggota proyek yang akan dihubungkan ke akun
    invited_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    token_hash  TEXT NOT NULL UNIQUE,             -- SHA-256 dari token; token asli hanya ada di email/tautan
    expires_at  TIMESTAMPTZ NOT NULL,
    accepted_at TIMESTAMPTZ,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Satu undangan tertunda per email per proyek (undangan ulang menggantikan yang lama).
CREATE UNIQUE INDEX project_invitations_pending_idx
    ON project_invitations (project_id, email) WHERE accepted_at IS NULL;

-- Anggota proyek (catatan tim) yang sudah punya akun terhubung.
ALTER TABLE members ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE SET NULL;
