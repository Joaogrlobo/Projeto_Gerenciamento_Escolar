# API e smoke test

## Endereço

As chamadas de serviço do cliente são encaminhadas pelo gateway em `http://localhost:8080`. As rotas abaixo são caminhos públicos do gateway, incluindo o prefixo `/api`. `/health` e `/health/services` são endpoints de diagnóstico do próprio gateway e não usam `/api`. As portas dos serviços de domínio não são a entrada HTTP do cliente.

Rotas protegidas usam `Authorization: Bearer <JWT>`. Login, registro, recuperação de senha, verificação de e-mail e o fluxo OAuth2 são públicos. O JWT traz `sub`, `name`, `role`, `email` e `email_verified`. `401` indica ausência/token inválido; `403`, perfil não autorizado; `404`, recurso inexistente; `409`, duplicidade/conflito; `429`, limite de requisições. Os status específicos de sucesso estão na tabela e nos controllers dos serviços.

## Endpoints e perfis

### Gateway, autenticação e serviços da Entrega 1

| Método | Endpoint | Perfil |
|---|---|---|
| `GET` | `/health` | Público |
| `GET` | `/health/services` | Público |
| `POST` | `/api/auth/register` | Público; exige `accept_privacy_policy: true` (LGPD) |
| `POST` | `/api/auth/login` | Público; sujeito a rate limit |
| `GET` | `/api/auth/me` | Qualquer usuário autenticado |
| `GET` | `/api/auth/me/data` | Qualquer usuário autenticado; exporta conta e consentimento (LGPD, art. 18, II e V) |
| `DELETE` | `/api/auth/me` | `student`, `parent`; corpo `{ "confirm": "EXCLUIR" }`; anonimiza a conta (art. 18, VI) |
| `POST` | `/api/auth/forgot-password` | Público; sempre `202`; sujeito a rate limit |
| `POST` | `/api/auth/reset-password` | Público; token de uso único (1 h); sujeito a rate limit |
| `POST` | `/api/auth/verify-email` | Público; token do link enviado por e-mail (48 h) |
| `POST` | `/api/auth/resend-verification` | Qualquer usuário autenticado; sujeito a rate limit |
| `POST` | `/api/auth/refresh` | Qualquer usuário autenticado; reemite o token com os dados atuais |
| `GET` | `/api/auth/oauth/providers` | Público |
| `GET` | `/api/auth/oauth/google/start` | Público; redireciona ao Google (`503` sem credenciais) |
| `GET` | `/api/auth/oauth/google/callback` | Público; redireciona ao frontend com o token |
| `POST` | `/api/users` | `admin` |
| `GET` | `/api/users` | `admin` |
| `GET` | `/api/students` | `admin`, `teacher`, `staff`; paginado (`page`, `page_size` até 100, `q`, `class_name`, `ids`); `teacher` recebe dados minimizados |
| `GET` | `/api/students/export?format=csv\|pdf` | `admin`, `staff` |
| `GET` | `/api/students/me` | `student`, `parent` com e-mail verificado |
| `GET` | `/api/students/access-log` | `admin`; registro de operações com dados pessoais (`student_id`, `action`, `page`, `page_size` até 200) |
| `POST` | `/api/students` | `admin`, `staff` |
| `GET` | `/api/students/:id` | `admin`, `teacher`, `staff` |
| `GET` | `/api/students/:id/guardians` | `admin`, `teacher`, `staff` |
| `POST` | `/api/students/:id/guardians` | `admin`, `staff` |
| `DELETE` | `/api/students/:id/guardians/:guardianId` | `admin`, `staff` |
| `GET` | `/api/students/:id/documents` | `admin`, `staff` |
| `POST` | `/api/students/:id/documents` | `admin`, `staff`; multipart `file` + `kind`; PDF/PNG/JPEG até 5 MB |
| `GET` | `/api/students/:id/documents/:docId/download` | `admin`, `staff` |
| `DELETE` | `/api/students/:id/documents/:docId` | `admin`, `staff` |
| `PUT` | `/api/students/:id` | `admin`, `staff` |
| `DELETE` | `/api/students/:id` | `admin` |
| `POST` | `/api/students/:id/anonymize` | `admin`; anonimiza o aluno e apaga responsáveis e documentos (`409` se já anonimizado) |
| `GET` | `/api/employees` | `admin`, `staff`, `teacher` |
| `POST` | `/api/employees` | `admin` |
| `GET` | `/api/employees/:id` | `admin`, `staff`, `teacher` |
| `PUT` | `/api/employees/:id` | `admin` |
| `DELETE` | `/api/employees/:id` | `admin` |

