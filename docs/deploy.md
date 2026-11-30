# Deploy em produção: Azure for Students + Vercel

O backend inteiro (gateway, seis serviços, PostgreSQL, RabbitMQ, Prometheus, Grafana e Mailpit) roda numa VM Linux no Azure com o mesmo Docker Compose do ambiente local, mais a sobreposição `docker-compose.prod.yml`. O frontend fica na Vercel.

```text
Navegador ── https://<app>.vercel.app ──> Vercel (frontend React)
    │
    └── https://<vm>.<região>.cloudapp.azure.com ──> VM no Azure (portas 80/443)
          Caddy (HTTPS automático)
           ├─ /             -> api-gateway (API REST e WebSocket /ws/notifications)
           ├─ /grafana/     -> Grafana (login próprio)
           ├─ /prometheus/  -> Prometheus (usuário e senha conferidos pelo Caddy)
           ├─ /rabbitmq/    -> painel do RabbitMQ (login próprio)
           └─ /mailpit/     -> Mailpit (caixa de e-mail de demonstração, com senha)
          Rede interna: 6 serviços, PostgreSQL, filas do RabbitMQ (AMQP), postgres-exporter, Flyway
```

> **Qual branch publicar:** sempre a `main`, que já reúne os testes de carga, a LGPD e estes arquivos de deploy. O `deploy.sh` faz `git pull` da branch em que a VM estiver.

## Por que uma VM com Compose

