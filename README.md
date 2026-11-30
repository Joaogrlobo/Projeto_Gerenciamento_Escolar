# SchoolFlow

Sistema distribuído para gestão escolar com API Gateway, serviços administrativos e acadêmicos, notificações assíncronas por RabbitMQ e interface web. Consulte [Requisitos](docs/requisitos.md), [API](docs/api.md) e [Mensageria](docs/mensageria.md) para os contratos e fluxos.

## Componentes e portas

| Componente | Porta publicada | Responsabilidade |
|---|---:|---|
| API Gateway | 8080 | Entrada HTTP para os clientes; encaminhamento e políticas transversais |
| `user-service` | 3001 (interna) | Cadastro, login, JWT, verificação de e-mail, recuperação de senha e login com Google |
| `student-service` | 3002 (interna) | Alunos, responsáveis, documentos e exportação CSV/PDF |
| `staff-service` | 3003 (interna) | Cadastro e consulta de funcionários |
| `academic-service` | 3004 (interna) | Notas, médias, frequência, chamada por QR code, histórico, relatórios e portal da família |
| `administrative-service` | 3005 (interna) | Turmas, disciplinas, horários, calendário escolar e importação por Excel |
| `notification-service` | 3006 (interna) | Consumo de eventos, notificações da equipe e notificações por e-mail para pais e alunos |
| RabbitMQ Management | 15672 | Administração e inspeção das filas |
| Mailpit | 8025 | Caixa de entrada de testes com os e-mails enviados pelo sistema |
| PostgreSQL | 5432 | Persistência em bancos separados por serviço |
| `db-migrate` | — | Flyway: aplica as migrations nos seis bancos e termina antes dos serviços subirem |
| Frontend | 3000 | Interface web |
| Prometheus | 9090 | Coleta as métricas dos serviços, do RabbitMQ e do PostgreSQL; avalia os alertas |
| Grafana | 3030 | Dashboard "DistriSchool - visão geral" (login `admin`/`admin` por padrão, em `.env`) |
| `postgres-exporter` | — | Estatísticas do PostgreSQL para o Prometheus |

As portas internas dos serviços não são publicadas pelo Compose; o acesso de cliente deve ocorrer pelo gateway. Cada serviço também serve `/metrics` na porta 9464, só na rede interna.

## Pré-requisitos

- Docker Desktop com Docker Compose v2.
- PowerShell 5.1 ou posterior.
- `.env` local preenchido com as variáveis de `.env.example`. Troque as credenciais de exemplo antes de usar em qualquer ambiente compartilhado. Não versione nem compartilhe `.env`.

## Executar

Na raiz do projeto:

```powershell
Copy-Item .env.example .env
# Edite .env localmente para definir credenciais próprias.
docker compose up -d --build
docker compose ps
```

O PostgreSQL e o RabbitMQ possuem verificações de saúde. O `db-migrate` aplica as migrations do Flyway e os serviços com banco só iniciam depois que ele termina com sucesso. Os demais aguardam as condições declaradas no Compose. Para encerrar o ambiente:

```powershell
docker compose down
```

O comando acima preserva o volume de dados. Remova volumes somente quando tiver certeza de que deseja apagar dados locais.

## E-mail, login com Google e dados de demonstração

Os e-mails de confirmação de cadastro, redefinição de senha e avisos aos responsáveis vão para o Mailpit, que o Compose sobe junto. Para ver as mensagens, abra http://localhost:8025. Para usar um servidor SMTP real, preencha `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` e `MAIL_FROM` no `.env`.

O botão **Entrar com Google** só aparece quando `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` estão no `.env`. Crie um cliente OAuth do tipo "Aplicativo da Web" no Google Cloud Console e autorize a URI de redirecionamento `http://localhost:8080/api/auth/oauth/google/callback` (ou `${PUBLIC_API_URL}/api/auth/oauth/google/callback`). Contas novas criadas pelo Google entram com o perfil `student`.

Para popular o ambiente com turmas, alunos, notas, frequência, calendário e vínculos do portal:

```bash
node scripts/seed-demo.js
```

Logins de demonstração (senha `Demo@123`): `prof.ana@distrischool.com` (professora), `secretaria@distrischool.com` (secretaria), `aluno.lucas@distrischool.com` (aluno) e `responsavel.paula@distrischool.com` (responsável por Lucas e Sofia). Em um banco que já tem os dados de demonstração, o script só acrescenta os vínculos do portal e o calendário.

