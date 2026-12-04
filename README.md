# Patrus Portal Operacional — SSA

Aplicação web com execução nativa no Windows, sem Docker, com banco PostgreSQL persistente, interface React/TypeScript e API NestJS. Usa as duas logos fornecidas. A base operacional inicia somente com a filial **SSA — Salvador**, sem motoristas, veículos ou saldos fictícios.

## Início rápido no Windows / PyCharm

Abra `main.py` no PyCharm e clique em **Executar**. O inicializador usa o Node.js da pasta `runtime` ou o Node.js instalado no sistema. Para uma cópia nova do GitHub, use Python 3 e Node.js 24 LTS com npm. Na primeira execução é necessário acesso às dependências pelo npm.

O Python prepara o arquivo `.env`, instala dependências quando necessário, gera o cliente do banco e compila a API e a interface. Depois inicia o PostgreSQL integrado, aplica as migrações e exibe o endereço do portal no console **Executar**. Se o projeto usa um PostgreSQL externo, o banco configurado precisa estar acessível.

Em um banco novo, informe seu nome e e-mail corporativo no próprio console do PyCharm para criar o primeiro superadministrador. A senha temporária aparece uma vez e deve ser alterada no primeiro acesso. Nas próximas execuções, o portal utiliza os dados e as compilações existentes e recompila as partes alteradas.

- Acesse a interface pelo endereço exibido no console. Com `APP_HOST=auto`, o inicializador procura um endereço da rede interna e uma porta disponível a partir de 3000.
- A API compartilha esse endereço. A rota de saúde é `/api/health` e a documentação em desenvolvimento fica em `/api/docs`.
- Banco local: `127.0.0.1:54329`; dados em `.local/postgres`, preservados ao encerrar.
- Anexos, importações e a captura local do Apisul ficam em `storage`. Os scripts do coletor fazem parte deste projeto.

Para iniciar fora do PyCharm, execute na pasta do projeto:

```powershell
python main.py
```

Para publicar por um túnel temporário, instale o `cloudflared` e configure `CLOUDFLARE_QUICK_TUNNEL=true` no `.env`. Ao executar `main.py`, o portal abre o túnel, autoriza o endereço HTTPS recebido e o exibe no console. Use esse endereço a cada execução.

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
