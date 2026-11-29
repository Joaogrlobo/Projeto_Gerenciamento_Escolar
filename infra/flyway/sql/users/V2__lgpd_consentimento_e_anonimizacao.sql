-- LGPD: consentimento com a política de privacidade (art. 8º) e anonimização da conta a pedido do titular (art. 18, VI).
-- Contas criadas pela escola ficam sem consentimento registrado: a base legal delas é a execução do contrato educacional.

ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_policy_version VARCHAR(20);
ALTER TABLE users ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS anonymized_at TIMESTAMPTZ;