### Administração

| Método | Endpoint | Perfil |
|---|---|---|
| `GET` | `/api/administrative/classes` | todos os perfis autenticados |
| `POST` | `/api/administrative/classes` | `admin` |
| `GET` | `/api/administrative/classes/:id` | todos os perfis autenticados |
| `GET` | `/api/administrative/classes/:id/schedule` | todos os perfis autenticados |
| `PUT`, `PATCH` | `/api/administrative/classes/:id` | `admin` |
| `DELETE` | `/api/administrative/classes/:id` | `admin` |
| `GET` | `/api/administrative/subjects` | `admin`, `staff`, `teacher` |
| `POST` | `/api/administrative/subjects` | `admin` |
| `GET` | `/api/administrative/subjects/:id` | `admin`, `staff`, `teacher` |
| `PUT`, `PATCH` | `/api/administrative/subjects/:id` | `admin` |
| `DELETE` | `/api/administrative/subjects/:id` | `admin` |
| `GET` | `/api/administrative/allocations` | `admin`, `staff`, `teacher` |
| `POST` | `/api/administrative/allocations` | `admin` |
| `DELETE` | `/api/administrative/allocations` | `admin` |
| `DELETE` | `/api/administrative/allocations/:id` | `admin` |
| `GET` | `/api/administrative/teachers/:teacherId/schedule` | `admin`, `staff`, `teacher` |
| `GET` | `/api/administrative/calendar` | todos os perfis autenticados (`school_year`, `from`, `to`, `type`, `class_id`) |
| `GET` | `/api/administrative/calendar/summary` | todos os perfis autenticados; dias letivos do ano |
| `GET` | `/api/administrative/calendar/:id` | todos os perfis autenticados |
| `POST`, `PUT`, `PATCH`, `DELETE` | `/api/administrative/calendar[/:id]` | `admin`, `staff` |
| `POST` | `/api/administrative/calendar/holidays/national` | `admin`, `staff`; feriados nacionais do ano, idempotente |
| `GET` | `/api/administrative/import/template` | `admin`; modelo `.xlsx` |
| `POST` | `/api/administrative/import?dry_run=true\|false` | `admin`; multipart `file` (`.xlsx`, até 2 MB) |

### Acadêmico

| Método | Endpoint | Perfil |
|---|---|---|
| `GET` | `/api/academic/enrollments` | `admin`, `teacher`, `staff` |
| `POST` | `/api/academic/enrollments` | `admin`, `staff` |
| `GET` | `/api/academic/enrollments/:id` | `admin`, `teacher`, `staff` |
| `PATCH`, `PUT` | `/api/academic/enrollments/:id/status` | `admin`, `staff` |
| `GET` | `/api/academic/grades` | `admin`, `teacher`, `staff` |
| `POST` | `/api/academic/grades` | `admin`, `teacher` |
| `GET` | `/api/academic/grades/:id` | `admin`, `teacher`, `staff` |
| `PUT` | `/api/academic/grades/:id` | `admin`, `teacher` |
| `DELETE` | `/api/academic/grades/:id` | `admin`, `teacher` |
| `GET` | `/api/academic/attendance` | `admin`, `teacher`, `staff` |
| `POST` | `/api/academic/attendance` | `admin`, `teacher` |
| `PUT` | `/api/academic/attendance/bulk` | `admin`, `teacher` |
| `GET` | `/api/academic/attendance/summary` | `admin`, `teacher`, `staff` |
| `GET` | `/api/academic/students/:id/average` | `admin`, `teacher`, `staff` |
| `GET` | `/api/academic/students/:id/attendance` | `admin`, `teacher`, `staff` |
| `GET` | `/api/academic/students/:id/history[?format=pdf]` | `admin`, `teacher`, `staff`; `student`/`parent` só do aluno vinculado |
| `GET` | `/api/academic/portal/students` | `student`, `parent` |
| `GET` | `/api/academic/portal/students/:id` | `student`, `parent` (aluno vinculado) |
| `GET` | `/api/academic/reports/overview` | `admin`, `staff` |
| `GET` | `/api/academic/reports/attendance` | `admin`, `staff`, `teacher` |
| `GET` | `/api/academic/reports/teachers[/:teacherId]` | `admin`, `staff`; `teacher` vê só o próprio |
| `POST` | `/api/academic/attendance/sessions` | `admin`, `teacher`; abre chamada por QR code |
| `GET` | `/api/academic/attendance/sessions/:id` | `admin`, `teacher` |
| `POST` | `/api/academic/attendance/sessions/:id/close` | `admin`, `teacher` |
| `POST` | `/api/academic/attendance/checkin` | `student`; registra presença lendo o QR code |

