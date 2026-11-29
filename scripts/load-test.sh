#!/usr/bin/env bash
# Teste de carga do DistriSchool com o Apache JMeter (rodando em Docker, nada a instalar).
#
# Uso: ./scripts/load-test.sh [carga|estresse|rapido]
#   carga     (padrão) 50 usuários por 3 minutos, com pausas de 0,5 a 1,5 s entre as ações: uso normal em horário de pico.
#   estresse  200 usuários por 3 minutos, quase sem pausa: procura o limite do ambiente.
#   rapido    10 usuários por 30 segundos: confere se o plano funciona (usado no CI).
#
# Antes: ambiente no ar (docker compose up -d), dados de demonstração (node scripts/seed-demo.js) e o
# gateway com o limite geral aumentado, senão a carga leva 429 em segundos:
#   GENERAL_RATE_LIMIT=1000000 docker compose up -d api-gateway
#
# Variáveis: BASE_URL (padrão http://localhost:8080), ADMIN_EMAIL / ADMIN_PASSWORD, GRAFANA_URL e
# GRAFANA_ADMIN_USER / GRAFANA_ADMIN_PASSWORD ou GRAFANA_TOKEN (para marcar o início e o fim no dashboard; opcional).
# Resultado em loadtest/results/<data>-<perfil>/: report/index.html (relatório do JMeter) e results.jtl.
set -euo pipefail

PROFILE="${1:-carga}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
BASE_URL="${BASE_URL:-http://localhost:8080}"
GRAFANA_URL="${GRAFANA_URL:-http://localhost:3030}"
GRAFANA_AUTH="${GRAFANA_ADMIN_USER:-admin}:${GRAFANA_ADMIN_PASSWORD:-admin}"
IMAGE="distrischool/jmeter:5.6.3"

case "$PROFILE" in
    carga)    USERS=(10 15 15 10);  RAMP=30; DURATION=180; THINK_MIN=500; THINK_RANGE=1000 ;;
    estresse) USERS=(40 60 60 40);  RAMP=60; DURATION=180; THINK_MIN=0;   THINK_RANGE=200 ;;
    rapido)   USERS=(2 3 3 2);      RAMP=5;  DURATION=30;  THINK_MIN=200; THINK_RANGE=300 ;;
    *) echo "Perfil desconhecido: $PROFILE (use carga, estresse ou rapido)" >&2; exit 2 ;;
esac
TOTAL_USERS=$(( USERS[0] + USERS[1] + USERS[2] + USERS[3] ))

# O JMeter roda num container: localhost do host vira host.docker.internal.
proto="${BASE_URL%%://*}"
hostport="${BASE_URL#*://}"; hostport="${hostport%%/*}"
host="${hostport%%:*}"
port="${hostport##*:}"; [ "$port" = "$hostport" ] && port=$([ "$proto" = https ] && echo 443 || echo 80)
case "$host" in localhost|127.0.0.1) host=host.docker.internal ;; esac

curl -fsS "$BASE_URL/health" > /dev/null || { echo "Gateway não responde em $BASE_URL. Suba o ambiente antes." >&2; exit 1; }

if ! docker image inspect "$IMAGE" > /dev/null 2>&1; then
    echo "==> Construindo a imagem do JMeter (só na primeira vez)"
    docker build -q -t "$IMAGE" "$ROOT/loadtest" > /dev/null
fi

OUT_REL="loadtest/results/$(date +%Y%m%d-%H%M%S)-$PROFILE"
OUT="$ROOT/$OUT_REL"
mkdir -p "$OUT"

annotate() {
    local auth=(-u "$GRAFANA_AUTH")
    [ -n "${GRAFANA_TOKEN:-}" ] && auth=(-H "Authorization: Bearer $GRAFANA_TOKEN")
    curl -fsS -m 5 "${auth[@]}" -H 'Content-Type: application/json' "$GRAFANA_URL/api/annotations" \
        -d "{\"dashboardUID\":\"distrischool\",\"tags\":[\"teste-de-carga\"],\"text\":\"$1\"}" > /dev/null 2>&1 || true
}

