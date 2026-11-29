# Roteiro de demonstração — apresentação final

Roteiro do pitch final do SchoolFlow: o que mostrar, em que ordem, quanto tempo leva cada parte e o que dizer. O **caminho principal** leva cerca de **25 minutos**. Os blocos marcados como *extra* entram só se sobrar tempo. Ajuste ao tempo que o professor der: a coluna "Se o tempo apertar" da tabela abaixo diz o que cortar primeiro.

## Mapa: ficha de avaliação × roteiro

| Critério da ficha | Onde aparece | Se o tempo apertar |
|---|---|---|
| Autenticação e autorização | 2 | Mantenha |
| Gestão de alunos | 3.1 e 3.7 | Mostre só criar, buscar e exportar |
| Gestão de professores | 3.2 e 3.4 | Pule o CRUD, mantenha o conflito de horário |
| Turmas, horários e calendário | 3.3, 3.4 e 3.7 | Mantenha o conflito |
| Presenças (chamada, QR code) | 3.6 e 3.7 | Mantenha o QR code |
| Notificações, comunicação entre serviços, relatórios | 3.5, 4.1 e 3.7 | Mantenha a média assíncrona e o tempo real |
| Desempenho e escalabilidade | 6 | Mostre o resultado já rodado |
| Segurança e LGPD | 5 | Mantenha 5.1 a 5.3 |
| UX (responsividade) | 7 | 30 s com o celular |
| Microsserviços, mensageria, PostgreSQL + Flyway, Docker | 1, 4 e 8 | Mantenha a abertura |
| Qualidade do código | 8 | Uma frase e a tela do CI |

---

## 0. Preparação (antes de começar)

**Ambiente local.** A demonstração principal usa o ambiente local, porque os testes de resiliência param containers e os IDs do seed são fixos.

```bash
docker compose up -d --build        # PostgreSQL, RabbitMQ, Flyway, 6 serviços, gateway, frontend, Mailpit, Prometheus, Grafana
node scripts/seed-demo.js           # dados de exemplo (pode rodar de novo sem duplicar)
```

**Produção.** Ligue a VM pelo menos 10 minutos antes, se ela estiver desalocada:

```bash
az vm start -g schoolflow-prod -n schoolflow-vm
curl -s https://schoolflow-d57bca.chilecentral.cloudapp.azure.com/health/services   # todos UP
```

Deixe abertos:

| Aba | Endereço | Login |
|---|---|---|
| Frontend local (janela 1) | http://localhost:3000 | `admin@distrischool.com` / `admin123` |
| Frontend local (janela anônima) | http://localhost:3000 | `prof.ana@distrischool.com` / `Demo@123` |
| Mailpit (e-mails) | http://localhost:8025 | — |
| RabbitMQ Management | http://localhost:15672 | usuário e senha do `.env` |
| Grafana | http://localhost:3030 | `admin` / `admin` |
| Produção (frontend) | https://schoolflow-smoky.vercel.app | admin de produção: senha no `.env.prod` da VM. Entre **antes**, para a senha não aparecer na tela |
| GitHub Actions | aba Actions do repositório | — |
| Terminal | raiz do projeto | — |

**Celular.** Deixe a URL da Vercel aberta no celular para a parte de UX, ou use o modo dispositivo do navegador (F12 > ícone de celular).

Dados que o seed cria (IDs fixos num banco recém-criado):

