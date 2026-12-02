# Backup e recuperação

O backup inclui registros do banco, saldos, razão de movimentos, auditoria, anexos privados e configuração necessária para recuperação. Inclui os arquivos de importação SSA ainda retidos e a captura configurada em `storage/apisul/snapshot.sqlite`. É comprimido e criptografado com AES-256-GCM. A chave de 32 bytes em base64 fica em `BACKUP_ENCRYPTION_KEY`, gerada na preparação. Guarde uma cópia dessa chave em cofre corporativo separado. Sem ela o arquivo não pode ser restaurado.

## Configuração

Defina no servidor:

```dotenv
BACKUP_DIRECTORY=C:/DESTINO-AUTORIZADO/PatrusBackups
BACKUP_RETENTION_DAYS=30
PG_BIN=C:/CAMINHO-AUTORIZADO/PostgreSQL/bin
```

Use um destino autorizado separado do disco principal, com acesso restrito à conta técnica. O padrão `.local/backups` serve para desenvolvimento, não representa uma cópia fora do servidor. `PG_BIN` deve conter `pg_dump` e `pg_restore` compatíveis com a versão do PostgreSQL. A distribuição nativa incluída para iniciar o banco local não contém necessariamente esses utilitários.

Em produção, a exportação exige `pg_dump`; não utiliza um mecanismo substituto silenciosamente. Em desenvolvimento, se o executável estiver ausente, há um modo de exportação lógica local que inclui as migrations e os registros de cada tabela. Esse modo foi disponibilizado para testar a recuperação da aplicação sem instalar ferramentas adicionais no Windows. A restauração lógica local só é permitida em desenvolvimento e destina-se ao schema gerenciado pelas migrations deste projeto.

## Executar e verificar

```powershell
node scripts/backup.mjs
node scripts/verify-backup.mjs "CAMINHO-DO-ARQUIVO.pbackup"
```

O primeiro comando bloqueia escritas durante a leitura do banco e a cópia dos anexos. Execute em horário de baixa operação, com permissões do banco apropriadas. O comando recusa uma segunda leitura concorrente do mesmo banco e encerra a tentativa se um bloqueio já existente impedir a leitura por mais de cinco segundos. A captura Apisul é copiada pela própria engine SQLite, incluindo alterações confirmadas ainda presentes no WAL.

O segundo comando autentica a criptografia **antes** de extrair, cria um banco temporário com nome exclusivo `patrus_restore_check_*`, restaura os dados, compara contagens e hashes dos saldos e obrigações e verifica o conteúdo de cada anexo. Depois remove o banco de teste e a pasta temporária. A conta usada para esse teste precisa poder criar e remover o banco temporário.

Somente uma verificação bem-sucedida gera `.pbackup.verified.json` com data, totais e hashes. A existência do arquivo `.pbackup` sozinha não comprova capacidade de restauração. Para consultar falhas, verifique o código de saída e o log do comando. Não apague o último backup validado antes de confirmar um mais recente.

## Automatizar no Windows

A TI pode criar uma tarefa no Agendador de Tarefas que execute `node scripts/backup.mjs`, com diretório de trabalho na pasta do projeto e os mesmos caminhos de configuração da conta técnica. Agende também `verify-backup.mjs` em ambiente de recuperação autorizado e monitore o código de saída. Nenhuma tarefa ou serviço é instalado automaticamente pelo projeto.

A retenção remove somente arquivos deste sistema que seguem o padrão `patrus-*.pbackup` no diretório configurado e ultrapassaram o número de dias. Defina RPO, RTO, alertas, permissões e periodicidade com a TI.

## Recuperação de incidente

1. Separe o backup validado mais recente, sua chave e a versão correspondente do código.
2. Prepare um servidor isolado, com Node.js, PostgreSQL e espaço para documentos.
3. Execute primeiro o teste de restauração. Preserve o relatório gerado.
4. A restauração de produção deve ser conduzida pela TI em um banco **novo**, com `pg_restore`, sem apontar para o banco original. Restaure também os anexos e a configuração do arquivo autenticado, respeitando as permissões de acesso.
5. Compare contagens e hashes, valide amostras de documentos, credenciais, saldos e anexos e revogue as sessões antigas antes de reabrir o acesso.
6. Altere a configuração de conexão para o novo banco somente após validação operacional. Guarde a cópia anterior para investigação e reversão.

O utilitário fornecido automatiza a verificação em banco descartável. Ele não substitui a decisão administrativa de promover um banco restaurado como base oficial e não sobrescreve automaticamente o banco da filial.

## Agenda integrada

A agenda registra a data de Salvador e até três tentativas por dia, com intervalo mínimo de dez minutos após a última falha. O sucesso exige saída bem-sucedida e arquivo presente. A verificação exige o relatório da restauração. Registros em execução há duas horas ficam elegíveis para recuperação quando há uma nova tentativa. A tela mostra última tentativa, último sucesso, idade da cópia, verificação e falha com orientação de triagem. A TI deve confirmar destino separado, monitoramento e RPO/RTO em homologação.

Em Configurações, o superadministrador pode ativar a agenda diária, definir horário America/Bahia, destino e retenção. A agenda exige servidor ligado. Executar backup agora e Testar restauração iniciam tarefas acompanhadas pela tela. Falhas ficam registradas e não são apresentadas como sucesso. Configure monitoramento externo pela TI para detectar também servidor desligado.

A verificação atual compara, além das contagens e saldos, hashes de todas as tabelas, incluindo as que possuem chave composta, e conteúdo dos anexos. O teste local utiliza banco temporário exclusivo e preserva o banco operacional.
