# Servidor nativo na rede interna

## Transferir a instalação preparada para outro Windows x64

Encerre o portal e o PostgreSQL integrado com Ctrl+C no terminal do servidor. Aguarde o encerramento e verifique que `.local/postgres/postmaster.pid` já desapareceu antes de compactar. Execute **node scripts/portable-archive.mjs** para criar o ZIP na pasta acima do projeto. Se preferir compactar manualmente, inclua `.env`, `.env.example`, `.local/postgres`, `.local/apisul-browser`, `storage`, `runtime`, `node_modules`, `apps` (incluindo os dois diretórios `dist` e todas as migrations), `scripts`, os manifestos da raiz. A pasta `.venv` e o PyCharm são dispensáveis. Guarde o arquivo em local de acesso restrito, pois contém o banco e as credenciais.

Extraia a pasta inteira antes de executar **node scripts/server.mjs**. Com a cópia preparada, o portal usa os executáveis locais de Node, PostgreSQL e Python. O navegador do coletor Apisul fica em `.local/apisul-browser`. A coleta ao vivo ainda exige acesso ao fornecedor. Evite operar duas cópias independentes da mesma base após a mudança.

## Computador servidor

Use um computador Windows autorizado, que permaneça ligado durante o expediente. O portal executa diretamente no Windows, sem Docker, usando Node.js 24 LTS e PostgreSQL nativo. O Python não é necessário no servidor se utilizar `node scripts/server.mjs`.

1. Em uma máquina Windows com acesso autorizado ao registro npm, execute `npm ci` e depois `npm run prepare:server`. Isso instala dependências, gera o cliente Prisma e compila frontend e API.
2. Se o servidor corporativo não puder acessar a internet, prepare o projeto em Windows da mesma arquitetura e copie a pasta preparada, incluindo `node_modules`, `apps/api/dist`, `apps/web/dist`, `apps/api/prisma`, `scripts` e as logos. Não copie `.local` com dados de testes nem a `.env` da máquina de preparação.
3. Disponibilize Node.js no PATH ou a versão portátil em `runtime/node.exe`, conforme permitido pela TI. O projeto não instala serviço do Windows nem altera o sistema operacional automaticamente.
4. Crie a configuração no destino com `node scripts/setup.mjs`, ou permita que o inicializador a crie. Ela gera credenciais aleatórias próprias para o banco local. Preserve a pasta `.local/postgres` do servidor e `storage` como dados persistentes.
5. Se a empresa fornecer PostgreSQL existente, use `DATABASE_MODE=external` e a conexão autorizada em `DATABASE_URL`. Nesse modo, o inicializador não tenta abrir outro banco.
6. Execute `node scripts/server.mjs`, `npm.cmd start` ou o `main.py` no PyCharm. No primeiro uso, o próprio terminal solicita nome e e-mail do superadministrador. Nenhuma conta universal é instalada.

O PostgreSQL incluído para execução local escuta somente em `127.0.0.1`. Os computadores clientes não acessam o banco; comunicam-se com o portal HTTP/HTTPS.

## Configuração da rede

No `.env` do servidor:

```dotenv
APP_ENV=intranet
APP_HOST=auto
APP_PORT=3000
APP_URL=
```

Com `APP_HOST=auto` e `APP_URL` vazio, o servidor prefere a interface privada da rota padrão e procura uma porta livre entre a configurada e as 30 seguintes. Sem interface LAN compatível usa loopback. Ao iniciar, o inicializador escolhe um endereço privado da máquina e o mostra no terminal. Esse endereço também é usado nos QR codes e links gerados pelo portal. Se a máquina tiver mais de uma rede ou a TI fornecer DNS fixo, defina `APP_URL` com o endereço que os clientes podem acessar.

O PostgreSQL integrado continua em `127.0.0.1` na própria máquina servidora. O endereço usado pelos navegadores é independente de `DATABASE_URL`.

O coletor Apisul está em `scripts/collect-apisul.py`. Na instalação preparada, use `runtime/python/python.exe` e o Chromium em `.local/apisul-browser` conforme o [guia do Apisul](IMPORTACAO-GPS-SSA.md). Em modo corporativo, `APISUL_SOURCE_DB` aponta para uma captura SQLite publicada em um caminho interno, como `./storage/apisul/snapshot.sqlite`. O portal inicia se a integração ainda não estiver instalada.

A coleta ao vivo do Apisul exige internet no servidor. Se a coleta falhar, a Torre e o Rastreamento avisam que o Apisul está indisponível e mostram a última captura válida. A operação local, a consulta ao Benner e o registro manual continuam disponíveis.

### Acesso pelo celular

No mesmo roteador, conecte o celular ao Wi-Fi principal e abra o endereço exibido pelo portal, incluindo `http://` e a porta. Se a página não abrir, confira se o telefone está na mesma sub-rede e se o Wi-Fi convidado ou o isolamento de clientes está ativo.