| Recurso | Conteúdo |
|---|---|
| Turmas | 1 = 6º Ano A (manhã), 2 = 8º Ano A (manhã), 3 = 7º Ano B (tarde) |
| Disciplinas | 1 = Matemática, 2 = Língua Portuguesa, 3 = Ciências, 4 = História, 5 = Inglês |
| Professores | 1 = Ana Souza (Mat.), 2 = Carlos Lima (Port.), 3 = Beatriz Rocha (Ciên.), 4 = Diego Martins (Hist.), 5 = Fernanda Alves (Ing.) |
| Técnicos | Juliana Pereira (Secretária), Roberto Nunes (Coordenador) |
| Alunos | 12 alunos, matrículas `DS2026001` a `DS2026012`, 4 por turma |
| Grade horária | 15 alocações: cada turma tem as 5 disciplinas, uma por dia (seg a sex) |
| Notas | Mat., Port. e Ciências: prova (peso 2) + trabalho (peso 1) por aluno, com médias já calculadas |
| Frequência | Semana passada inteira, com algumas faltas e atrasos |
| Logins extras (senha `Demo@123`) | `prof.ana@` (teacher), `secretaria@` (staff), `aluno.lucas@` (student), `responsavel.paula@` (parent: Lucas e Sofia) |
| Calendário 2026 | Feriados nacionais, início e fim do ano letivo, recesso de julho, provas, reunião de pais e feira de ciências |

---

## 1. Abertura: o problema e a arquitetura (2 min)

O que dizer:

- **Problema:** a escola precisa de cadastro, horários, notas, frequência e comunicação com as famílias num sistema que continue de pé quando uma parte falha.
- **Arquitetura de microsserviços:** frontend React/Vite → **API Gateway** → **6 serviços de domínio** (usuários, alunos, funcionários, administrativo, acadêmico, notificações).
- **Um banco por serviço** no PostgreSQL. As tabelas são criadas e evoluídas por **migrations do Flyway** (job `db-migrate`, que roda antes dos serviços). Nenhum serviço acessa o banco de outro.
- **Comunicação:** síncrona por REST (cliente → gateway → serviço, e entre serviços) e assíncrona por eventos no **RabbitMQ**.
- **Infraestrutura:** tudo em **Docker** (Compose), com manifests de **Kubernetes** em `k8s/`. Em produção, o backend roda no **Azure** e o frontend na **Vercel**.

Mostrar no terminal:

```bash
docker compose ps
```

---

## 2. Autenticação e perfis (2 min)

1. Entrar como **admin**. O `user-service` emite um **JWT**, e o gateway valida o token antes de encaminhar.
2. **Visão geral:** o painel **Status dos serviços** vem do `GET /health/services` do gateway, com o estado do circuito de cada serviço.
3. Na **janela anônima**, entrar como **professora Ana**: o menu não tem Turmas, Disciplinas nem Usuários, que são exclusivos do admin.
4. Citar o que existe além do login: **recuperação de senha e verificação de e-mail** (os e-mails chegam no Mailpit), **login com Google (OAuth2)**, quando configurado, e **rate limit** no login.
5. Opcional, no terminal: `curl -i localhost:8080/api/students` responde **401** sem token.

---

## 3. Funcionalidades (10 min)

### 3.1 Alunos: CRUD, busca e exportação

Menu **Alunos** (admin):

1. **Listar e paginar:** os 12 alunos do seed.
2. **Buscar:** digitar `7º Ano B`. A busca filtra por nome, matrícula, turma ou e-mail.
3. **Criar:** em **Novo registro**, Matrícula `DS2026099`, Nome `Aluno Demonstração`, Nascimento `10/05/2014`, Turma `6º Ano A` → **Cadastrar**.
4. **Validação:** cadastrar de novo com a mesma matrícula. O sistema responde **conflito (409)**.
5. **Editar:** no aluno criado, mudar o nome e clicar em **Salvar alterações**.
6. **Exportar:** **Exportar CSV** e **Exportar PDF**.
7. **Ficha:** abrir a de **Lucas Oliveira**. Ela mostra os responsáveis, o envio de um PDF em **Documentos** (upload) e o **Histórico acadêmico** (baixar o PDF).

### 3.2 Funcionários (professores)

Menu **Funcionários**: filtrar por **Professor**. Cadastrar `Professor Demo` (Tipo Professor, E-mail `prof.demo@distrischool.com`) e excluir em seguida.

### 3.3 Turmas e disciplinas

Menus **Turmas** e **Disciplinas**: mostrar as 3 turmas (turno e capacidade) e as 5 disciplinas (carga horária).

### 3.4 Alocações: regra de negócio com conflito de horário

