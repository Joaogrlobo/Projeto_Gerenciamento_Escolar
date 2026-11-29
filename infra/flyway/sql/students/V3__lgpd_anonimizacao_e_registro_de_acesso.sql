-- LGPD: anonimização do cadastro do aluno (art. 18, IV e VI) e registro das operações com dados pessoais (art. 37).

ALTER TABLE students ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;

-- Sem chave estrangeira para students: o registro precisa sobreviver à exclusão do aluno.
CREATE TABLE IF NOT EXISTS personal_data_access_log (
  id BIGSERIAL PRIMARY KEY,
  student_id INTEGER,
  actor_id INTEGER,
  actor_role VARCHAR(20) NOT NULL,
  action VARCHAR(30) NOT NULL CHECK (action IN (
    'view', 'export', 'update', 'delete', 'anonymize',
    'document_upload', 'document_download', 'document_delete'
  )),
  details JSONB NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS personal_data_access_log_student_idx ON personal_data_access_log (student_id, created_at DESC);
CREATE INDEX IF NOT EXISTS personal_data_access_log_created_idx ON personal_data_access_log (created_at DESC);
