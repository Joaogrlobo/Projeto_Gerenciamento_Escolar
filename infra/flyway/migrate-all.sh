#!/bin/sh
# Executa o Flyway em cada banco do projeto. Roda uma vez (Compose) ou como Job (Kubernetes).
# Bancos que já existiam antes do Flyway são marcados como baseline 0; a V1 é idempotente.
set -eu

DB_HOST="${DB_HOST:-postgres}"
DB_PORT="${DB_PORT:-5432}"
DB_USER="${DB_USER:-postgres}"
DB_PASSWORD="${DB_PASSWORD:-postgres}"

# pasta_de_migrations:banco
for pair in users:users_db students:students_db staff:staff_db administrative:administrative_db academic:academic_db notification:notification_db; do
    dir="${pair%%:*}"
    db="${pair##*:}"
    echo "==> Flyway: ${db}"
    flyway \
        -url="jdbc:postgresql://${DB_HOST}:${DB_PORT}/${db}" \
        -user="${DB_USER}" \
        -password="${DB_PASSWORD}" \
        -locations="filesystem:/flyway/migrations/${dir}" \
        -baselineOnMigrate=true \
        -baselineVersion=0 \
        -connectRetries=30 \
        migrate
done
echo "==> Migrations concluídas."