Menu **Alocações**:

1. Consultar os **Horários da turma** `1` (6º Ano A): uma disciplina por dia.
2. **Alocação com conflito:** turma `3`, disciplina `1`, professor `1`, dia `1`, das `08:00` às `09:00`, sala `Sala 105` → **Criar alocação**. A resposta é **conflito de horário**: a professora Ana já dá aula no 6º Ano A na segunda, das 07:30 às 09:10.
3. Corrigir para das `15:30` às `16:20`: a alocação é criada e gera o evento `teacher.assigned`.

### 3.5 Matrícula e média assíncrona

1. Em **Matrículas** > **Nova matrícula**, matricular o `Aluno Demonstração` na turma `1`. A tela de Alunos não mostra o ID, então pegue antes:

   ```bash
   docker compose exec postgres psql -U postgres -d students_db -Atc "select id from students where registration='DS2026099'"
   ```

   O `academic-service` **consulta o student-service e o administrative-service** (chamada síncrona entre serviços) para validar o aluno, a turma e a capacidade.
2. Em **Notas**, na matrícula do `Aluno Demonstração`, lançar Matemática nota `9` peso `2` e nota `6` peso `1`.
3. A API responde **202 Accepted**: a nota é gravada e o evento `grade.posted` vai para o RabbitMQ. A **média ponderada** é calculada de forma **assíncrona** no consumidor: (9×2 + 6×1) / 3 = **8,0**.
4. Voltar em **Alunos** e **excluir** o `Aluno Demonstração`, fechando o CRUD.

### 3.6 Chamada por QR code

1. Como `prof.ana@`, em **Frequência**, abrir a chamada do 6º Ano A e mostrar o QR code.
2. Em outra janela, como `aluno.lucas@`, abrir o link do QR (ou colar o código em **Registrar presença**). A presença aparece na lista da professora.
3. Encerrar a chamada marcando os ausentes.

### 3.7 Portal da família, calendário, relatórios e importação (escolha 2 ou 3)

- **Portal:** como `responsavel.paula@`, ver Lucas e Sofia, com notas, frequência e histórico. A falta do passo 3.6 aparece em **Notificações** e como e-mail no Mailpit.
- **Calendário:** o mês com feriado e o resumo de dias letivos. Como admin, **Importar feriados nacionais**.
- **Relatórios:** alunos em risco, frequência filtrada por turma e "abaixo de 75%", e o relatório de professores, exportado em PDF. Como `prof.ana@`, a professora só vê o próprio relatório.
- *Extra:* **Importação por Excel**: baixar o modelo e rodar "Validar (simulação)".

---

## 4. Mensageria e resiliência (5 min)

### 4.1 Notificações em tempo real (WebSocket)

1. Na janela da **professora Ana**, abrir **Notificações**.
2. Na janela do **admin**, lançar uma nota ou criar uma alocação.
3. A notificação aparece **na hora** na janela da professora, sem recarregar, e o contador do menu sobe.
4. O fluxo: o serviço grava o evento na **outbox**, na mesma transação do dado. O relay publica no RabbitMQ, o `notification-service` consome, e o aviso chega pelo WebSocket. Cada perfil só recebe os eventos que lhe dizem respeito.

### 4.2 Circuit Breaker no gateway

```bash
TOKEN=$(curl -s -X POST localhost:8080/api/auth/login -H 'content-type: application/json' \
  -d '{"email":"admin@distrischool.com","password":"admin123"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
docker compose stop student-service
for i in 1 2 3 4 5 6 7; do
  curl -s -o /dev/null -w "%{http_code} %{time_total}s\n" -H "Authorization: Bearer $TOKEN" localhost:8080/api/students
done
```

- As 5 primeiras chamadas dão 503 depois de cerca de 5 s cada. Com 5 falhas, o circuito **abre**, e da 6ª em diante o 503 é **imediato**, com `Retry-After`.
- Recarregue a **Visão geral**: o `student-service` aparece como **DOWN · Circuito aberto**, e as outras telas continuam funcionando. **A falha fica isolada.**
- Recuperação: `docker compose start student-service`, esperar uns 12 s e repetir uma chamada (200). Estados: **CLOSED → OPEN → HALF_OPEN → CLOSED**.

