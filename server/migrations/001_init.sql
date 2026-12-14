CREATE EXTENSION IF NOT EXISTS citext;

-- Liens magiques (on ne stocke que l'empreinte du jeton)
CREATE TABLE magic_links (
  token_hash   text PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('consultant', 'client')),
  subject      text NOT NULL,           -- id utilisateur Jarvi (consultant) ou email (client)
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash   text PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('consultant', 'client')),
  subject      text NOT NULL,
  display_name text NOT NULL DEFAULT '',
  expires_at   timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Un partage = un projet de recrutement Jarvi ouvert à ses contacts clients
CREATE TABLE shares (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  jarvi_project_id uuid NOT NULL UNIQUE,
  project_name     text NOT NULL DEFAULT '',
  company_name     text NOT NULL DEFAULT '',
  owner_user_id    uuid NOT NULL,          -- consultant qui a ouvert le partage (reçoit les notifications)
  owner_name       text NOT NULL DEFAULT '',
  owner_email      text NOT NULL DEFAULT '',
  enabled          boolean NOT NULL DEFAULT true,
  anonymous        boolean NOT NULL DEFAULT false,
  stage_ids        uuid[] NOT NULL DEFAULT '{}',
  fields           text[] NOT NULL DEFAULT '{}',
  project_closed   boolean NOT NULL DEFAULT false, -- projet archivé / en stand-by dans Jarvi
  last_synced_at   timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Profils que le consultant a choisi de masquer bien qu'ils soient dans un statut partagé
CREATE TABLE share_hidden_profiles (
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  PRIMARY KEY (share_id, jarvi_profile_id)
);

-- Contacts clients (rattachés au projet dans Jarvi)
CREATE TABLE share_contacts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  email            citext NOT NULL,
  name             text NOT NULL DEFAULT '',
  job_title        text NOT NULL DEFAULT '',
  attached         boolean NOT NULL DEFAULT true,  -- toujours rattaché au projet dans Jarvi
  invited_at       timestamptz,
  last_seen_at     timestamptz,
  UNIQUE (share_id, jarvi_profile_id)
);
CREATE INDEX share_contacts_email_idx ON share_contacts (email);

-- Copie locale des candidats visibles, alimentée par la synchronisation
CREATE TABLE candidates (
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  stage_id         uuid NOT NULL,
  stage_title      text NOT NULL DEFAULT '',
  anon_number      integer NOT NULL,
  data             jsonb NOT NULL,
  shared_since     timestamptz NOT NULL DEFAULT now(),
  synced_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (share_id, jarvi_profile_id)
);

-- Numérotation stable des profils anonymes, conservée même si le profil sort puis revient
CREATE TABLE anon_numbers (
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  anon_number      integer NOT NULL,
  PRIMARY KEY (share_id, jarvi_profile_id)
);

-- Avis d'un contact client sur un candidat
CREATE TABLE feedback (
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  contact_id       uuid NOT NULL REFERENCES share_contacts(id) ON DELETE CASCADE,
  rating           smallint CHECK (rating BETWEEN 1 AND 5),
  decision         text CHECK (decision IN ('validated', 'meet', 'refused')),
  refusal_reason   text,
  meeting_date     date,
  availability     text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (share_id, jarvi_profile_id, contact_id)
);

-- Fil d'échanges sur un candidat (clients et consultants)
CREATE TABLE comments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid NOT NULL,
  author_kind      text NOT NULL CHECK (author_kind IN ('consultant', 'client')),
  author_id        text NOT NULL,
  author_name      text NOT NULL,
  body             text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_candidate_idx ON comments (share_id, jarvi_profile_id, created_at);

-- Journal d'activité (fil « retours clients en direct »)
CREATE TABLE activity (
  id               bigserial PRIMARY KEY,
  share_id         uuid NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
  jarvi_profile_id uuid,
  actor_name       text NOT NULL,
  summary          text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_share_idx ON activity (share_id, created_at DESC);

-- File d'attente des écritures vers l'historique Jarvi (rejouées en cas d'échec)
CREATE TABLE jarvi_outbox (
  id               bigserial PRIMARY KEY,
  payload          jsonb NOT NULL,
  attempts         integer NOT NULL DEFAULT 0,
  last_error       text,
  done_at          timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sync_state (
  key   text PRIMARY KEY,
  value text NOT NULL
);