## Produção (Azure for Students + Vercel)

O backend roda numa VM do Azure com este mesmo Compose, mais `docker-compose.prod.yml`: só o Caddy fica exposto, com HTTPS automático, Grafana em `/grafana/`, Prometheus em `/prometheus/` (com senha), painel do RabbitMQ em `/rabbitmq/` e Mailpit em `/mailpit/`. O frontend fica na Vercel. O passo a passo completo, com criação da VM, variáveis, operação e custos, está em [docs/deploy.md](docs/deploy.md).

**Deploy contínuo:** depois de ligado (`scripts/deploy/install-auto-deploy.sh`, uma vez na VM), cada merge na `main` com o CI verde entra no ar sozinho em até 5 minutos. A VM confere a `main` a cada 5 minutos, vê na API do GitHub se o workflow CI passou naquele commit e roda o `deploy.sh`. Se o CI falhou, nada é publicado. O frontend também é republicado na Vercel quando muda, se o token da Vercel estiver no `.env.prod`. Detalhes no [passo 5 do docs/deploy.md](docs/deploy.md#passo-5-deploy-contínuo).

## Kubernetes (Minikube)

Os manifests em `k8s/` cobrem PostgreSQL, RabbitMQ, o Job de migrations, os oito serviços de aplicação, o Prometheus, o Grafana e o `postgres-exporter`. Antes de aplicar, crie no namespace `distrischool` o Secret `distrischool-secrets` com as chaves referenciadas pelos manifests, usando os valores locais de `.env` sem versioná-los. Construa as imagens e aplique os recursos nesta ordem. O Job `db-migrate` (Flyway) precisa terminar **antes** dos serviços, porque eles não criam mais tabelas ao iniciar:

```powershell
$services = @('user-service', 'student-service', 'staff-service', 'academic-service', 'administrative-service', 'notification-service', 'api-gateway', 'frontend')
foreach ($service in $services) {
    minikube image build -t "distrischool/$service`:0.4" "services\$service"
}
minikube image build -t "distrischool/db-migrate:0.4" infra\flyway

