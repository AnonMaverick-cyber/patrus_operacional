# API privada

No servidor nativo, interface e API usam a mesma origem e porta: `/api`. O Swagger fica em `/api/docs` somente com `APP_ENV=development`.

## Sessão

`POST /auth/login` com `username` e `password` retorna usuário e `csrf`; a sessão é instalada em cookie HttpOnly. Para requisições de alteração, envie o cookie e o cabeçalho `x-csrf-token`. Não armazene credenciais no navegador. `GET /account` informa a sessão atual. `POST /password` recebe `current` e `password`; após a troca é necessário entrar novamente. `/auth/recover` recebe e-mail; `/auth/reset` recebe token de uso único e nova senha.

## Operações

Operações de estoque exigem `Idempotency-Key` com UUID novo por ação. Reutilize a mesma chave e conteúdo ao repetir uma requisição cuja resposta foi perdida. Não gere nova chave ao reenviar a mesma confirmação.

```json
{
  "driverId": "UUID_DO_MOTORISTA",
  "vehicleId": "UUID_DO_VEICULO",
  "date": "2026-11-24T12:00:00Z",
  "dueDate": "2026-12-01T23:59:59-03:00",
  "checker": "CONFERENTE_REAL",
  "items": [{ "palletTypeId": "UUID_DO_TIPO", "quantity": 50 }]
}
```

Envie para `POST /dispatches`. Para retorno:

```json
{
  "kind": "DRIVER",
  "counterpartyId": "UUID_DO_MOTORISTA",
  "date": "2026-11-24T15:00:00Z",
  "checker": "CONFERENTE_REAL",
  "inTransit": false,
  "allocations": [{ "obligationId": "UUID_DA_OBRIGACAO", "good": 35, "damaged": 0 }]
}
```

Envie para `POST /returns`. Transferências usam `POST /transfers`, recebimento `/transfers/:id/receive`, conferência de retorno `/returns/:id/receive` e divergência `/discrepancies/:id/resolve`. Quantidades são inteiras. Toda confirmação é transacional.

## Consultas e gestão

| Recurso                                | Endpoint                                                                    |
| -------------------------------------- | --------------------------------------------------------------------------- |
| Lista paginada                         | `GET /list/:type?page=1&limit=20&q=...`                                     |
| Pendências e alocações                 | `GET /obligations?kind=DRIVER&open=true`                                    |
| Estoque                                | `GET /stock`                                                                |
| Saldo por filial e histórico           | `GET /balances?asOf=TIMESTAMP`                                              |
| Indicadores                            | `GET /dashboard?from=TIMESTAMP&to=TIMESTAMP`                                |
| Cadastros                              | `POST /catalog/:type`, `PATCH /catalog/:type/:id`                           |
| Usuários                               | `POST /users`, `PATCH /users/:id`, `POST /users/:id/reset`                  |
| Solicitar / aprovar ajuste             | `POST /adjustments`, `POST /adjustments/:id/approve`                        |
| Solicitar / aprovar compensação        | `POST /compensations`, `POST /compensations/:id/approve`                    |
| Estorno                                | `POST /operations/:id/reverse`                                              |
| Cobranças                              | `POST /collections`, `POST /collections/:id/history`                        |
| Equipamentos                           | `POST /jacks/:id/movement`, `GET /jacks/:id/qr`                             |
| Anexos privados                        | `POST /documents/:id/attachments`, `GET /attachments/:id`                   |
| Excel: descobrir / validar / confirmar | `POST /imports/sheets`, `POST /imports/preview`, `POST /imports/:id/commit` |
| Exportar                               | `GET /reports/export?report=dispatches&format=xlsx`                         |

Uploads usam `multipart/form-data`, campo `file`. Importação recebe aba, destino, mapeamento JSON e data de corte quando aplicável. Listas e exportações restringem os registros pela filial e pelas permissões do usuário. Erros usam JSON com `statusCode` e `message`; não retornam segredos ou stack interno.


## Complementos

- GET /account/branches e POST /account/branch: unidades autorizadas e contexto da sessão.
- GET/POST /account/preferences: tema, linhas e alertas.
- POST /account/mfa/setup, /confirm e /disable; login aceita code quando MFA estiver ativo.
- POST /users/:id/mfa-reset: recuperação administrativa com justificativa.
- PATCH /operations/:kind/:id: edição autorizada, version e motivo; POST /operations/:kind/:id/cancel.
- POST /returns/:id/dispatch e /cancel. Na criação, direction distingue INBOUND/OUTBOUND; planned e inTransit representam etapas sem baixa.
- POST /stock-actions e /stock-actions/:id/approve; POST /liability-adjustments e /liability-adjustments/:id/approve.
- POST /maintenance e /maintenance/:id: agenda e tratamento com versão/checklist.
- GET /profiles/:kind/:id e /reports/catalog.
- GET /system/backup; POST /system/backup/settings, /run e /verify.

Os endpoints críticos utilizam Idempotency-Key, sessão, CSRF e autorização. O importador aceita headerRow e effectiveDate, equipamentos, histórico e saldos a devolver. O arquivo continua sujeito à seleção e ao mapeamento explícito de colunas.
