#!/usr/bin/env bash
# Deploy contínuo: roda na VM de produção a cada poucos minutos (timer do systemd, instalado por
# scripts/deploy/install-auto-deploy.sh). Quando a branch da VM tem commit novo no GitHub e o workflow
# CI passou nesse commit, atualiza o código e roda o deploy.sh. Se o CI falhou, não publica.
#
# É a VM que busca a atualização (pull): o GitHub não precisa de chave SSH nem de secrets, e o SSH da
# VM continua aberto só para o IP do administrador.
#
# Frontend (opcional): com VERCEL_TOKEN, VERCEL_ORG_ID e VERCEL_PROJECT_ID no .env.prod, também publica
# na Vercel quando o commit muda algo em services/frontend/.
#
# Variáveis: CI_WORKFLOW (padrão "CI"), GITHUB_REPO (padrão: tirado do remote origin).
# Logs: journalctl -u schoolflow-deploy
set -euo pipefail

# Tudo dentro de main(): o bash lê a função inteira antes de executar, então o script pode ser
# atualizado pelo próprio deploy sem quebrar no meio.
main() {
    cd "$(dirname "$0")/../.."
    local env_file=.env.prod
    local state_dir="${XDG_STATE_HOME:-$HOME/.local/state}/schoolflow"
    mkdir -p "$state_dir"

    exec 9> "$state_dir/auto-deploy.lock"
    flock -n 9 || { echo "Outro deploy em andamento; fica para a próxima rodada."; return 0; }

    local branch current target
    branch="$(git rev-parse --abbrev-ref HEAD)"
    git fetch -q origin "$branch"
    current="$(git rev-parse HEAD)"
    target="$(git rev-parse "origin/$branch")"
    [ "$current" = "$target" ] && return 0

    if ! git merge-base --is-ancestor "$current" "$target"; then
        echo "ERRO: a VM tem commits que não estão em origin/$branch; resolva à mão (git status)." >&2
        return 1
    fi

    local ci
    ci="$(ci_status "$target")"
    case "$ci" in
        success) ;;
        pending)
            echo "Commit ${target:0:7} ainda sem resultado do CI; aguardando."
            return 0 ;;
        *)
            # Avisa uma vez por commit, não a cada rodada.
            if [ "$(cat "$state_dir/skipped" 2>/dev/null)" != "$target" ]; then
                echo "Commit ${target:0:7} não publicado: o CI terminou com '$ci'."
                echo "$target" > "$state_dir/skipped"
            fi
            return 0 ;;
    esac

    local frontend_changed=no
    git diff --quiet "$current" "$target" -- services/frontend/ || frontend_changed=yes

    echo "==> Publicando ${current:0:7} -> ${target:0:7} (CI ok)"
    git log --oneline "$current..$target"
    git merge -q --ff-only "$target"

    if ! scripts/deploy/deploy.sh --no-pull; then
        echo "ERRO: o deploy de ${target:0:7} falhou. O código já está atualizado na VM;" \
            "corrija e rode scripts/deploy/deploy.sh --no-pull." >&2
        return 1
    fi

    if [ "$frontend_changed" = yes ]; then
        deploy_frontend "$env_file"
    fi
    echo "==> ${target:0:7} no ar."
}

# success, pending ou a conclusão do workflow (failure, cancelled...), pela API pública do GitHub.
ci_status() {
    local repo="${GITHUB_REPO:-}"
    if [ -z "$repo" ]; then
        repo="$(git remote get-url origin | sed -E 's#^(https://github\.com/|git@github\.com:)##; s#\.git$##')"
    fi
    curl -fsS --max-time 20 -H 'Accept: application/vnd.github+json' \
        "https://api.github.com/repos/$repo/actions/runs?head_sha=$1&event=push&per_page=50" \
    | CI_WORKFLOW="${CI_WORKFLOW:-CI}" python3 -c '
import json, os, sys
runs = [r for r in json.load(sys.stdin)["workflow_runs"] if r["name"] == os.environ["CI_WORKFLOW"]]
if not runs:
    print("pending")
else:
    run = max(runs, key=lambda r: r["run_number"])
    print("pending" if run["status"] != "completed" else run["conclusion"])
'
}

deploy_frontend() {
    local env_file="$1" token org project
    token="$(env_value "$env_file" VERCEL_TOKEN)"
    org="$(env_value "$env_file" VERCEL_ORG_ID)"
    project="$(env_value "$env_file" VERCEL_PROJECT_ID)"
    if [ -z "$token" ] || [ -z "$org" ] || [ -z "$project" ]; then
        echo "O frontend mudou, mas não há VERCEL_TOKEN/VERCEL_ORG_ID/VERCEL_PROJECT_ID no $env_file:" \
            "publique pela CLI da Vercel (docs/deploy.md, passo 2)."
        return 0
    fi
    echo "==> Publicando o frontend na Vercel"
    # O build acontece na Vercel, com o VITE_API_URL configurado no projeto; aqui só envia o código.
    docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
        -e VERCEL_ORG_ID="$org" -e VERCEL_PROJECT_ID="$project" -e VERCEL_TOKEN="$token" \
        -v "$PWD/services/frontend:/app" -w /app node:20-alpine \
        sh -c 'npx --yes vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN"' \
        || echo "ERRO: a publicação do frontend na Vercel falhou; rode 'vercel --prod' em services/frontend." >&2
}

# Lê uma variável do .env.prod sem executar o arquivo (aspas são removidas).
env_value() { grep -E "^$2=" "$1" | tail -n 1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }

main "$@"
exit