kubectl apply -f k8s/00-namespace.yaml
# Crie aqui o Secret distrischool-secrets (veja acima).
kubectl apply -f k8s/postgres-init.yaml -f k8s/10-postgres.yaml
kubectl -n distrischool rollout status deployment/postgres --timeout=180s
kubectl -n distrischool delete job db-migrate --ignore-not-found
kubectl apply -f k8s/20-db-migrate-job.yaml
kubectl -n distrischool wait --for=condition=complete job/db-migrate --timeout=300s
# Configuração do Prometheus e do Grafana, a partir dos mesmos arquivos do Compose.
kubectl -n distrischool create configmap prometheus-config --from-file=infra/prometheus/prometheus-k8s.yml --from-file=infra/prometheus/alerts.yml --dry-run=client -o yaml | kubectl apply -f -
kubectl -n distrischool create configmap grafana-provisioning --from-file=infra/grafana/provisioning/datasources/prometheus.yml --from-file=infra/grafana/provisioning/dashboards/distrischool.yml --dry-run=client -o yaml | kubectl apply -f -
kubectl -n distrischool create configmap grafana-dashboards --from-file=infra/grafana/dashboards/ --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -f k8s/
```

No Kubernetes, o Prometheus descobre sozinho os pods com a anotação `prometheus.io/scrape: "true"` e coleta a porta chamada `metrics`. Cada réplica vira um alvo. Para isso ele tem uma ServiceAccount que só lista pods do namespace `distrischool`. O Secret precisa da chave `grafana-admin-password`. Para abrir as telas:

```powershell
kubectl -n distrischool port-forward service/grafana 3030:3000
kubectl -n distrischool port-forward service/prometheus 9090:9090
```

Depois de mudar um arquivo de `infra/prometheus` ou `infra/grafana`, rode de novo o `create configmap` correspondente e reinicie o pod (`kubectl -n distrischool rollout restart deployment/prometheus`, ou `deployment/grafana`).

Um Job não aceita mudança de imagem depois de criado: por isso o `delete job` antes de aplicar uma versão nova das migrations.

O manifest `k8s/mailpit.yaml` sobe o servidor de e-mail de testes. Para o login com Google, acrescente ao Secret as chaves opcionais `google-client-id` e `google-client-secret`.

O ConfigMap `postgres-init` cria os seis bancos ao inicializar um volume PostgreSQL vazio; atualizar o ConfigMap não recria bancos em um volume já inicializado.

## Monitoramento (Prometheus e Grafana)

O `docker compose up` já sobe o Prometheus (http://localhost:9090) e o Grafana (http://localhost:3030). O Grafana abre direto no dashboard **DistriSchool - visão geral**, com a fonte de dados configurada. Usuário e senha do primeiro acesso vêm de `GRAFANA_ADMIN_USER` e `GRAFANA_ADMIN_PASSWORD` no `.env`.

### Primeiro acesso, passo a passo

O repositório guarda a configuração, não um Grafana no ar: cada pessoa sobe o próprio ambiente e enxerga os dados da própria máquina.

1. Na raiz do projeto, crie o `.env` e suba tudo (precisa do Docker):

   ```powershell
   Copy-Item .env.example .env      # no Linux ou macOS: cp .env.example .env
   docker compose up -d --build
   docker compose ps
   ```

   Espere um ou dois minutos, até os serviços aparecerem como `running` ou `healthy`.

2. Gere algum tráfego para os gráficos terem o que mostrar. Use o sistema em http://localhost:3000 ou, com Node 20 instalado, carregue os dados de demonstração:

   ```powershell
   node scripts/seed-demo.js
   ```

3. Abra o **Grafana** em http://localhost:3030 e entre com `admin` / `admin` (ou os valores que você pôs no `.env`). No primeiro login o Grafana pede uma senha nova: escolha a sua. Ela fica só no volume do Docker da sua máquina, não vai para o `.env` nem para o GitHub. O dashboard **DistriSchool - visão geral** abre na tela inicial; ele também está em **Dashboards > DistriSchool**.

4. Abra o **Prometheus** em http://localhost:9090. Não tem login. Em **Status > Target health** aparecem os 10 alvos coletados (os sete serviços, RabbitMQ, PostgreSQL e o próprio Prometheus), todos `UP`. Em **Alerts** ficam as oito regras de alerta. Em **Query** dá para testar consultas, por exemplo `sum by (service) (rate(http_request_duration_seconds_count[5m]))`.

O que cada um mostra:

- **Prometheus**: a cada 15 segundos lê os números de cada serviço, do RabbitMQ e do PostgreSQL, guarda o histórico (7 dias) e avalia os alertas. É a tela de consulta e de alertas.
- **Grafana**: mostra esses números em gráficos, em quatro blocos. **Visão geral**: serviços no ar, requisições por segundo, erros 5xx, latência p95, alertas disparados. **HTTP**: tráfego, erros e latência por serviço e por rota. **Mensageria**: Circuit Breakers, outbox, filas do RabbitMQ, DLQ e eventos processados pelas notificações. **Recursos**: memória, CPU, atraso do event loop e conexões em cada banco.

Problemas comuns:

- **Esqueceu a senha do Grafana**: `docker compose exec grafana grafana cli admin reset-admin-password NOVA_SENHA`.
- **Porta 3030 ou 9090 ocupada**: mude o lado esquerdo de `ports` do `grafana` ou do `prometheus` no `docker-compose.yml` (por exemplo `"3031:3000"`).
- **Gráficos vazios**: confira em **Status > Target health** se os alvos estão `UP` e use o sistema por um minuto; as coletas acontecem a cada 15 segundos.
- **Ver o Grafana de outra máquina da mesma rede**: abra `http://IP_DA_MAQUINA:3030`, libere as portas no firewall de quem roda o ambiente e defina `GF_SERVER_ROOT_URL: http://IP_DA_MAQUINA:3030/` no `environment` do `grafana`, para os redirecionamentos do login não apontarem para `localhost`.

**De onde vêm as métricas.** Cada serviço Node usa o `prom-client` e serve `/metrics` numa porta própria (9464). Essa porta não passa pelo gateway, então as métricas não ficam expostas na API pública. O módulo `src/observability/metrics.js` é o mesmo arquivo em todos os serviços, e o CI confere que as cópias não divergiram. O RabbitMQ usa o plugin `rabbitmq_prometheus`, que já vem ligado na imagem (porta 15692). O PostgreSQL é lido pelo `postgres-exporter`.