### 4.3 Outbox: nenhum evento se perde (*extra*)

`docker compose stop rabbitmq`, cadastrar um aluno (funciona, 201) e mostrar o evento guardado em `outbox_events`. `docker compose start rabbitmq`: o relay envia e a notificação aparece.

### 4.4 Teste de caos (*extra*)

`bash scripts/chaos-test.sh` roda em cerca de 1 min e imprime `PASS` para dead-letter, Circuit Breaker, recuperação, outbox, fila durável e desvio de mensagem inválida para a **DLQ**.

---

## 5. Segurança e LGPD (3 min)

O mapa completo, artigo por artigo, está em `docs/lgpd.md`.

1. **Consentimento:** em `/register`, mostrar a caixa "Li e aceito a Política de Privacidade" e abrir a página **/privacidade**. Sem o aceite, a conta não é criada.
2. **Minimização:** como **professora Ana**, abrir a ficha de um aluno. Telefone e e-mail aparecem mascarados, sem endereço nem data de nascimento, com o aviso de dados minimizados.
3. **Registro de acessos:** como **admin**, abrir a mesma ficha, aba **Registro de acessos**. A consulta da professora está lá, com quem fez e quando. Em **Registro LGPD**, aparecem também as exportações.
4. **Anonimização distribuída:** na ficha de **Valentina Araújo**, **Anonimizar (LGPD)**. Não use Lucas nem Sofia: eles aparecem no portal da família, e a anonimização não tem volta. O cadastro deixa de identificar o aluno, e o evento `student.anonymized` apaga a cópia dos contatos e reescreve os avisos antigos no serviço de notificações (conferir em **Notificações**).
5. **Direitos do titular:** como `aluno.lucas@`, abrir **Privacidade**, **Baixar meus dados (JSON)** e mostrar a opção **Excluir minha conta**. Não exclua de fato, ou o login da demonstração se perde.
6. Fechar com o resto da segurança: senhas com **bcrypt**, **JWT** com validade de 2 h, **rate limit**, cabeçalhos de segurança (**helmet**) e **HTTPS** em produção.

---

## 6. Desempenho, escalabilidade e monitoramento (3 min)

