# LGPD no SchoolFlow

Este documento mostra como o sistema atende à Lei Geral de Proteção de Dados (Lei nº 13.709/2018): o que cada artigo exige, onde isso está implementado e como demonstrar. A política de privacidade exibida aos usuários fica em `/privacidade` no frontend.

## Mapa da lei para o sistema

| Exigência da LGPD | Como o sistema atende | Onde está |
|---|---|---|
| Consentimento livre e registrado (art. 7º, I e art. 8º) | O cadastro público exige marcar "Li e aceito a Política de Privacidade". A versão aceita e o momento ficam gravados na conta. Sem o aceite, a API responde `400`. | `user-service`: `privacy.service.js`, colunas `privacy_policy_version` e `privacy_accepted_at` |
| Bases legais além do consentimento (art. 7º, II e V) | Contas criadas pela escola não pedem consentimento: a base é o contrato educacional e a obrigação legal. A política lista a base de cada categoria de dado. | `PrivacyPolicyPage.jsx` |
| Minimização (art. 6º, III) | O professor recebe só nome, matrícula e turma. Telefone e e-mail chegam mascarados (`***4321`, `a***@escola.com`), e endereço e data de nascimento não chegam. Secretaria e administração veem o cadastro completo. | `student-service`: `utils/privacy.js` |
| Acesso e portabilidade (art. 18, II e V) | A tela "Privacidade e meus dados" mostra a conta, o consentimento e, para família, os alunos vinculados, com download em JSON. | `GET /api/auth/me/data`, `GET /api/students/me`, `MyDataPage.jsx` |
| Eliminação (art. 18, VI) e revogação do consentimento (art. 18, IX) | Aluno e responsável excluem a própria conta digitando `EXCLUIR`. A conta é anonimizada: nome e e-mail trocados, senha invalidada, vínculo Google e tokens apagados. O token antigo deixa de renovar a sessão. | `DELETE /api/auth/me` |
| Anonimização (art. 18, IV e art. 12) | O administrador anonimiza um aluno: matrícula e nome viram `ANON-<id>` e `Aluno anonimizado #<id>`, contatos e endereço são apagados, e responsáveis e documentos são excluídos. Depois disso, o cadastro não aceita dados novos (`409`). | `POST /api/students/:id/anonymize` |
| Conservação por obrigação legal (art. 16, I) | Notas, frequência e histórico ficam ligados só ao id do aluno, porque a escola é obrigada a guardá-los. | `student-service` mantém `id` e `class_name` |
| Registro das operações de tratamento (art. 37) | Toda consulta à ficha, exportação, alteração, exclusão, anonimização, envio, download e exclusão de documento grava quem fez, o perfil, o aluno e quando. Alterações guardam só os nomes dos campos, nunca os valores. Só o administrador consulta. | Tabela `personal_data_access_log`, `GET /api/students/access-log`, tela "Registro LGPD" |
| Segurança (art. 46) | Senhas com bcrypt, JWT com validade de 2 horas, rate limit no login, helmet no gateway, cabeçalhos `no-store` nas respostas com dados pessoais e perfis checados em cada serviço. | Gateway e serviços |
| Dados de crianças e adolescentes (art. 14) | O cadastro do aluno é feito pela secretaria, com base no contrato assinado pelos responsáveis. Responsáveis acessam os dados do aluno pelo próprio e-mail confirmado. | `student-service`, `PortalPage.jsx` |

## Anonimização em um sistema distribuído

O dado pessoal do aluno não fica só no `student-service`. O `notification-service` guarda uma cópia dos contatos (para avisar a família), as notificações pessoais e o texto dos eventos ("Aluno cadastrado: Ana Souza"). Apagar só na origem deixaria o nome espalhado.

Por isso, a anonimização segue o mesmo caminho dos outros eventos do sistema:

```text
admin ── POST /students/:id/anonymize ──> student-service
                                            │  na mesma transação:
                                            │  anonimiza o aluno, apaga responsáveis e documentos,
                                            │  grava o registro de acesso e o evento no outbox
                                            ▼
                                  RabbitMQ: student.anonymized
                                            ▼
                                  notification-service, na mesma transação:
                                    apaga a cópia dos contatos,
                                    apaga as notificações pessoais do aluno,
                                    reescreve os eventos antigos como "Registro anonimizado (LGPD): aluno #id"
```

O outbox garante que o evento não se perde se o RabbitMQ estiver fora: ele é entregue quando o broker volta. A exclusão de conta funciona igual, com o evento `user.anonymized`.

## Como demonstrar

1. Em `/register`, tente criar a conta sem marcar a política: o botão não envia, e a API recusa com `400`.
2. Entre como professor e abra a ficha de um aluno: aparece o aviso de dados minimizados.
3. Entre como administrador, abra a mesma ficha e vá à aba "Registro de acessos": a consulta do professor está lá.
4. Exporte a lista de alunos em CSV e veja a exportação em "Registro LGPD", com o formato e a quantidade.
5. Clique em "Anonimizar (LGPD)" na ficha. Depois, confira em "Notificações" que o nome sumiu dos eventos antigos.
6. Entre como aluno, abra "Privacidade", baixe o JSON e exclua a conta. O login antigo deixa de funcionar.

## Limites conhecidos

- **Correção (art. 18, III):** a família pede a correção à secretaria, que edita o cadastro. Não há uma tela de solicitação.
- **Excluir a conta não anonimiza o cadastro escolar:** a conta de acesso e a matrícula são coisas diferentes. Se o e-mail do responsável continuar cadastrado no aluno, a escola continua enviando avisos, por força do contrato. A anonimização do cadastro é pedida à secretaria.
- **Token já emitido:** um JWT emitido antes da exclusão continua válido nas rotas de leitura até expirar (no máximo 2 horas), mas não renova a sessão.
- **Registro de acesso:** a listagem paginada de alunos não é registrada, para não gerar um registro a cada página aberta. A ficha individual, as exportações e os documentos são registrados.
- **Encarregado (DPO):** o e-mail do encarregado aparece na política se a variável `VITE_DPO_EMAIL` for definida no build do frontend.
