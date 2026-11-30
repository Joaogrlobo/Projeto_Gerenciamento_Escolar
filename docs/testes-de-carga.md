# Testes de carga

Os testes de carga usam o **Apache JMeter 5.6.3** e passam pelo API Gateway, como um cliente de verdade. O objetivo é medir a vazão (requisições por segundo) e a latência do sistema com vários perfis de usuário ao mesmo tempo, e encontrar o primeiro gargalo. Os números são acompanhados ao vivo no Grafana.

## O que o teste simula

O plano `loadtest/distrischool.jmx` tem quatro grupos de usuários, que rodam em paralelo:

| Grupo | O que cada usuário faz, em ciclo |
|---|---|
| Secretaria | Lista e busca alunos, abre o relatório geral, o calendário e o contador de avisos |
| Professores | Consulta as notas da turma, **lança uma nota** (a média é calculada de forma assíncrona pelo RabbitMQ), **faz a chamada**, vê o horário da turma e os avisos |
| Responsáveis | Abrem o portal dos filhos (notas e frequência), os avisos e o calendário |
| Alunos | Abrem os próprios dados, o boletim e os avisos |

Detalhes:

- **Login uma vez por perfil.** A preparação faz o login de cada perfil (contas do `seed-demo.js`) e todos os usuários daquele grupo usam o mesmo token, como alguém que entra e navega. O login fica fora da carga porque o gateway limita 20 logins por minuto por IP, e todo o tráfego do JMeter sai de um IP só.
- **Escritas isoladas.** As notas e a chamada vão para um aluno criado só para o teste. No fim, a limpeza apaga as notas, cancela a matrícula e remove esse aluno. Os dados de demonstração não mudam.
- **Pausas.** Entre uma ação e outra, cada usuário espera um tempo aleatório. No perfil `carga`, entre 0,5 e 1,5 s, como uma pessoa usando o sistema.

## Perfis

| Perfil | Usuários (secretaria / professores / responsáveis / alunos) | Duração | Pausa entre ações | Para quê |
|---|---|---|---|---|
| `carga` | 50 (10 / 15 / 15 / 10) | 3 min, subida em 30 s | 0,5 a 1,5 s | Uso normal em horário de pico |
| `estresse` | 200 (40 / 60 / 60 / 40) | 3 min, subida em 60 s | 0 a 0,2 s | Encontrar o limite do ambiente |
| `rapido` | 10 (2 / 3 / 3 / 2) | 30 s | 0,2 a 0,5 s | Conferir se o plano funciona |

## Como rodar

O JMeter roda em Docker (`loadtest/Dockerfile`, baixado da Apache com o checksum conferido); não precisa instalar Java nem JMeter.

```bash
docker compose up -d
node scripts/seed-demo.js
# O limite geral do gateway é 300 requisições por minuto por IP; a carga passaria disso em segundos.
GENERAL_RATE_LIMIT=1000000 docker compose up -d api-gateway
./scripts/load-test.sh carga        # ou estresse, ou rapido
```

O script imprime o resumo e gera o relatório HTML do JMeter em `loadtest/results/<data>-<perfil>/report/index.html`, com gráficos de vazão, latência e erros ao longo do tempo. Ele também marca o início e o fim do teste no dashboard do Grafana (as linhas tracejadas na imagem abaixo) quando consegue entrar no Grafana: com `admin`/`admin`, com `GRAFANA_ADMIN_USER`/`GRAFANA_ADMIN_PASSWORD` ou com um token em `GRAFANA_TOKEN`.

Depois do teste, volte o limite ao normal: `docker compose up -d api-gateway` (sem a variável).

No Windows, rode o script pelo Git Bash ou pelo WSL. Também dá para rodar pelo GitHub: **Actions > Teste de carga > Run workflow**, que sobe o ambiente, roda o perfil escolhido e anexa o relatório à execução.

## Resultados

Ambiente: tudo no Docker Compose em um notebook (Intel Core i5-1235U, 12 threads, 11 GB de RAM), com uma réplica de cada serviço e o JMeter na mesma máquina. Executado em 29/11/2026.

| | Carga (50 usuários) | Estresse (200 usuários) |
|---|---|---|
| Requisições | 8.166 | 36.179 |
| Vazão | **45,5 req/s** | **198,4 req/s** |
| Erros | **0%** | **0%** |
| Tempo de resposta médio | 17 ms | 738 ms |
| Mediana | 12 ms | 190 ms |
| p90 | 31 ms | 2.582 ms |
| p95 | **41 ms** | **2.799 ms** |
| p99 | 76 ms | 3.067 ms |
| Máximo | 229 ms | 3.302 ms |

### Relatórios completos (fonte dos números)

Os relatórios HTML gerados pelo JMeter nessas duas execuções estão versionados, junto com os dados brutos de cada requisição (`results.jtl`). Todos os números desta seção saem deles:

| Execução | Relatório HTML | Dados brutos |
|---|---|---|
| Carga, 50 usuários (29/11/2026 17:27) | [`testes-de-carga/carga-50-usuarios/report/index.html`](testes-de-carga/carga-50-usuarios/report/index.html) | [`results.jtl`](testes-de-carga/carga-50-usuarios/results.jtl) |
| Estresse, 200 usuários (29/11/2026 17:31) | [`testes-de-carga/estresse-200-usuarios/report/index.html`](testes-de-carga/estresse-200-usuarios/report/index.html) | [`results.jtl`](testes-de-carga/estresse-200-usuarios/results.jtl) |