1. **Grafana** (http://localhost:3030): o dashboard já provisionado mostra requisições por segundo, latência p95, estado dos circuitos, fila da outbox, mensagens do RabbitMQ e conexões do PostgreSQL. O Prometheus coleta `/metrics` de todos os serviços, e as regras de alerta já estão carregadas.
2. **Teste de carga (JMeter):** mostrar os resultados de `docs/testes-de-carga.md`:

   | | Carga (50 usuários) | Estresse (200 usuários) |
   |---|---|---|
   | Vazão | 45,5 req/s | 198,4 req/s |
   | Erros | 0% | 0% |
   | p95 | **41 ms** | 2,8 s |

   - Com uso normal, a resposta fica muito abaixo dos 2 s exigidos.
   - No estresse, o gargalo é a CPU do gateway e do acadêmico (um processo Node cada). Banco e RabbitMQ ficam com folga.
   - A saída é **escalar esses serviços horizontalmente**: eles não guardam estado, e os manifests de Kubernetes permitem aumentar as réplicas.
3. *Extra, ao vivo:* `GENERAL_RATE_LIMIT=1000000 docker compose up -d api-gateway && ./scripts/load-test.sh rapido` (30 s). O script marca o início e o fim do teste no Grafana. No fim, volte o limite: `docker compose up -d api-gateway`.

---

## 7. Produção e UX responsiva (2 min)

1. Abrir **https://schoolflow-smoky.vercel.app**, com o login de admin já feito. Mostrar o cadeado do HTTPS e a **Visão geral** com os serviços **UP no Azure**.
2. A arquitetura de produção:
   - frontend na **Vercel**;
   - backend numa VM do **Azure for Students** com o mesmo Docker Compose;
   - **Caddy** na frente, com HTTPS automático do Let's Encrypt;
   - só as portas 80 e 443 abertas; banco, RabbitMQ e Prometheus na rede interna;
   - Grafana de produção em `/grafana/`.
3. **UX:** abrir no **celular** (ou no modo dispositivo do navegador):
   - o menu vira um botão;
   - as listas aparecem antes dos formulários, com o botão **+ Novo registro**;
   - as tabelas rolam na horizontal sem quebrar a página;
   - o portal da família foi pensado para celular.

---

## 8. Qualidade e engenharia (1 min)

Mostrar a aba **Actions** do GitHub com um pipeline verde. A cada pull request, o CI roda:

- testes unitários dos 7 serviços backend;
- validação das migrations do Flyway;
- build do frontend;
- teste de integração com o Compose inteiro (seed, teste de ponta a ponta, monitoramento e smoke test);
- verificação do padrão de commits (Conventional Commits).

Cada serviço segue as mesmas camadas: rotas → controllers → services → repositories, com validação de entrada e erros padronizados.

---

## 9. Encerramento (1 min)

| Semanas | Entregue |
|---|---|
| 1-2 | Usuários (JWT e perfis), alunos e funcionários; Docker Compose e manifests de Kubernetes |
| 3-4 | API Gateway (roteamento, autenticação, rate limit, health), RabbitMQ, serviços administrativo e acadêmico, frontend React |
| 5-6 | Circuit Breaker, retry com fila de espera, outbox transacional, DLQ, notificações em tempo real por WebSocket |
| 7-8 | CI/CD com GitHub Actions, migrations com Flyway, Prometheus e Grafana com alertas, testes de carga com JMeter, LGPD, revisão responsiva e deploy em produção (Azure + Vercel) |

---

## Perguntas prováveis

| Pergunta | Resposta curta |
|---|---|
| A arquitetura pedia Kafka. Por que RabbitMQ? | Use a resposta combinada com o professor. Se não houver: o padrão é o mesmo (produção e consumo de eventos como `student.created`, um broker entre os serviços). O RabbitMQ atende o volume de uma escola com menos infraestrutura, e a outbox isola a publicação, o que deixaria trocar o broker sem mexer nas regras de negócio |
| O sistema atende várias escolas? | Hoje é uma escola por instalação. Para várias, o caminho é um `school_id` no token e nas tabelas, com filtro em cada serviço |
| E se um serviço cair? | O Circuit Breaker isola a falha (seção 4.2), e a outbox guarda os eventos até o broker voltar (4.3) |
| Como escala para milhares de alunos? | Busca com índice trigram e paginação no banco. Serviços sem estado, que escalam com mais réplicas. O teste de carga mostrou o gargalo (seção 6) |
| Onde fica a regra de conflito de horário? | No `administrative-service`, na criação da alocação. Ela vale para professor, turma e sala |
| Como garantem que não há regressão? | O CI roda testes unitários, migrations, integração com o Compose inteiro e smoke test em cada pull request (seção 8) |

---

## Plano B

| Problema | Ação |
|---|---|
| Tela vazia ou erro de rede (local) | `docker compose ps`; se algum serviço estiver parado, `docker compose up -d` |
| Login bloqueado (429) | Rate limit de login: aguarde 1 minuto |
| Circuito ainda OPEN depois de religar | Aguarde cerca de 10 s (tempo de reset) e repita a chamada |
| Produção fora do ar | `az vm start -g schoolflow-prod -n schoolflow-vm` e aguarde uns 2 min. Se não voltar, faça a parte 7 no ambiente local e mostre só o pipeline e a arquitetura |
| Internet ruim no local da apresentação | Faça tudo no ambiente local. A seção 7 vira os slides da arquitetura de produção |
| Precisa reiniciar do zero (local) | `docker compose down -v && docker compose up -d --build && node scripts/seed-demo.js` (**apaga todos os dados locais**) |