- **Custo previsível:** uma VM `Standard_B2s` (2 vCPU, 4 GB) cobra por hora ligada. Com o crédito do Azure for Students (US$ 100), dá alguns meses. Confira o preço da sua região na [calculadora do Azure](https://azure.microsoft.com/pricing/calculator/), porque Brazil South costuma ser mais cara que East US.
- **Mesmo ambiente do desenvolvimento:** nada de reescrever a infraestrutura. O Prometheus e o Grafana funcionam como estão, com os dashboards e os alertas já configurados.
- **Alternativas mais caras para o crédito:** no Azure Container Apps, nove containers sempre ligados (os consumidores do RabbitMQ não podem desligar) esgotam o crédito mais rápido, e o Prometheus precisaria de armazenamento à parte. No AKS, só os nós já custam mais que a VM.

## O que muda em relação ao ambiente local

| Item | Local | Produção |
|---|---|---|
| Portas publicadas | Todas (8080, 5432, 15672, 9090, 3030, 8025) | Só 80 e 443 (Caddy). O resto fica na rede interna |
| HTTPS | Não | Certificado do Let's Encrypt, emitido e renovado pelo Caddy |
| Frontend | Container nginx | Vercel (o container `frontend` não sobe na VM) |
| CORS | `http://localhost:3000` | URL da Vercel. `CORS_ORIGIN` aceita várias origens separadas por vírgula |
| Rate limit | IP direto | `TRUST_PROXY=1`: conta pelo IP real do cliente, e o Caddy descarta `X-Forwarded-For` forjado |
| Senhas | Valores de exemplo | Geradas aleatoriamente por `init-env.sh`. O `deploy.sh` recusa valores padrão |
| Reinício | Manual | `restart: unless-stopped`: tudo volta sozinho se a VM reiniciar |
| Logs | Sem limite | Rotação em 3 arquivos de 10 MB por container |

## Passo 1: criar a VM no Azure

Faça isso no **Azure Cloud Shell** (ícone `>_` no topo do [portal](https://portal.azure.com), modo Bash), que já tem o `az` logado na sua assinatura de estudante.

1. No **seu computador**, pegue duas informações:
   - seu IP público, em <https://ifconfig.me>. Só ele terá acesso SSH;
   - sua chave SSH pública: `cat ~/.ssh/id_ed25519.pub` (se não existir, crie com `ssh-keygen -t ed25519`).
2. No Cloud Shell:

```bash
git clone https://github.com/Joaogrlobo/Projeto_Gerenciamento_Escolar.git schoolflow && cd schoolflow
MY_IP=SEU.IP.AQUI SSH_PUBLIC_KEY="ssh-ed25519 AAAA...sua-chave" bash infra/azure/provision.sh
```

O script cria o grupo de recursos `schoolflow-prod` e a VM Ubuntu 24.04 com Docker instalado pelo `infra/azure/cloud-init.yaml`. Também cria o IP público com nome DNS e o firewall: SSH só do seu IP, HTTP e HTTPS abertos. No fim, ele mostra o **endereço público**, algo como `schoolflow-a1b2c3.brazilsouth.cloudapp.azure.com`. Anote, porque esse é o `PUBLIC_HOST`.

Erro `RequestDisallowedByAzure` ou "location not allowed": assinaturas de estudante só aceitam algumas regiões. Repita com outra, por exemplo `LOCATION=eastus2`. Para ver as permitidas, abra no portal **Policy > Assignments > Allowed locations**.

## Passo 2: publicar o frontend na Vercel

A Vercel precisa saber o endereço da API, e a API precisa saber o endereço da Vercel (CORS e links de e-mail). Por isso o frontend vem antes. No **seu computador**, com o repositório clonado:

```bash
cd services/frontend
vercel login
vercel link                     # cria o projeto (ex.: schoolflow) na sua conta
vercel env add VITE_API_URL production
#   valor: https://<PUBLIC_HOST do passo 1>   (sem barra no final)
vercel --prod
```

O `vercel.json` já configura o build do Vite, a regra que manda toda rota para o `index.html` (sem ela, o F5 em `/students/1` daria 404) e cabeçalhos de segurança. Anote a URL de produção que aparece, como `https://schoolflow-xxxx.vercel.app`.

- `VITE_API_URL` entra no build. Se mudar, rode `vercel --prod` de novo.
- Opcional: `vercel env add VITE_DPO_EMAIL production` mostra o e-mail do encarregado de dados na Política de Privacidade.
- **Deploy automático a cada push:** exige instalar o app da Vercel na conta dona do repositório (Joaogrlobo). Quem tem só permissão de escrita usa a CLI, como acima.
- **Previews da Vercel** têm URLs aleatórias e seriam bloqueados pelo CORS. Para liberar um, acrescente a URL em `CORS_ORIGIN`, separada por vírgula.

## Passo 3: subir o backend na VM

```bash
ssh azureuser@<PUBLIC_HOST>
git clone https://github.com/Joaogrlobo/Projeto_Gerenciamento_Escolar.git schoolflow && cd schoolflow
scripts/deploy/init-env.sh <PUBLIC_HOST> https://schoolflow-xxxx.vercel.app
nano .env.prod                  # revise ADMIN_EMAIL; SMTP e Google são opcionais (abaixo)
scripts/deploy/deploy.sh
```

- O `init-env.sh` cria o `.env.prod` com senhas aleatórias (permissão 600, fora do git). As senhas do admin do sistema, do Grafana e do Mailpit estão nesse arquivo.
- O `deploy.sh` valida o `.env.prod`, constrói as imagens, sobe tudo (o Flyway roda as migrations antes dos serviços) e espera o `https://<PUBLIC_HOST>/health/services` responder. O primeiro build leva alguns minutos.
- Se o `docker` reclamar de permissão no primeiro acesso, saia e entre de novo no SSH: o grupo `docker` só vale numa sessão nova.

Pronto: abra a URL da Vercel e entre com o `ADMIN_EMAIL` e o `ADMIN_PASSWORD` do `.env.prod`.

## Passo 4: e-mail e login com Google (opcionais)

**E-mail.** Por padrão, os e-mails (verificação de conta, recuperação de senha, avisos às famílias) vão para o Mailpit da VM e podem ser lidos em `https://<PUBLIC_HOST>/mailpit/`, com o usuário e a senha de `MAILPIT_UI_AUTH`. Isso basta para a demonstração. Para entregar de verdade, troque no `.env.prod` pelo SMTP de um provedor e rode `scripts/deploy/deploy.sh --no-pull`:

```ini
# Brevo (plano gratuito com limite diário) — chave SMTP no painel da Brevo
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=seu-login-brevo
SMTP_PASSWORD=sua-chave-smtp
MAIL_FROM="SchoolFlow <endereco-verificado@seudominio>"
```

A porta 587 usa STARTTLS automaticamente. O Gmail também funciona (`smtp.gmail.com`, 587), com uma senha de app.

**Login com Google.** No [Google Cloud Console](https://console.cloud.google.com/apis/credentials), crie um "ID do cliente OAuth" do tipo aplicativo da Web, com o URI de redirecionamento `https://<PUBLIC_HOST>/api/auth/oauth/google/callback`. Coloque `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` no `.env.prod` e rode `deploy.sh --no-pull`.

## Passo 5: deploy contínuo

Com o passo 3 feito, ligue a atualização automática **uma vez**, na VM:

```bash
cd ~/schoolflow
scripts/deploy/install-auto-deploy.sh
```

A partir daí, todo merge na `main` chega à produção sem ninguém entrar na VM:

```text
merge na main ──> GitHub Actions roda o CI ──> CI verde?
                                                 ├─ sim: em até 5 min a VM baixa o commit e roda o deploy.sh
                                                 └─ não: a VM não publica e registra o motivo no log
```

- **Como funciona:** um timer do systemd roda `scripts/deploy/auto-deploy.sh` a cada 5 minutos. O script faz `git fetch` e, se há commit novo, consulta na API pública do GitHub o resultado do workflow **CI** naquele commit. Com sucesso, atualiza o código e roda `deploy.sh --no-pull`, que reconstrói as imagens, aplica as migrations e confere o `/health/services` pelo HTTPS. Com o CI ainda rodando, espera a próxima rodada. Com falha, não publica.
- **Por que a VM busca, e não o GitHub empurra:** o GitHub não precisa de chave SSH nem de secrets do repositório, e o SSH da VM continua liberado só para o IP do administrador. Um runner do GitHub Actions nem conseguiria entrar.
- **Frontend:** a Vercel republica sozinha a cada push quando o app da Vercel está instalado na conta dona do repositório. Sem isso, preencha `VERCEL_TOKEN`, `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID` no `.env.prod` (instruções no `.env.prod.example`): quando um commit muda `services/frontend/`, a VM publica na Vercel depois do backend.
- **Se um deploy falhar** (por exemplo, o build quebrou na VM), o código fica atualizado mas o deploy não roda de novo sozinho. Veja o log, corrija e rode `scripts/deploy/deploy.sh --no-pull`.

| Tarefa | Comando (na VM) |
|---|---|
| Ver o que o deploy automático fez | `journalctl -u schoolflow-deploy -f` |
| Próxima verificação | `systemctl list-timers schoolflow-deploy.timer` |
| Verificar agora, sem esperar | `sudo systemctl start schoolflow-deploy` |
| Desligar | `scripts/deploy/install-auto-deploy.sh --remove` |

## Operação

| Tarefa | Comando (na VM, dentro de `~/schoolflow`) |
|---|---|
| Atualizar para o código mais novo da `main` | Automático com o passo 5. À mão: `scripts/deploy/deploy.sh` |
| Ver os logs | `docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod logs -f api-gateway` |
| Estado dos containers | `docker compose -f docker-compose.yml -f docker-compose.prod.yml --env-file .env.prod ps` |
| Backup dos bancos | `scripts/deploy/backup-db.sh`. Para agendar, veja o cabeçalho do script (cron diário, guarda 7 cópias) |
| Monitoramento | `https://<PUBLIC_HOST>/grafana/` (usuário `admin`, senha `GRAFANA_ADMIN_PASSWORD`) e `https://<PUBLIC_HOST>/prometheus/` (usuário `PROMETHEUS_USER`, senha `PROMETHEUS_PASSWORD`) |
| Filas e mensagens | `https://<PUBLIC_HOST>/rabbitmq/` (usuário `RABBITMQ_USER`, senha `RABBITMQ_PASSWORD`) |
| Trocar a senha do Prometheus | `scripts/deploy/prometheus-password.sh` e depois `scripts/deploy/deploy.sh --no-pull` |

**Prometheus.** Como ele não tem login próprio, o Caddy pede usuário e senha antes de deixar passar. A senha fica em `PROMETHEUS_PASSWORD` no `.env.prod`, e o Caddy confere o hash bcrypt de `PROMETHEUS_PASSWORD_HASH`; os dois são gerados por `scripts/deploy/prometheus-password.sh`, que o `init-env.sh` já chama. Por dentro, o Prometheus continua respondendo em `http://prometheus:9090`, e o Grafana lê dali sem mudança.

**RabbitMQ.** O painel de gerenciamento fica em `/rabbitmq/` e usa o login do próprio RabbitMQ (`RABBITMQ_USER` e `RABBITMQ_PASSWORD` do `.env.prod`). É o mesmo usuário que os serviços usam para publicar e consumir eventos, com permissão de administrador: com ele dá para apagar filas e mensagens, então não o repasse fora do grupo. Na produção, o prefixo vem de `infra/rabbitmq/production.conf` (`management.path_prefix`); localmente o painel continua em `http://localhost:15672`. A porta das filas (AMQP, 5672) não é exposta.


## Custos: como não estourar o crédito

- **Desligue a VM quando não estiver usando:** `az vm deallocate -g schoolflow-prod -n schoolflow-vm`. Para ligar de novo: `az vm start -g schoolflow-prod -n schoolflow-vm`. Desalocada, a VM não cobra processamento, só o disco e o IP (centavos por dia). O endereço DNS continua o mesmo.
- **Crie um alerta de orçamento:** no portal, em **Cost Management > Budgets**, por exemplo um aviso a cada US$ 20.
- **Para apagar tudo** depois da apresentação: `az group delete -n schoolflow-prod`. Isso remove a VM, o disco, o IP e o firewall de uma vez, e não tem volta.
- A VM `Standard_B1s` (1 GB), que às vezes aparece como gratuita no plano de estudante, não aguenta os 15 containers nem o build das imagens.

## Problemas comuns

| Sintoma | Causa provável |
|---|---|
| `deploy.sh` espera e não responde por HTTPS | Portas 80/443 bloqueadas ou `PUBLIC_HOST` errado: o Let's Encrypt precisa alcançar a VM pela porta 80. Veja `logs caddy` |
| Frontend mostra "Não foi possível conectar à API" | `VITE_API_URL` errado na Vercel, ou `CORS_ORIGIN` sem a URL exata da Vercel (com `https://`, sem barra no final) |
| F5 numa rota interna dá 404 na Vercel | O deploy não partiu de `services/frontend`, onde está o `vercel.json` |
| Família não consegue abrir o portal | O e-mail não foi confirmado: o link está no Mailpit ou no provedor SMTP configurado |
| Erro de permissão no `docker` | Saia e entre de novo no SSH (grupo `docker` recém-adicionado) |
