-- Esquema inicial do student-service, igual ao que o serviço criava no boot (idempotente: bancos antigos não perdem nada).

CREATE TABLE IF NOT EXISTS students (
  id SERIAL PRIMARY KEY,
  registration VARCHAR(30) UNIQUE NOT NULL,
  name VARCHAR(120) NOT NULL,
  birth_date DATE,
  address TEXT,
  contact VARCHAR(120),
  class_name VARCHAR(60),
  active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE students ADD COLUMN IF NOT EXISTS email VARCHAR(160);
CREATE INDEX IF NOT EXISTS students_email_lower_idx ON students (lower(email));

CREATE TABLE IF NOT EXISTS student_guardians (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(160) NOT NULL,
  phone VARCHAR(30),
  relationship VARCHAR(40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS student_guardians_student_email_uidx ON student_guardians (student_id, lower(email));
CREATE INDEX IF NOT EXISTS student_guardians_email_lower_idx ON student_guardians (lower(email));

CREATE TABLE IF NOT EXISTS student_documents (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  kind VARCHAR(40) NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  mime_type VARCHAR(100) NOT NULL,
  size_bytes INTEGER NOT NULL,
  content BYTEA NOT NULL,
  uploaded_by INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS student_documents_student_idx ON student_documents (student_id);

CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID UNIQUE NOT NULL,
  type TEXT NOT NULL,
  envelope JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
