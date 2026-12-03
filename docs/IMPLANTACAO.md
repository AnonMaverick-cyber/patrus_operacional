# Implantação do portal Django na intranet

1. Use um computador com Python, a base PostgreSQL do portal já provisionada e um arquivo `.env` com `DATABASE_URL` e `SESSION_SECRET` da instalação.
2. Instale as dependências no interpretador do servidor com `python -m pip install -r requirements-portal.txt`.
3. Configure `APP_HOST=auto` ou o IPv4 interno da placa de rede. Defina a porta inicial em `APP_PORT`. Execute `python main.py` e mantenha o processo em execução.
4. Abra o endereço exibido no console a partir de uma estação da rede. A rota `/api/health` confirma a conexão com o banco. Se o Windows bloquear a entrada, a TI pode autorizar TCP na porta exibida, limitada ao endereço local do servidor e à sub-rede dos colaboradores.
5. Para o banco integrado existente, o inicializador pode chamar o executável nativo `pg_ctl`. Configure `PG_BIN` com a pasta de binários da mesma versão principal do cluster. O banco escuta em loopback e permanece disponível após o encerramento do servidor web. Para banco externo, configure `DATABASE_MODE=external`.

O servidor publica HTTP. Para HTTPS, termine TLS em um proxy configurado pela TI.

### Base de uma instalação anterior

Antes de transferir a base, confira se a instalação de origem aplicou a migração `202612030001_access_requests`. Ela acrescenta a coluna `users."pendingApproval"` usada no cadastro e no login. Na instalação anterior com as dependências já preparadas, `npm run db:migrate` executa o procedimento de atualização com backup. Restaure a base atualizada conforme o [guia de backup e recuperação](BACKUP.md). Ao iniciar, o Django verifica a presença da coluna antes de aceitar conexões.