| Métrica | O que mede |
|---|---|
| `http_request_duration_seconds` | Duração das requisições por serviço, método, rota e status. Dá a taxa, os erros 5xx e a latência p95. A rota é o padrão (`/students/:id`), nunca a URL com o id |
| `circuit_breaker_state` | Estado de cada Circuit Breaker, por serviço chamado: 0 fechado, 1 meio aberto, 2 aberto. Vem do gateway, do `academic-service` e do `administrative-service` |
| `outbox_pending_events` | Eventos na outbox ainda não enviados ao RabbitMQ. Cresce com o RabbitMQ fora e volta a zero quando ele retorna |
| `notification_events_processed_total` | Eventos consumidos pelas notificações: `recorded`, `retried` (fila de espera) e `rejected` (DLQ) |
| `rabbitmq_queue_messages` | Mensagens em cada fila, inclusive na `distrischool.dlq` |
| `pg_stat_database_*` | Conexões e transações por banco |
| `process_*`, `nodejs_*` | Memória, CPU e atraso do event loop de cada serviço |

**Alertas.** As regras de `infra/prometheus/alerts.yml` aparecem em Prometheus > Alerts e no painel "Alertas disparados". Não há envio por e-mail ou chat (Alertmanager), só a sinalização.

| Alerta | Quando dispara |
|---|---|
| `ServicoFora` | Um serviço não responde à coleta por 1 minuto |
| `MuitosErros5xx` | Mais de 5% de respostas 5xx em um serviço por 5 minutos |
| `LatenciaAlta` | p95 acima de 1 s por 10 minutos |
| `CircuitoAberto` | Um Circuit Breaker fora do estado fechado por 1 minuto |
| `OutboxAcumulando` | Mais de 100 eventos parados na outbox por 5 minutos |
| `MensagensNaDLQ` | Qualquer mensagem na `distrischool.dlq` |
| `RabbitMQFora`, `PostgresFora` | RabbitMQ ou PostgreSQL inacessíveis por 1 minuto |

Para ver os alertas funcionando, pare um serviço (`docker compose stop student-service`), faça algumas requisições a `/api/students` pelo frontend ou pela API e acompanhe o dashboard: o circuito do gateway abre, o serviço aparece como FORA e, depois de 1 minuto, `ServicoFora` e `CircuitoAberto` disparam. Com `docker compose stop rabbitmq`, o cadastro de alunos continua funcionando e a outbox acumula os eventos até o RabbitMQ voltar.

Os testes dos alertas ficam em `infra/prometheus/alerts.test.yml`. Para mudar o dashboard, edite `infra/grafana/dashboards/distrischool.json`, ou ajuste pela tela, exporte o JSON e substitua o arquivo. Mudanças feitas só pela tela se perdem quando o container é recriado.

Com o ambiente no ar e algum tráfego (por exemplo, depois do teste de ponta a ponta), `scripts/ci/check-monitoring.sh` confere os alvos, as regras, as métricas de cada painel e o Grafana.

## Banco de dados e migrations (Flyway)

O esquema de cada banco é versionado em `infra/flyway/sql/<banco>/V<n>__descricao.sql` e aplicado pelo Flyway: serviço `db-migrate` no Compose e Job `db-migrate` no Kubernetes. Os serviços **não criam mais tabelas ao iniciar**; no boot, só esperam o banco responder.

- Para mudar o esquema, crie uma migration nova (por exemplo, `V3__nova_coluna.sql`) na pasta do banco. Nunca edite uma migration já aplicada: o Flyway recusa a alteração.
- Bancos criados antes do Flyway (pelos antigos `schema.js`) são marcados como baseline 0 na primeira execução. A `V1__baseline.sql` é idempotente (`IF NOT EXISTS`), então nenhum dado é perdido. Contas que já existiam continuam com o e-mail verificado.
- `V1` de cada banco: o esquema que o serviço criava no boot. `students/V2`: índices trigram (`pg_trgm`) para a busca de alunos por nome, matrícula, turma e e-mail, e índice para a ordenação estável da paginação.
- Para rodar só as migrations: `docker compose run --rm db-migrate`.
- Para validar as migrations (bancos novos, bancos antigos com dados e segunda execução sem efeito), use um Postgres descartável, porque o script apaga os bancos:

```bash
docker run -d --rm --name pg-check -e POSTGRES_PASSWORD=postgres -p 55432:5432 postgres:16-alpine
ALLOW_DROP_DATABASES=1 PGPORT=55432 FLYWAY_NETWORK=host ./scripts/ci/check-migrations.sh
docker stop pg-check
```

