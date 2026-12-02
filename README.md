# Patrus Portal Operacional — SSA

Aplicação web com execução nativa no Windows, sem Docker, com banco PostgreSQL persistente, interface React/TypeScript e API NestJS. Usa as duas logos fornecidas. A base operacional inicia somente com a filial **SSA — Salvador**, sem motoristas, veículos ou saldos fictícios.

## Início rápido no Windows / PyCharm

Requisito: Node.js 24 LTS. Python é utilizado apenas pelo inicializador; os cálculos e a persistência pertencem à API e ao PostgreSQL.

```powershell
preparar-servidor.cmd
iniciar-servidor.cmd
```

Na primeira preparação, o projeto cria o arquivo `.env` na raiz com segredos aleatórios e compila a aplicação. Edite esse arquivo para configurar a instalação. O inicializador abre o PostgreSQL nativo quando necessário, aplica migrations e solicita **seu próprio primeiro superadministrador** pelo terminal se ainda não houver usuários. Informe nome e e-mail corporativo reais. A senha temporária é apresentada uma vez; altere-a no primeiro login. Também é possível iniciar pelo botão Executar do `main.py` no PyCharm, ou por `npm.cmd start`.

- Portal: http://localhost:3000
- API e interface no mesmo servidor e porta: http://localhost:3000
- Swagger, somente em desenvolvimento: http://localhost:3000/api/docs
- Saúde da API: http://localhost:3000/api/health
- Banco local: `127.0.0.1:54329`; dados em `.local/postgres`, preservados ao encerrar.
- Anexos, importações e a captura local do Apisul ficam em `storage`. Os scripts do coletor fazem parte deste projeto.

Para preparar por comandos:

```powershell
npm.cmd install
npm.cmd run prepare:server
npm.cmd start
```

Para desenvolvimento com atualização automática, utilize terminais separados:

```powershell
npm.cmd run db:local
npm.cmd run db:migrate
npm.cmd run dev
```

No PowerShell, use `npm.cmd` caso a política do Windows bloqueie `npm.ps1`. O servidor nativo reutiliza o banco já iniciado. Em desenvolvimento, o padrão de escuta é `127.0.0.1`. Para um PostgreSQL corporativo existente, configure `DATABASE_MODE=external` e `DATABASE_URL`. Consulte [o modelo de ambiente](.env.example).

## Acesso na rede interna

Configure `APP_ENV=intranet`, `APP_HOST=auto` e `APP_PORT=3000` no `.env` da máquina de destino. Deixe `APP_URL=` em branco para detectar o IP da máquina ao iniciar. Se a TI fornecer um nome DNS fixo, informe a URL por esse nome. Os demais computadores acessam pelo navegador no endereço exibido no terminal. Consulte o [guia de implantação](docs/IMPLANTACAO.md).

A aplicação também oferece HTTPS nativo com certificado da TI, por `TLS_CERT_PATH` e `TLS_KEY_PATH`. Node.js portátil é aceito em `runtime/node.exe`; Python é opcional para iniciar, pois `iniciar-servidor.cmd` chama o Node diretamente.

## Primeiro uso operacional

1. Defina os domínios e as políticas no menu Configurações.
2. Cadastre as filiais e os motoristas responsáveis.
3. Em Gestão de Paletes, cadastre os tipos de paletes e confira o estoque físico inicial por ajuste aprovado.
4. Registre saídas, transferências e devoluções conferidas. Consulte os saldos por motorista e filial e o histórico das movimentações. Os registros de viagens existentes permanecem disponíveis na aba Viagens e devoluções.
5. Na filial SSA, acesse Operacional para importar a base logística com a data de referência fornecida pela origem. Consulte o [manual operacional](docs/OPERACAO.md) antes da primeira publicação.

A senha provisória nunca aparece em relatórios ou auditoria. Sessões usam cookies HttpOnly; não há credenciais nem dados operacionais no localStorage. O localStorage guarda somente a preferência de tema.

## Validação

```powershell
npm.cmd ci
npm.cmd run db:generate
npm.cmd run build
npm.cmd test
npm.cmd run test:e2e
npm.cmd audit --omit=dev
```

Cada comando de teste provisiona PostgreSQL, credenciais, porta e armazenamento descartáveis. Os testes conferem o diretório do banco antes de executar. O E2E abre uma porta local dinâmica e exige que o build esteja disponível. No Windows, o navegador padrão é Edge. Em Linux, instale Chromium pelo Playwright e defina `PLAYWRIGHT_CHANNEL=chromium`. A auditoria axe roda na suíte de navegador e as capturas ficam em `.local/ui-audit/`.

As planilhas privadas usadas nas validações históricas ficam em `.local/fixtures/benner`. Esses casos são opcionais quando as planilhas de referência não estão disponíveis. As planilhas ficam fora do controle de versão.

## Documentação

- [Arquitetura, implementação e pendências para homologação](docs/ARQUITETURA.md)
- [Persistência, importações e retenção](docs/CENTRALIZACAO-PATRUS.md)
- [Torre SSA: fontes conferidas, atualização e histórico de prazos](docs/SSA-IMPLEMENTACAO.md)
- [Manual administrativo](docs/ADMINISTRACAO.md)
- [Manual operacional](docs/OPERACAO.md)
- [API e exemplos](docs/API.md)
- [Servidor Windows e rede interna](docs/IMPLANTACAO.md)
- [Backup e recuperação](docs/BACKUP.md)

A planilha original está criptografada e não foi importada. O importador permite selecionar abas e cabeçalho, mapear colunas, validar erros e confirmar cadastros, equipamentos, saldos ou histórico detalhado. A migração real exige uma cópia desbloqueada e a conferência dos dados de implantação. Não publique o ambiente com informações corporativas antes da homologação e autorização da TI.

A revisão acrescentou devoluções nos dois sentidos, etapas de previsão/expedição/conferência, movimentações e baixas aprovadas, manutenção recorrente, leitura de QR, perfis operacionais, MFA, acesso por múltiplas filiais, preferências, relatórios especializados, histórico mapeado e agenda de backup com teste de restauração. Consulte [a validação executada](docs/VALIDACAO.md).
