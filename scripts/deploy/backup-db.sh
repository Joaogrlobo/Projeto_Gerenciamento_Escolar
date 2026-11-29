#!/usr/bin/env bash
# Backup dos seis bancos (pg_dumpall comprimido) em backups/, guardando os 7 mais recentes.
# Agende no cron da VM (crontab -e), por exemplo todo dia às 3h:
#   0 3 * * * /home/azureuser/schoolflow/scripts/deploy/backup-db.sh >> /home/azureuser/backup.log 2>&1
# Restaurar: gunzip -c backups/<arquivo>.sql.gz | docker compose ... exec -T postgres psql -U postgres
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE=.env.prod
KEEP=7
user="$(grep -E '^POSTGRES_USER=' "$ENV_FILE" | tail -n 1 | cut -d= -f2-)"
user="${user:-postgres}"

umask 077
mkdir -p backups
file="backups/schoolflow-$(date +%Y%m%d-%H%M%S).sql.gz"
docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file "$ENV_FILE" \
    exec -T postgres pg_dumpall -U "$user" | gzip > "$file"
echo "Backup criado: $file ($(du -h "$file" | cut -f1))"

ls -1t backups/schoolflow-*.sql.gz | tail -n +$((KEEP + 1)) | xargs -r rm --
