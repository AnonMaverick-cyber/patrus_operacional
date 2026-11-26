# Servidor nativo na rede interna

## Computador servidor

Use um computador Windows autorizado, que permaneça ligado durante o expediente. O portal executa diretamente no Windows, sem Docker, usando Node.js 24 LTS e PostgreSQL nativo. O Python não é necessário no servidor se utilizar `iniciar-servidor.cmd`.

1. Em uma máquina Windows com acesso autorizado ao registro npm, execute `preparar-servidor.cmd`. Isso instala dependências, gera o cliente Prisma e compila frontend e API.
2. Se o servidor corporativo não puder acessar a internet, prepare o projeto em Windows da mesma arquitetura e copie a pasta preparada, incluindo `node_modules`, `apps/api/dist`, `apps/web/dist`, `apps/api/prisma`, `scripts` e as logos. Não copie `.local` com dados de testes nem a `.env` da máquina de preparação.
3. Disponibilize Node.js no PATH ou a versão portátil em `runtime/node.exe`, conforme permitido pela TI. O projeto não instala serviço do Windows nem altera o sistema operacional automaticamente.
4. Crie a configuração no destino com `node scripts/setup.mjs`, ou permita que o inicializador a crie. Ela gera credenciais aleatórias próprias para o banco local. Preserve a pasta `.local/postgres` do servidor e `storage` como dados persistentes.
5. Se a empresa fornecer PostgreSQL existente, use `DATABASE_MODE=external` e a conexão autorizada em `DATABASE_URL`. Nesse modo, o inicializador não tenta abrir outro banco.
6. Execute `iniciar-servidor.cmd`, `npm.cmd start` ou o `main.py` no PyCharm. No primeiro uso, o próprio terminal solicita nome e e-mail do superadministrador. Nenhuma conta universal é instalada.

O PostgreSQL incluído para execução local escuta somente em `127.0.0.1`. Os computadores clientes não acessam o banco; comunicam-se com o portal HTTP/HTTPS.

## Configuração da rede

No `.env` do servidor:

```dotenv
APP_ENV=intranet
APP_HOST=0.0.0.0
APP_PORT=3000
APP_URL=
```

Com `APP_URL` vazio, o inicializador escolhe um endereço privado da máquina e o mostra no terminal. Esse endereço também é usado nos QR codes e links gerados pelo portal. Se a máquina tiver mais de uma rede ou a TI fornecer DNS fixo, defina `APP_URL` com o endereço que os clientes podem acessar.

O PostgreSQL integrado continua em `127.0.0.1` na própria máquina servidora. O endereço usado pelos navegadores é independente de `DATABASE_URL`.

O coletor Apisul está em `scripts/collect-apisul.py`. Prepare o `.venv` do projeto e instale o Chromium em `.local/apisul-browser` conforme o [guia do Apisul](IMPORTACAO-GPS-SSA.md). Em modo corporativo, `APISUL_SOURCE_DB` aponta para uma captura SQLite publicada em um caminho interno, como `./storage/apisul/snapshot.sqlite`. O portal inicia se a integração ainda não estiver instalada.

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

- Mantenha uma conta técnica autorizada executando o servidor; não use o computador de um operador sujeito a desligamento ou suspensão.
- Para execução ao iniciar o Windows, a TI pode cadastrar `iniciar-servidor.cmd` no Agendador de Tarefas, com diretório de trabalho na pasta do projeto e política de reinício. O projeto não registra tarefas sem intervenção.
- Agende `node scripts/backup.mjs` separadamente, com a mesma conta e configuração. Guarde os arquivos criptografados em destino autorizado separado da máquina principal.
- Para atualizar: faça backup e teste-o, encerre o servidor, substitua código/compilações e dependências compatíveis e execute novamente. As migrations pendentes são aplicadas no início.
- Preserve `.env`, `.local/postgres` e `storage`. Não copie dados corporativos para a máquina de desenvolvimento.
- Verifique `http(s)://SERVIDOR:PORTA/api/health`. Logs operacionais aparecem no terminal; em tarefa agendada, redirecione-os para pasta autorizada, com retenção definida pela TI.
- O sistema não requer um programa adicional nos computadores clientes. O servidor precisa de permissão de execução para Node e os binários PostgreSQL; eventuais restrições dessa política dependem da TI.
