#!/usr/bin/env bash
# Confere o monitoramento com o ambiente do docker compose no ar (rode depois de gerar tráfego,
# por exemplo com o teste de ponta a ponta):
#   - todos os alvos do Prometheus respondendo (sete serviços, RabbitMQ, PostgreSQL);
#   - as regras de alerta carregadas e as métricas de cada painel existindo;
#   - o Grafana com a fonte de dados funcionando e o dashboard provisionado.
# Variáveis: PROMETHEUS_URL (padrão http://localhost:9090), GRAFANA_URL (http://localhost:3030),
#            GRAFANA_ADMIN_USER / GRAFANA_ADMIN_PASSWORD (padrão admin/admin),
#            SCRAPE_WAIT_SECONDS (padrão 60: quanto esperar as métricas aparecerem).
set -euo pipefail

PROMETHEUS_URL="${PROMETHEUS_URL:-http://localhost:9090}"
GRAFANA_URL="${GRAFANA_URL:-http://localhost:3030}"
GRAFANA_AUTH="${GRAFANA_ADMIN_USER:-admin}:${GRAFANA_ADMIN_PASSWORD:-admin}"
SCRAPE_WAIT_SECONDS="${SCRAPE_WAIT_SECONDS:-60}"

fail() { echo "FALHA: $1" >&2; exit 1; }
query() { curl -fsS "$PROMETHEUS_URL/api/v1/query" --data-urlencode "query=$1" | jq -r '.data.result | length' || echo 0; }

# O tráfego recém-gerado só chega ao Prometheus no scrape seguinte (a cada 15 s). Repete a consulta até
# o resultado ter ao menos <mínimo> séries (ou exatamente <exato>), dentro do prazo comum a todas.
wait_for_series() {
    local expr="$1" minimum="${2:-1}" exact="${3:-}" count
    while :; do
        count="$(query "$expr")"
        if [ -n "$exact" ]; then [ "$count" = "$exact" ] && return 0
        else [ "$count" -ge "$minimum" ] && return 0
        fi
        [ "$SECONDS" -ge "$metrics_deadline" ] && return 1
        sleep 5
    done
}

echo "==> Alvos do Prometheus"
for attempt in $(seq 1 30); do
    down="$(curl -fsS "$PROMETHEUS_URL/api/v1/targets" | jq '[.data.activeTargets[] | select(.health != "up")] | length' || echo erro)"
    total="$(curl -fsS "$PROMETHEUS_URL/api/v1/targets" | jq '.data.activeTargets | length' || echo 0)"
    [ "$down" = "0" ] && [ "$total" -ge 10 ] && break
    [ "$attempt" = 30 ] && {
        curl -fsS "$PROMETHEUS_URL/api/v1/targets" | jq -r '.data.activeTargets[] | "\(.labels.job) \(.scrapeUrl) \(.health) \(.lastError)"' >&2 || true
        fail "alvos fora do ar ou faltando ($total alvos, $down com problema)"
    }
    sleep 5
done
echo "OK: $total alvos respondendo"

echo "==> Regras de alerta"
rules="$(curl -fsS "$PROMETHEUS_URL/api/v1/rules" | jq '[.data.groups[].rules[] | select(.health == "ok")] | length')"
[ "$rules" -ge 8 ] || fail "esperava 8 regras de alerta saudáveis, há $rules"
echo "OK: $rules regras"

echo "==> Métricas usadas no dashboard (espera até ${SCRAPE_WAIT_SECONDS}s pelo scrape)"
metrics_deadline=$((SECONDS + SCRAPE_WAIT_SECONDS))
for expr in \
    'up{job="servicos"} == 1' \
    'http_request_duration_seconds_count{service="api-gateway",route="/api/students"}' \
    'http_request_duration_seconds_count{service="student-service",route="/students/:id"}' \
    'circuit_breaker_state{service="api-gateway"}' \
    'circuit_breaker_state{service="academic-service"}' \
    'outbox_pending_events' \
    'notification_events_processed_total{outcome="recorded"}' \
    'rabbitmq_queue_messages{queue="distrischool.dlq"}' \
    'pg_stat_database_numbackends{datname="students_db"}' \
    'nodejs_eventloop_lag_p99_seconds'; do
    wait_for_series "$expr" || fail "sem dados para: $expr (esperou ${SCRAPE_WAIT_SECONDS}s)"
done
wait_for_series 'up{job="servicos"} == 1' 1 7 || fail "esperava os sete serviços com up == 1"
# Rótulos de rota nunca levam ids: o número de séries não pode crescer com os dados.
if [ "$(query 'http_request_duration_seconds_count{route=~".*/[0-9]+(/.*)?"}')" != 0 ]; then
    fail "há rótulos de rota com id numérico"
fi
echo "OK: métricas presentes"

echo "==> Grafana"
for attempt in $(seq 1 20); do
    curl -fsS "$GRAFANA_URL/api/health" > /dev/null 2>&1 && break
    [ "$attempt" = 20 ] && fail "Grafana não respondeu"
    sleep 3
done
curl -fsS -u "$GRAFANA_AUTH" "$GRAFANA_URL/api/datasources/uid/prometheus/health" | jq -e '.status == "OK"' > /dev/null \
    || fail "fonte de dados Prometheus com problema no Grafana"
panels="$(curl -fsS -u "$GRAFANA_AUTH" "$GRAFANA_URL/api/dashboards/uid/distrischool" | jq '.dashboard.panels | length')"
[ "$panels" -gt 0 ] || fail "dashboard distrischool não foi provisionado"
echo "OK: Grafana com o dashboard ($panels painéis)"

echo "Monitoramento validado."
