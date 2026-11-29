#!/usr/bin/env bash
# Cria a infraestrutura de produção no Azure: grupo de recursos, VM Ubuntu com Docker (cloud-init),
# IP público com nome DNS e regras de firewall (SSH só do seu IP; HTTP e HTTPS abertos).
# Rode no Azure Cloud Shell (Bash), que já tem o az logado, a partir da raiz do repositório:
#   MY_IP=203.0.113.10 SSH_PUBLIC_KEY="$(cat id_ed25519.pub)" bash infra/azure/provision.sh
# SSH_PUBLIC_KEY é a chave pública do SEU computador (cat ~/.ssh/id_ed25519.pub); sem ela, a chave é gerada
# no Cloud Shell e o SSH só funciona a partir dele. Variáveis opcionais: LOCATION, RG, VM, SIZE, DNS_LABEL.
set -euo pipefail
cd "$(dirname "$0")/../.."

: "${MY_IP:?informe seu IP público para liberar o SSH (veja em https://ifconfig.me), ex.: MY_IP=203.0.113.10}"
LOCATION="${LOCATION:-brazilsouth}"
RG="${RG:-schoolflow-prod}"
VM="${VM:-schoolflow-vm}"
SIZE="${SIZE:-Standard_B2s}"
DNS_LABEL="${DNS_LABEL:-schoolflow-$(openssl rand -hex 3)}"
ssh_source="$MY_IP"
[ "$MY_IP" = "*" ] || ssh_source="${MY_IP%/32}/32"
if [ -n "${SSH_PUBLIC_KEY:-}" ]; then
    ssh_args=(--ssh-key-values "$SSH_PUBLIC_KEY")
else
    ssh_args=(--generate-ssh-keys)
fi

echo "Assinatura: $(az account show --query name -o tsv)"
echo "Criando $VM ($SIZE) em $LOCATION, grupo $RG, DNS $DNS_LABEL..."

az group create --name "$RG" --location "$LOCATION" --tags projeto=schoolflow ambiente=producao -o none

az vm create \
    --resource-group "$RG" \
    --name "$VM" \
    --image Canonical:ubuntu-24_04-lts:server:latest \
    --size "$SIZE" \
    --admin-username azureuser \
    "${ssh_args[@]}" \
    --authentication-type ssh \
    --public-ip-sku Standard \
    --public-ip-address-dns-name "$DNS_LABEL" \
    --storage-sku StandardSSD_LRS \
    --os-disk-size-gb 32 \
    --nsg-rule NONE \
    --custom-data infra/azure/cloud-init.yaml \
    --tags projeto=schoolflow \
    -o none

nsg="${VM}NSG"
az network nsg rule create -g "$RG" --nsg-name "$nsg" -n allow-ssh-admin --priority 1000 \
    --protocol Tcp --destination-port-ranges 22 --source-address-prefixes "$ssh_source" --access Allow -o none
az network nsg rule create -g "$RG" --nsg-name "$nsg" -n allow-http --priority 1010 \
    --protocol Tcp --destination-port-ranges 80 --source-address-prefixes Internet --access Allow -o none
az network nsg rule create -g "$RG" --nsg-name "$nsg" -n allow-https --priority 1020 \
    --protocol Tcp --destination-port-ranges 443 --source-address-prefixes Internet --access Allow -o none

fqdn="$(az network public-ip show -g "$RG" -n "${VM}PublicIP" --query dnsSettings.fqdn -o tsv)"
echo
echo "Pronto. Endereço público: $fqdn"
echo "Aguarde uns 3 minutos (cloud-init instala o Docker) e entre: ssh azureuser@$fqdn"
echo "Próximos passos em docs/deploy.md (passo 2)."
