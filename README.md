# Portal Patrus SSA

## Executar o portal Python

Em um clone novo no Windows, abra o PowerShell na pasta do projeto e prepare o ambiente:

```powershell
py -3 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-portal.txt
```

Copie o `.env` por um canal interno seguro e configure o acesso ao PostgreSQL da instalação. Para uma mudança de servidor, restaure primeiro a base do portal e preserve a chave `SESSION_SECRET` usada no cadastro dos autenticadores. O Git distribui o código. Credenciais, contas, anexos e banco ficam na instalação.

No PyCharm, selecione o interpretador da `.venv` e execute `main.py`. Para preparar outro interpretador, use `python -m pip install -r requirements-portal.txt`. O servidor Django usa Waitress e a base PostgreSQL existente configurada em `.env`.

Com `APP_HOST=auto`, o console mostra o IPv4 da rede e a porta disponível a partir de `APP_PORT`. Compartilhe esse endereço com os colaboradores. A rota `/solicitar/` recebe pedidos de acesso e `/entrar/` abre o login. O administrador aprova pedidos na página inicial. Consulte [a implantação](docs/IMPLANTACAO.md).

Para uma instalação sem dados anteriores, crie um banco PostgreSQL vazio. Configure `DATABASE_URL` com um usuário que possa criar tabelas e defina `SESSION_SECRET` no `.env`. Gere a chave com `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Execute `.\.venv\Scripts\python.exe main.py --inicializar` uma vez para criar as tabelas, a filial e o primeiro administrador. Depois execute `main.py` normalmente. O inicializador usa Python e os arquivos SQL do repositório.

## Aplicação operacional anterior

Os módulos React/NestJS descritos abaixo pertencem à versão anterior. O portal Django implementa o fluxo de acesso e aprovação e a consulta do estoque de paletes da filial em `/estoque/`. Os demais módulos continuam em `apps/`.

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
