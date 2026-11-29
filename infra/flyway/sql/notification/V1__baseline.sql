-- Esquema inicial do notification-service, igual ao que o serviço criava no boot (idempotente: bancos antigos não perdem nada).

CREATE TABLE IF NOT EXISTS event_log (
  event_id TEXT UNIQUE NOT NULL,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  payload JSONB NOT NULL,
  occurred_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE event_log ADD COLUMN IF NOT EXISTS audience TEXT[] NOT NULL DEFAULT '{admin}';
UPDATE event_log SET audience = '{}' WHERE type = 'user.logged' AND audience <> '{}';

CREATE TABLE IF NOT EXISTS notification_cursors (
  user_id INTEGER PRIMARY KEY,
  seen_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS student_contacts (
  student_id INTEGER PRIMARY KEY,
  name TEXT,
  registration TEXT,
  class_name TEXT,
  email TEXT,
  guardian_emails TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS personal_notifications (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT NOT NULL,
  recipient_email VARCHAR(160) NOT NULL,
  student_id INTEGER,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at TIMESTAMPTZ,
  emailed_at TIMESTAMPTZ,
  UNIQUE (event_id, recipient_email)
);

CREATE INDEX IF NOT EXISTS personal_notifications_recipient_idx
  ON personal_notifications (recipient_email, created_at DESC);