echo "==> Teste de carga: perfil $PROFILE, $TOTAL_USERS usuários por ${DURATION}s, contra $BASE_URL"
echo "    secretaria ${USERS[0]}, professores ${USERS[1]}, responsáveis ${USERS[2]}, alunos ${USERS[3]}"
annotate "Início do teste de carga ($PROFILE, $TOTAL_USERS usuários)"

set +e
docker run --rm --user "$(id -u):$(id -g)" --add-host=host.docker.internal:host-gateway \
    -v "$ROOT/loadtest:/loadtest" "$IMAGE" -n \
    -t /loadtest/distrischool.jmx \
    -l "/$OUT_REL/results.jtl" -j "/$OUT_REL/jmeter.log" -e -o "/$OUT_REL/report" \
    -Jhost="$host" -Jport="$port" -Jprotocol="$proto" \
    -Jstaff_users="${USERS[0]}" -Jteacher_users="${USERS[1]}" -Jguardian_users="${USERS[2]}" -Jstudent_users="${USERS[3]}" \
    -Jramp="$RAMP" -Jduration="$DURATION" -Jthink_min="$THINK_MIN" -Jthink_range="$THINK_RANGE" \
    -Jadmin_email="${ADMIN_EMAIL:-admin@distrischool.com}" -Jadmin_password="${ADMIN_PASSWORD:-admin123}" \
    -Jjmeter.reportgenerator.sample_filter='^(Secretaria|Professor|Responsável|Aluno):.*' \
    -Jjmeter.reportgenerator.report_title="DistriSchool - teste de carga ($PROFILE, $TOTAL_USERS usuários)" \
    -Jsummariser.interval=30
status=$?
set -e
annotate "Fim do teste de carga ($PROFILE)"

STATS="$OUT/report/statistics.json"
if [ "$status" != 0 ] || [ ! -f "$STATS" ]; then
    echo "O JMeter terminou com erro (código $status). Veja $OUT_REL/jmeter.log." >&2
    exit 1
fi

# A preparação falhou? Então não houve carga (o JMeter para o teste e o relatório sai vazio).
if grep -q 'Preparação incompleta' "$OUT/jmeter.log" "$OUT/results.jtl" 2>/dev/null; then
    grep -ho 'Preparação incompleta[^,"]*[^"]*' "$OUT/results.jtl" | head -1 >&2
    exit 1
fi

echo
echo "==> Resultado"
jq -r '
  def ms: if . == null then "-" else (. | round | tostring) + " ms" end;
  def pct: (. * 100 | round / 100 | tostring) + "%";
  .Total as $t
  | "Requisições: \($t.sampleCount)   Vazão: \($t.throughput * 10 | round / 10) req/s   Erros: \($t.errorPct | pct)",
    "Tempo de resposta: média \($t.meanResTime | ms), p90 \($t.pct1ResTime | ms), p95 \($t.pct2ResTime | ms), p99 \($t.pct3ResTime | ms)",
    "",
    "Mais lentas (p95):",
    (to_entries | map(select(.key != "Total")) | sort_by(-.value.pct2ResTime) | .[:5][]
      | "  \(.value.pct2ResTime | ms | (" " * (8 - length)) + .)  \(.key)  (\(.value.sampleCount) req, \(.value.errorPct | pct) erros)")
' "$STATS"

limited="$(awk -F, 'NR > 1 && $4 == "429"' "$OUT/results.jtl" | wc -l)"
if [ "$limited" -gt 0 ]; then
    echo
    echo "Atenção: $limited respostas 429 (limite de requisições do gateway). Suba o gateway com GENERAL_RATE_LIMIT=1000000."
fi

echo
echo "Relatório: $OUT_REL/report/index.html"
