#!/usr/bin/env bash
# Valida as migrations do Flyway contra um PostgreSQL já em execução (GitHub Actions ou máquina local).
#   Cenário A: bancos novos.
#   Cenário B: bancos criados pela versão sem Flyway da main (47cb2dd), com dados, que precisam migrar sem perder nada.
#   Cenário C: bancos criados pelos schema.js da última versão sem Flyway (o mesmo SQL da V1), sem histórico do Flyway.
# Em todos, uma segunda execução não pode aplicar nada de novo (idempotência).
#
# ATENÇÃO: o script APAGA e recria os seis bancos do projeto no Postgres indicado.
# Fora do CI, rode só contra um Postgres descartável e confirme com ALLOW_DROP_DATABASES=1. Exemplo:
#   docker run -d --rm --name pg-check -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16-alpine
#   ALLOW_DROP_DATABASES=1 PGPORT=55432 FLYWAY_NETWORK=host ./scripts/ci/check-migrations.sh
#
# Variáveis: PGHOST, PGPORT, PGUSER, PGPASSWORD (padrão localhost/5432/postgres/postgres).
#   FLYWAY_NETWORK    rede do container do Flyway (no CI e no Linux: host).
#   FLYWAY_DB_HOST    host do Postgres visto de dentro do container (ex.: host.docker.internal no Docker Desktop).
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ "${CI:-}" != "true" ] && [ "${ALLOW_DROP_DATABASES:-}" != "1" ]; then
    echo "Este script apaga os bancos do projeto. Fora do CI, use um Postgres descartável e ALLOW_DROP_DATABASES=1." >&2
    exit 2
fi

export PGHOST="${PGHOST:-localhost}" PGPORT="${PGPORT:-5432}" PGUSER="${PGUSER:-postgres}" PGPASSWORD="${PGPASSWORD:-postgres}"
IMAGE="db-migrate:check"
# pasta de migrations:banco
PAIRS="users:users_db students:students_db staff:staff_db administrative:administrative_db academic:academic_db notification:notification_db"

fail() { echo "FALHA: $1" >&2; exit 1; }
q() { psql -d "$1" -v ON_ERROR_STOP=1 -Atqc "$2"; }

recreate_databases() {
    for pair in $PAIRS; do
        q postgres "DROP DATABASE IF EXISTS ${pair##*:} WITH (FORCE)"
    done
    psql -d postgres -v ON_ERROR_STOP=1 -q -f infra/postgres/init.sql
}

run_flyway() {
    docker run --rm ${FLYWAY_NETWORK:+--network "$FLYWAY_NETWORK"} \
        -e DB_HOST="${FLYWAY_DB_HOST:-$PGHOST}" -e DB_PORT="$PGPORT" \
        -e DB_USER="$PGUSER" -e DB_PASSWORD="$PGPASSWORD" "$IMAGE"
}

applied() { q "$1" "SELECT count(*) FROM flyway_schema_history WHERE success AND version <> '0'"; }

# Toda tabela e todo índice criados por uma migration precisam existir depois do Flyway.
assert_schema() {
    for pair in $PAIRS; do
        dir="${pair%%:*}"; db="${pair##*:}"
        for table in $(grep -ohiE 'CREATE TABLE IF NOT EXISTS +[a-z_]+' infra/flyway/sql/"$dir"/V*.sql | awk '{print $NF}'); do
            [ "$(q "$db" "SELECT to_regclass('public.$table') IS NOT NULL")" = "t" ] || fail "tabela $table não existe em $db"
        done
        for index in $(grep -ohiE 'CREATE (UNIQUE )?INDEX IF NOT EXISTS +[a-z_]+' infra/flyway/sql/"$dir"/V*.sql | awk '{print $NF}'); do
            [ "$(q "$db" "SELECT count(*) FROM pg_indexes WHERE indexname = '$index'")" = "1" ] || fail "índice $index não existe em $db"
        done
        total="$(ls infra/flyway/sql/"$dir"/V*.sql | wc -l)"
        [ "$(applied "$db")" -eq "$total" ] || fail "$db: $(applied "$db") migrations aplicadas para $total arquivos V*.sql"
    done
    for column in email_verified oauth_provider oauth_subject; do
        [ "$(q users_db "SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' AND column_name = '$column'")" = "1" ] \
            || fail "users.$column não existe"
    done
}

assert_idempotent() {
    before=""
    for pair in $PAIRS; do before="$before $(applied "${pair##*:}")"; done
    run_flyway > /dev/null
    after=""
    for pair in $PAIRS; do after="$after $(applied "${pair##*:}")"; done
    [ "$before" = "$after" ] || fail "a segunda execução aplicou migrations novas ($before -> $after)"
}

echo "==> Construindo a imagem do Flyway"
docker build -q -t "$IMAGE" infra/flyway > /dev/null

echo "==> Cenário A: bancos novos"
recreate_databases
run_flyway
assert_schema
[ "$(q users_db "SELECT column_default FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'email_verified'")" = "false" ] \
    || fail "contas novas deveriam nascer com email_verified = false"
assert_idempotent
echo "OK: cenário A"

echo "==> Cenário B: bancos da versão sem Flyway (main 47cb2dd), com dados"
recreate_databases
for pair in $PAIRS; do
    psql -d "${pair##*:}" -v ON_ERROR_STOP=1 -q -f scripts/ci/legacy-schema/"${pair%%:*}".sql
done
q users_db "INSERT INTO users (name, email, password_hash, role) VALUES ('Legado', 'legado@escola.test', 'x', 'admin')"
q students_db "INSERT INTO students (registration, name) VALUES ('LEG-1', 'Aluno Legado')"
run_flyway
assert_schema
[ "$(q users_db "SELECT email_verified FROM users WHERE email = 'legado@escola.test'")" = "t" ] \
    || fail "usuário que já existia deveria continuar verificado"
[ "$(q students_db "SELECT count(*) FROM students WHERE registration = 'LEG-1'")" = "1" ] \
    || fail "aluno que já existia foi perdido"
assert_idempotent
echo "OK: cenário B"

echo "==> Cenário C: bancos criados pelos schema.js atuais, sem histórico do Flyway"
recreate_databases
for pair in $PAIRS; do
    psql -d "${pair##*:}" -v ON_ERROR_STOP=1 -q -f infra/flyway/sql/"${pair%%:*}"/V1__baseline.sql
done
q students_db "INSERT INTO students (registration, name, email) VALUES ('ATU-1', 'Aluno Atual', 'atual@escola.test')"
run_flyway
assert_schema
[ "$(q students_db "SELECT count(*) FROM students WHERE registration = 'ATU-1'")" = "1" ] \
    || fail "aluno que já existia foi perdido"
assert_idempotent
echo "OK: cenário C"

echo "Migrations validadas."
