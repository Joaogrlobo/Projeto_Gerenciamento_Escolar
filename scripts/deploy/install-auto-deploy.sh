#!/usr/bin/env bash
# Liga o deploy contínuo na VM: um timer do systemd roda scripts/deploy/auto-deploy.sh a cada 5 minutos.
#   scripts/deploy/install-auto-deploy.sh            # instala (ou atualiza) e liga
#   scripts/deploy/install-auto-deploy.sh --remove   # desliga e remove
# Rode na VM, dentro do repositório, com o usuário que faz o deploy (azureuser). Usa sudo.
set -euo pipefail
cd "$(dirname "$0")/../.."
repo="$(pwd)"
unit=schoolflow-deploy

if [ "${1:-}" = "--remove" ]; then
    sudo systemctl disable --now "$unit.timer" 2>/dev/null || true
    sudo rm -f "/etc/systemd/system/$unit.service" "/etc/systemd/system/$unit.timer"
    sudo systemctl daemon-reload
    echo "Deploy contínuo desligado. Para atualizar, use scripts/deploy/deploy.sh."
    exit 0
fi

[ -f .env.prod ] || { echo "Faça o primeiro deploy (docs/deploy.md, passo 3) antes de ligar o automático." >&2; exit 1; }

sudo tee "/etc/systemd/system/$unit.service" > /dev/null <<EOF
[Unit]
Description=SchoolFlow: publica commits novos da main com o CI verde
Wants=network-online.target docker.service
After=network-online.target docker.service

[Service]
Type=oneshot
User=$(id -un)
WorkingDirectory=$repo
ExecStart=$repo/scripts/deploy/auto-deploy.sh
TimeoutStartSec=30min
EOF

sudo tee "/etc/systemd/system/$unit.timer" > /dev/null <<EOF
[Unit]
Description=SchoolFlow: confere a main a cada 5 minutos

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min

[Install]
WantedBy=timers.target
EOF

sudo systemctl daemon-reload
sudo systemctl enable --now "$unit.timer"
echo "Deploy contínuo ligado: a VM confere a main a cada 5 minutos."
echo "  Próxima verificação: systemctl list-timers $unit.timer"
echo "  Logs:                journalctl -u $unit -f"
echo "  Rodar agora:         sudo systemctl start $unit"
