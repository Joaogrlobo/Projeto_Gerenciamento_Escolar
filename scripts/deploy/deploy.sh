#!/usr/bin/env bash
# Sobe ou atualiza o SchoolFlow na VM de produção: valida o .env.prod, atualiza o código, reconstrói as
# imagens e confere o /health pelo HTTPS público.
#   scripts/deploy/deploy.sh            # git pull + build + up
#   scripts/deploy/deploy.sh --no-pull  # usa o código que já está na VM
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE=.env.prod
COMPOSE=(docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file "$ENV_FILE")

fail() { echo "ERRO: $*" >&2; exit 1; }

[ -f "$ENV_FILE" ] || fail "crie o $ENV_FILE com scripts/deploy/init-env.sh <PUBLIC_HOST> <URL_DO_FRONTEND>"

# Lê uma variável do .env.prod sem executar o arquivo (aspas são removidas).
env_value() { grep -E "^$1=" "$ENV_FILE" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//'; }

# Nada de subir produção com as senhas de exemplo do ambiente local.
weak='^(postgres|admin|admin123|troque-este-segredo|troque-esta-senha)$'
for name in PUBLIC_HOST PUBLIC_API_URL APP_URL CORS_ORIGIN POSTGRES_PASSWORD JWT_SECRET RABBITMQ_PASSWORD \
    ADMIN_EMAIL ADMIN_PASSWORD GRAFANA_ADMIN_PASSWORD MAILPIT_UI_AUTH PROMETHEUS_PASSWORD_HASH; do
    value="$(env_value "$name")"
    [ -n "$value" ] || fail "$name está vazio no $ENV_FILE (o PROMETHEUS_PASSWORD_HASH sai de scripts/deploy/prometheus-password.sh)"
    if [[ "$value" =~ $weak ]]; then fail "$name usa um valor padrão inseguro"; fi
done
jwt_secret="$(env_value JWT_SECRET)"
[ "${#jwt_secret}" -ge 32 ] || fail "JWT_SECRET precisa ter ao menos 32 caracteres"
[[ "$(env_value APP_URL)" == https://* ]] || fail "APP_URL precisa ser https:// (URL da Vercel)"

if [ "${1:-}" != "--no-pull" ]; then
    git pull --ff-only
fi

"${COMPOSE[@]}" up -d --build --remove-orphans
docker image prune -f > /dev/null

host="$(env_value PUBLIC_HOST)"
echo "Aguardando https://${host}/health (no primeiro deploy o certificado leva até 1 minuto)..."
for _ in $(seq 1 30); do
    if curl -fsS --max-time 5 "https://${host}/health/services" > /dev/null 2>&1; then
        "${COMPOSE[@]}" ps --format 'table {{.Service}}\t{{.Status}}'
        echo "OK: https://${host}/health/services respondeu."
        exit 0
    fi
    sleep 5
done
"${COMPOSE[@]}" ps
fail "o gateway não respondeu por HTTPS. Veja: ${COMPOSE[*]} logs caddy api-gateway"
