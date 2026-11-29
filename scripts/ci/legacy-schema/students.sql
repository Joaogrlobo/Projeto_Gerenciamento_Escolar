-- Esquema que o student-service criava no boot na versão 47cb2dd (antes do Flyway). Usado só para testar a migração de bancos antigos.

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

CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  event_id UUID UNIQUE NOT NULL,
  type TEXT NOT NULL,
  envelope JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