O relatório tem o resumo (APDEX, erros e estatísticas por requisição) e, no menu **Charts**, os gráficos de vazão, latência e percentis ao longo do tempo. O GitHub mostra o código do HTML, não a página: para ver o relatório, clone o repositório (ou baixe o ZIP pelo botão **Code**) e abra o `index.html` no navegador. Os totais também estão em `report/statistics.json`, na chave `Total`.

Por requisição (p95 em ms):

| Requisição | Carga: quantidade | Carga: média | Carga: p95 | Estresse: quantidade | Estresse: média | Estresse: p95 |
|---|---|---|---|---|---|---|
| Aluno: avisos não lidos | 550 | 11 | 27 | 2.348 | 256 | 625 |
| Aluno: boletim | 553 | 22 | 52 | 2.386 | 1.730 | 2.870 |
| Aluno: meus dados | 555 | 12 | 29 | 2.387 | 262 | 636 |
| Professor: avisos não lidos | 482 | 12 | 26 | 1.495 | 284 | 649 |
| Professor: faz a chamada | 486 | 33 | 75 | 1.517 | 1.654 | 2.912 |
| Professor: horário da turma | 485 | 13 | 28 | 1.497 | 284 | 653 |
| Professor: lança nota | 493 | 34 | 75 | 1.538 | 1.659 | 2.955 |
| Professor: notas da turma | 494 | 19 | 41 | 1.553 | 1.563 | 2.876 |
| Responsável: avisos | 608 | 11 | 25 | 3.072 | 244 | 607 |
| Responsável: avisos não lidos | 611 | 11 | 24 | 3.073 | 244 | 610 |
| Responsável: calendário | 607 | 12 | 30 | 3.069 | 244 | 613 |
| Responsável: portal dos filhos | 615 | 22 | 51 | 3.126 | 1.792 | 2.921 |
| Secretaria: avisos não lidos | 321 | 12 | 27 | 1.802 | 239 | 608 |
| Secretaria: busca de alunos | 327 | 12 | 30 | 1.838 | 238 | 626 |
| Secretaria: calendário | 325 | 11 | 22 | 1.802 | 237 | 608 |
| Secretaria: lista de alunos | 329 | 12 | 30 | 1.841 | 240 | 607 |
| Secretaria: relatório geral | 325 | 29 | 75 | 1.835 | 1.856 | 2.933 |

O dashboard do Grafana durante os dois testes (a primeira faixa é a carga; a segunda, mais alta, é o estresse):

![Dashboard do Grafana durante os testes de carga](img/grafana-teste-de-carga.png)

## Análise

**Uso normal (carga).** Com 50 usuários ativos, o sistema atende 45 requisições por segundo sem nenhum erro e com 95% das respostas em até 41 ms. As operações mais caras são as que escrevem (lançar nota e fazer a chamada) e o relatório geral, todas com p95 de 75 ms. A outbox do serviço acadêmico não passou de 19 eventos: as notificações acompanham as notas em tempo real.

**Limite (estresse).** Com 200 usuários quase sem pausa, a vazão estabiliza em cerca de 200 requisições por segundo (pico de 226 no Prometheus) e o tempo de resposta sobe, mas **nenhuma requisição falha**: o sistema fica mais lento, não cai. Os Circuit Breakers continuaram fechados, porque nenhum serviço parou de responder.

**Onde está o gargalo.** O Prometheus mostra que dois processos chegaram a 100% de um núcleo de CPU (cerca de 1,05 núcleo cada), que é o máximo de um processo Node.js, que executa o código JavaScript numa thread só:

- o **API Gateway**, por onde passam todas as requisições;
- o **academic-service**, que atende notas, chamada, portal e relatórios.

Por isso as rotas do acadêmico tiveram p95 perto de 2,9 s (somam a fila nos dois processos), enquanto as rotas dos outros serviços ficaram em cerca de 0,6 s (só a fila no gateway). O tempo medido dentro do academic-service (p95 de 0,23 s) é menor porque não inclui a espera na fila do event loop. Os demais serviços tiveram folga: student-service com 0,58 núcleo, notification-service com 0,46, administrative-service com 0,41.

**Mensageria sob estresse.** Durante o estresse, a outbox do acadêmico cresceu até cerca de 390 eventos: o processo estava sem CPU livre para o relay publicar no ritmo dos lançamentos. Depois do teste, ela zerou em menos de um minuto, sem perder nenhum evento. O pico de 1.365 eventos no fim veio da limpeza, que apagou 1.538 notas em poucos segundos (cada nota apagada gera um evento `grade.deleted`).

## Conclusões e próximos passos

- Para o uso esperado de uma escola, o sistema tem folga: 50 usuários simultâneos usam cerca de um quarto da capacidade medida, com latência baixa e sem erros.
- O limite de uma réplica, nesta máquina, fica em torno de 200 requisições por segundo, e quem limita é o processamento do gateway e do academic-service, não o banco nem o RabbitMQ.
- O caminho para crescer é a **escalabilidade horizontal**: mais réplicas do `api-gateway` e do `academic-service` no Kubernetes (`replicas` nos manifests ou um HorizontalPodAutoscaler pela CPU). O login é por JWT e os dados ficam no PostgreSQL, então as réplicas dividem a carga sem mudança no código. O que fica na memória de cada réplica do gateway são os Circuit Breakers e o contador do limite de requisições: com duas réplicas, cada uma conta o seu limite.