## Smoke test

Com o ambiente ativo e `.env` presente na pasta atual:

```powershell
./scripts/smoke-test.ps1 -BaseUrl http://localhost:8080
```

O script lê credenciais diretamente de `.env` sem mostrá-las, usa identificadores únicos, imprime um resultado `PASS`/`FAIL` com status HTTP, tenta remover os registros que criou e termina com código diferente de zero em caso de falha. A limitação de requisições é verificada por último e o script aguarda até a janela liberar um login válido. A validação de resiliência interrompe temporariamente o RabbitMQ e o reinicia ao final do caso. Os contratos e limitações conhecidas estão documentados em [docs/api.md](docs/api.md).

## Teste de caos

Com o ambiente ativo, o script derruba serviços de propósito e confere a recuperação. Use apenas em ambiente local:

```bash
bash scripts/chaos-test.sh
```

Ele cobre a configuração das filas, a abertura e o fechamento do Circuit Breaker, o envio de eventos após uma queda do RabbitMQ, a retenção de mensagens com o serviço de notificações parado e o desvio de mensagens inválidas para a DLQ. Imprime `PASS`/`FAIL`, religa o que parou e remove os dados que criou. A mensagem inválida do último caso permanece na DLQ.

## Teste de ponta a ponta

Com o ambiente ativo e os dados de demonstração carregados, o script percorre pelo gateway os cabeçalhos de segurança, a conta (cadastro, verificação de e-mail, recuperação de senha, OAuth), alunos (paginação, exportação, documentos, responsáveis), o portal da família, a chamada por QR code, as notificações para pais, os relatórios, o calendário e a importação. Os e-mails são lidos do Mailpit. Depende dos dados de demonstração e para com aviso se eles não existirem. Ele cria registros de teste e não os remove; use só em ambiente local. Pode rodar várias vezes no mesmo banco: cada execução abre a chamada por QR numa data ainda sem frequência e, se o limite de logins por minuto for atingido, espera a janela liberar.

```bash
node scripts/seed-demo.js
node scripts/e2e-test.js
```

## Teste de carga (JMeter)

O plano `loadtest/distrischool.jmx` simula ao mesmo tempo a secretaria (consultas e relatório geral), professores (lançamento de notas e chamada), responsáveis e alunos (portal e avisos), sempre pelo gateway. As escritas vão para um aluno criado só para o teste e removido no fim. O JMeter roda em Docker, sem instalar nada:

```bash
node scripts/seed-demo.js
# O gateway limita 300 requisições por minuto por IP; para a carga, suba o limite:
GENERAL_RATE_LIMIT=1000000 docker compose up -d api-gateway
./scripts/load-test.sh carga        # 50 usuários por 3 min; também: estresse (200) e rapido (10)
docker compose up -d api-gateway    # volta o limite ao normal
```

O resumo sai no terminal e o relatório HTML em `loadtest/results/<data>-<perfil>/report/index.html`. Acompanhe ao vivo no Grafana: o script marca o início e o fim no dashboard. Resultados medidos (50 usuários: 45 req/s, 0% de erros, p95 de 41 ms; 200 usuários: cerca de 200 req/s, 0% de erros) e a análise do gargalo estão em [docs/testes-de-carga.md](docs/testes-de-carga.md).

## Pipeline (GitHub Actions)

O workflow `.github/workflows/ci.yml` roda em todo pull request e em cada push na `main`:

| Job | O que faz |
|---|---|
| Unitários | `npm ci` e `npm test` dos sete serviços backend, mais `npm audit` informativo |
| Scripts | Teste do seed de usuários e sintaxe dos scripts bash e Node |
| Monitoramento e manifests | Cópias de `metrics.js` iguais, `promtool` (configuração e testes dos alertas), JSON do dashboard, XML do plano do JMeter e `kubeconform` nos manifests |
| Frontend | `npm run build` do frontend |
| Migrations | `scripts/ci/check-migrations.sh`: bancos novos, bancos antigos com dados e idempotência |
| Integração | Compose completo, dados de demonstração, teste de ponta a ponta, `check-monitoring.sh` e `smoke-test.ps1` |
| Padrão de commits | Conventional Commits (`feat:`, `fix:`, `docs:`...) nos pull requests |