Em uma rede doméstica confiável, se o Windows classificou o adaptador do servidor como Público, execute estes comandos no PowerShell como administrador. Adapte o nome do adaptador e a porta aos usados no servidor.

```powershell
Set-NetConnectionProfile -InterfaceAlias "Ethernet" -NetworkCategory Private
New-NetFirewallRule -DisplayName "Patrus Portal LAN 3000" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 3000 -InterfaceAlias "Ethernet" -Profile Private -RemoteAddress LocalSubnet
```

Em redes administradas pela TI, solicite a liberação da porta para a sub-rede interna autorizada. Para acesso por dados móveis ou por outro roteador, use uma VPN privada aprovada. O IP privado exibido pelo portal funciona na rede local. Com Tailscale Serve, por exemplo, configure a URL HTTPS da VPN em `APP_URL` para que o login e os links usem o endereço correto. [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve)

## HTTPS no próprio servidor

Com certificado e chave fornecidos pela TI:

```dotenv
APP_ENV=production
APP_URL=https://NOME-REAL-DO-SERVIDOR:3000
TLS_CERT_PATH=C:/caminho-autorizado/fullchain.pem
TLS_KEY_PATH=C:/caminho-autorizado/privkey.pem
```

O Node passa a servir HTTPS diretamente. Os cookies tornam-se Secure. O certificado deve cobrir o nome acessado pelos clientes; mantenha a chave privada restrita à conta do servidor. O modo de produção exige URL HTTPS e segredo de sessão com pelo menos 32 caracteres.

## Operação e atualização

### Configuração e acesso

Use [o modelo de ambiente](../.env.example) para consultar variáveis e dependências. Variáveis do processo têm precedência sobre o arquivo. A administração do portal pode substituir os valores iniciais de agenda, retenção e integração. A operação SSA usa `America/Bahia`. As chaves legadas `APP_TIMEZONE`, `APISUL_INTEGRATION_MODE`, `APISUL_API_TOKEN`, `APISUL_TARGET_BRANCH` e `APISUL_TARGET_DESTINATION` podem sair do arquivo local quando a instalação for revisada. A seleção de fonte Apisul está em Operacional → Integrações. `APISUL_TIMEOUT_SECONDS` controla o tempo limite do coletor.

Para TLS em proxy autorizado, configure `APP_ENV=production`, `APP_URL` com a origem HTTPS e `APP_TRUST_PROXY` com o número de saltos confiáveis, geralmente 1. Mantenha a API em loopback quando o proxy estiver na mesma máquina. Em hosts separados, restrinja a porta do backend ao proxy. O proxy precisa sobrescrever os cabeçalhos encaminhados. Para HTTPS nativo, mantenha ambos os arquivos TLS e configure o proxy apenas se a topologia exigir. Consulte Conexão atual no painel de backup administrativo para verificar HTTPS efetivo e a política do cookie.

### Migrations e reversão

Prepare com `npm.cmd run prepare:server` e ensaie a subida com cópia restaurada em homologação. As migrations `202611270019_backup_attempts` e `202611270020_apisul_capture_origin` adicionam campos opcionais. O inicializador gera um backup antes de aplicar migrations pendentes em uma instalação já migrada. Confira espaço, acesso ao destino, utilitários e a chave antes da janela.

Para reverter a publicação operacional, retire o tráfego, verifique o backup pré-atualização em uma instância descartável e restaure uma instância separada compatível com a versão anterior. Compare totais, anexos e permissões antes de trocar a conexão. Considere lançamentos feitos desde a atualização e reconcilie-os com a equipe. Veja [backup e recuperação](BACKUP.md).

- Mantenha uma conta técnica autorizada executando o servidor; não use o computador de um operador sujeito a desligamento ou suspensão.
- Para execução ao iniciar o Windows, a TI pode cadastrar `node scripts/server.mjs` no Agendador de Tarefas, com diretório de trabalho na pasta do projeto e política de reinício. O projeto não registra tarefas sem intervenção.
- Agende `node scripts/backup.mjs` separadamente, com a mesma conta e configuração. Guarde os arquivos criptografados em destino autorizado separado da máquina principal.
- Para atualizar: faça backup e teste-o, encerre o servidor, substitua código/compilações e dependências compatíveis e execute novamente. As migrations pendentes são aplicadas no início.
- Preserve `.env`, `.local/postgres` e `storage`. Não copie dados corporativos para a máquina de desenvolvimento.
- Verifique `http(s)://SERVIDOR:PORTA/api/health`. Logs operacionais aparecem no terminal; em tarefa agendada, redirecione-os para pasta autorizada, com retenção definida pela TI.
- O sistema não requer um programa adicional nos computadores clientes. O servidor precisa de permissão de execução para Node e os binários PostgreSQL; eventuais restrições dessa política dependem da TI.
