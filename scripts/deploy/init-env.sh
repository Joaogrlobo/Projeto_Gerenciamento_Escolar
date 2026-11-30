#!/usr/bin/env bash
# Cria o .env.prod a partir do .env.prod.example, com senhas aleatórias. Não mostra os segredos na tela.
#   scripts/deploy/init-env.sh schoolflow-xyz.brazilsouth.cloudapp.azure.com https://schoolflow.vercel.app
set -euo pipefail
cd "$(dirname "$0")/../.."

if [ $# -ne 2 ]; then
    echo "Uso: $0 <PUBLIC_HOST> <URL_DO_FRONTEND>" >&2
    exit 2
fi
public_host="${1#https://}"
public_host="${public_host%/}"
app_url="${2%/}"
env_file=.env.prod

if [ -e "$env_file" ]; then
    echo "$env_file já existe; edite-o ou apague antes de gerar outro." >&2
    exit 1
fi

secret() { openssl rand -base64 96 | tr -dc 'A-Za-z0-9' | head -c "${1:-32}"; }

umask 077
sed \
    -e "s|^PUBLIC_HOST=.*|PUBLIC_HOST=${public_host}|" \
    -e "s|^PUBLIC_API_URL=.*|PUBLIC_API_URL=https://${public_host}|" \
    -e "s|^APP_URL=.*|APP_URL=${app_url}|" \
    -e "s|^CORS_ORIGIN=.*|CORS_ORIGIN=${app_url}|" \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(secret)|" \
    -e "s|^JWT_SECRET=.*|JWT_SECRET=$(secret 64)|" \
    -e "s|^RABBITMQ_PASSWORD=.*|RABBITMQ_PASSWORD=$(secret)|" \
    -e "s|^ADMIN_PASSWORD=.*|ADMIN_PASSWORD=$(secret 16)|" \
    -e "s|^GRAFANA_ADMIN_PASSWORD=.*|GRAFANA_ADMIN_PASSWORD=$(secret 16)|" \
    -e "s|^MAILPIT_UI_AUTH=.*|MAILPIT_UI_AUTH=demo:$(secret 16)|" \
    .env.prod.example > "$env_file"

scripts/deploy/prometheus-password.sh > /dev/null
echo "Criado $env_file (permissão 600). As senhas geradas (admin, Grafana, Mailpit, Prometheus) estão nele."
echo "Revise ADMIN_EMAIL e o SMTP antes de rodar scripts/deploy/deploy.sh."
