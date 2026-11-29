-- Índices para a busca de alunos (ILIKE '%texto%' em nome, matrícula, turma e e-mail) e para a paginação.
-- Sem índice trigram, cada busca percorre a tabela inteira. Com ele, 10.000+ alunos respondem rápido.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS students_name_trgm_idx ON students USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS students_registration_trgm_idx ON students USING gin (registration gin_trgm_ops);
CREATE INDEX IF NOT EXISTS students_class_name_trgm_idx ON students USING gin (class_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS students_email_trgm_idx ON students USING gin (email gin_trgm_ops);

-- Ordenação por nome com desempate por id (ORDER BY name, id): a paginação não repete nem pula linhas.
CREATE INDEX IF NOT EXISTS students_name_id_idx ON students (name, id);