Frequência, notas e relatórios aceitam `academic_year=AAAA`. Os relatórios aceitam `format=csv` ou `format=pdf` para download; sem `format` respondem JSON. A frequência mínima considerada é 75% e a média mínima, 6,0.

Perfis `student` e `parent` só enxergam alunos ligados ao e-mail do token (`students.email` para o aluno; responsáveis cadastrados no aluno para os pais), e apenas com `email_verified = true`.

### Notificações

| Método | Endpoint | Perfil |
|---|---|---|
| `GET` | `/api/notifications` | `admin`, `staff`, `teacher` |
| `GET` | `/api/notifications/unread-count` | `admin`, `staff`, `teacher` |
| `POST` | `/api/notifications/seen` | `admin`, `staff`, `teacher` |
| `GET` | `/api/notifications/mine` | qualquer perfil com e-mail verificado (pensado para `student`/`parent`) |
| `GET` | `/api/notifications/mine/unread-count` | idem |
| `POST` | `/api/notifications/mine/read` | idem; `{ ids }` opcional |
| WebSocket | `/ws/notifications` | Token enviado na primeira mensagem; todos os perfis |

Notificações pessoais vão para os responsáveis e para o próprio aluno: falta (`attendance.recorded` com `absent`), atraso (`late`), nota lançada (`grade.posted`), média abaixo de 6 (`average.calculated`) e mudança de matrícula. Cada uma também é enviada por e-mail (no ambiente local, para o Mailpit em `http://localhost:8025`) e chega em tempo real como `{ "type": "personal", "notification": { ... } }`.

Cada perfil recebe apenas os tipos de evento do seu público, definidos em `services/notification-service/src/services/audience.js`. O protocolo do WebSocket está em [mensageria.md](mensageria.md).

Com o Circuit Breaker aberto, o gateway responde `503` com o header `Retry-After` e não chama o serviço. `GET /health/services` informa `status` e `circuit` (`CLOSED`, `OPEN` ou `HALF_OPEN`) de cada serviço.

O endpoint de notificações aceita os parâmetros de consulta `type` e `limit`. O serviço não expõe neste contrato rota pública de criação ou exclusão de notificações. A administração das filas ocorre pela API de RabbitMQ Management em `http://localhost:15672`, fora do gateway.

## Smoke test da Fase 7

Na raiz do repositório, com o Compose ativo e `.env` local:

```powershell
./scripts/smoke-test.ps1 -BaseUrl http://localhost:8080
```

O script não exibe valores lidos de `.env`, credenciais, tokens ou corpos/respostas. Identificadores incluem timestamp; cada caso imprime `PASS`/`FAIL` e status HTTP e falhas geram código de saída não zero. As requisições de API usam o gateway e seus caminhos `/api`; as únicas exceções são health checks do próprio gateway e a API necessária do RabbitMQ Management.

Os casos cobrem autenticação e permissões da Entrega 1; CRUD/pesquisa de alunos e funcionários; classes, disciplinas e alocações administrativas; conflitos de professor/turma/sala, horários adjacentes, hora inválida e professor inexistente; inscrição e capacidade; rejeição de nota 11; média ponderada de `7 × peso 1` e `9 × peso 3` (8,5) consultada por polling em até 10 segundos; frequência em lote com presença, ausência e atraso (66,67%); perfis de professor/aluno; evento/notificação `grade.posted`; filas e consumidores; publicação com RabbitMQ parado, reinício e observação de notificação pós-recuperação; rate limit por último e espera pela janela.

O teste de desconexão para e reinicia apenas o serviço `rabbitmq` do projeto Compose local, e restaura-o em `finally` antes da limpeza. Use apenas em ambiente local isolado. O script limpa em ordem inversa de dependências. Para registros sem operação HTTP de exclusão (inscrições, frequência, médias calculadas e log de eventos), a limpeza pontual remove apenas os IDs gerados pelo próprio teste usando `psql` dentro do container PostgreSQL; nunca limpa filas inteiras nem dados preexistentes.

O contrato de campos de corpo não é reproduzido aqui: os serviços podem evoluir e a tabela documenta somente rotas e permissões efetivamente montadas. Em caso de divergência entre API e teste, confira rotas/controllers e corrija a implementação conforme a especificação da fase, sem introduzir campos presumidos na documentação.

Inscrições, frequência e notificações não têm endpoint HTTP de exclusão. O cleanup pontual desses dados usa somente identificadores únicos do teste no banco local, sem apagar mensagens ou dados de outras execuções.