O teste de carga (`.github/workflows/load-test.yml`) roda só manualmente (Actions > Teste de carga > Run workflow), com o perfil escolhido, e anexa o relatório do JMeter à execução. O teste de caos (`.github/workflows/chaos.yml`) é demorado: roda manualmente (Actions > Chaos > Run workflow) e toda segunda-feira às 6h UTC. A entrega em produção é o deploy contínuo descrito em [Produção](#produção-azure-for-students--vercel): com o CI verde na `main`, a VM se atualiza sozinha. O Dependabot (`.github/dependabot.yml`) abre pull requests semanais de atualização das dependências npm, das actions e da imagem do Flyway.

## Atualizando um ambiente já existente

As filas `notification.events` e `academic.grade-average` mudaram de configuração. O RabbitMQ recusa redeclarar uma fila durável com argumentos diferentes, então remova as antigas uma única vez. Mensagens ainda na fila são perdidas:

```bash
docker compose stop notification-service academic-service
docker compose exec rabbitmq rabbitmqctl delete_queue notification.events
docker compose exec rabbitmq rabbitmqctl delete_queue academic.grade-average
docker compose up -d --build
```

Depois de `git pull`, sempre suba com `--build`; sem ele, o Docker reaproveita as imagens antigas. No Kubernetes, execute os mesmos `delete_queue` com `kubectl -n distrischool exec deployment/rabbitmq --`, depois de atualizar as imagens para a tag `0.3`.

## Documentação

- [Requisitos e status de implementação](docs/requisitos.md)
- [Arquitetura em camadas e serviços](docs/arquitetura-camadas.md)
- [Contratos da API, endpoints e perfis](docs/api.md)
- [RabbitMQ, filas e eventos](docs/mensageria.md)
- [Deploy em produção (Azure for Students + Vercel)](docs/deploy.md)
- [Testes de carga: cenários, resultados e gargalos](docs/testes-de-carga.md)
- [LGPD: como o sistema atende à lei](docs/lgpd.md)

## Estrutura

```text
.
├── .github/              # workflows de CI, caos e teste de carga, Dependabot
├── docs/
├── infra/
│   ├── flyway/           # Dockerfile, migrate-all.sh e sql/<banco>/V*.sql
│   ├── grafana/          # fonte de dados, provisionamento e dashboards/*.json
│   ├── postgres/         # init.sql (cria os seis bancos)
│   └── prometheus/       # prometheus.yml (Compose), prometheus-k8s.yml, alertas e seus testes
├── k8s/
├── loadtest/             # plano do JMeter (distrischool.jmx) e Dockerfile da imagem; results/ fica fora do Git
├── scripts/
│   ├── ci/               # check-migrations.sh, check-monitoring.sh e esquemas antigos
│   ├── e2e-test.js
│   ├── load-test.sh      # teste de carga com o JMeter
│   └── smoke-test.ps1
└── services/
    ├── api-gateway/
    ├── administrative-service/
    ├── academic-service/
    ├── notification-service/
    ├── user-service/
    │   └── src/
    │       ├── app.js, index.js
    │       ├── config/       # env.js, db.js
    │       ├── controllers/
    │       ├── errors/
    │       ├── middlewares/
    │       ├── observability/  # metrics.js (igual em todos os serviços)
    │       ├── repositories/
    │       ├── routes/
    │       └── services/     # inclui o seed administrativo
    ├── student-service/
    │   └── src/              # app, config, controllers,
    │                         # errors, middlewares, repositories, routes, services
    ├── staff-service/
    │   └── src/              # mesma organização em camadas do student-service
    └── frontend/
```

Cada serviço de domínio mantém seu próprio banco de dados e expõe endpoints HTTP/JSON. O gateway é o ponto de entrada dos clientes; as chamadas internas síncronas permanecem HTTP e os eventos assíncronos usam RabbitMQ quando aplicável.

## Roadmap

- **Entrega 2 (E2):** API Gateway, serviços acadêmico e administrativo, mensageria RabbitMQ, notificações e frontend básico.
- **Entrega 3 (E3, implementada):** Circuit Breaker, retentativas, outbox transacional, DLQ e notificações em tempo real por WebSocket.
- **Entrega 4 (E4):** CI com GitHub Actions, migrations com Flyway, monitoramento com Prometheus e Grafana, testes de carga com JMeter, teste de caos, LGPD e deploy em produção (Azure + Vercel) com deploy contínuo (implementados); documentação final e vídeo de apresentação.
