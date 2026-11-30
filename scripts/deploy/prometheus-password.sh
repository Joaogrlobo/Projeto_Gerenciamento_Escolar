#!/usr/bin/env bash
# Gera (ou troca) a senha da interface do Prometheus em https://PUBLIC_HOST/prometheus/.
# Grava no .env.prod o usuário, a senha (para quem precisa entrar) e o hash bcrypt que o Caddy confere.
# Não mostra a senha na tela. Para aplicar numa VM já no ar: scripts/deploy/deploy.sh --no-pull
#   scripts/deploy/prometheus-password.sh [usuario]   (padrão: admin)
set -euo pipefail
cd "$(dirname "$0")/../.."

ENV_FILE=.env.prod
[ -f "$ENV_FILE" ] || { echo "Crie o $ENV_FILE antes, com scripts/deploy/init-env.sh." >&2; exit 1; }

user="${1:-admin}"
password="$(openssl rand -hex 12)"
# O hash sai do próprio Caddy, a mesma imagem usada na produção.
hash="$(docker run --rm caddy:2.10-alpine caddy hash-password --plaintext "$password")"
[[ "$hash" == \$2* ]] || { echo "Não consegui gerar o hash bcrypt com o Caddy." >&2; exit 1; }

umask 077
tmp="$(mktemp)"
grep -vE '^PROMETHEUS_(USER|PASSWORD|PASSWORD_HASH)=' "$ENV_FILE" > "$tmp" || true
{
    echo "PROMETHEUS_USER=$user"
    echo "PROMETHEUS_PASSWORD=$password"
    # Aspas simples: o hash tem "$" e o Compose não pode interpretá-lo como variável.
    echo "PROMETHEUS_PASSWORD_HASH='$hash'"
} >> "$tmp"
mv "$tmp" "$ENV_FILE"
chmod 600 "$ENV_FILE"
echo "Senha do Prometheus gravada no $ENV_FILE (PROMETHEUS_USER e PROMETHEUS_PASSWORD)."
