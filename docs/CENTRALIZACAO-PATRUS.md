# Persistência do Portal Patrus

## Auditoria inicial

O projeto usa uma instância PostgreSQL existente e Prisma com SQL parametrizado. Na inspeção do banco local, o schema `public` estava no PostgreSQL 19. Não há configuração Supabase no projeto. A API controla acesso por sessão, módulo e filial. Backups usam criptografia e o verificador restaura em ambiente descartável.

| Área | Fonte da operação | Achado |
|---|---|---|
| Torre, armazém, distribuição, TV e relatórios | `logistics_documents`, `ssa_document_facts` e tabelas operacionais | Os arquivos passam pelo importador. Indicadores e exportações consultam PostgreSQL. |
| Descargas e docas | Manifesto congelado, sessões, volumes, eventos e reservas | O progresso físico depende de conferência. O saldo aberto do Benner varia sem provar descarga física. |
| Paletes, paleteiras e cadastros | Cadastros Prisma e razões transacionais | O importador de implantação separa prévia de gravação. A planilha original criptografada ainda exige cópia autorizada desbloqueada. |
| Apisul | Retrato PostgreSQL, histórico de eventos e execuções | Coletor direto disponível. O adaptador SQLite legado é opcional. A cada captura, havia uma nova cópia integral da mesma posição. |
| Benner | Importação com staging e publicação transacional | Não há conector corporativo autorizado configurado. Ausências em lote completo precisavam de cobertura delimitada. |
| História | Lotes, versões, retratos e eventos | O mesmo conteúdo JSON podia se repetir por importação e por retrato diário. |
| Segurança e arquivos | Guarda nas rotas, armazenamento privado e backup criptografado | Existem cópias de upload e staging que exigem retenção explícita. |
| Pesquisa | Busca da filial e índice de número/viagem/placa | A busca parcial varria JSON e não normalizava acentos ou hífens. pg_trgm, unaccent e pg_stat_statements estavam disponíveis para instalação, mas desativados na instância. |

Medição inicial no PostgreSQL local: 17.533 documentos representados em 25.878 observações, 5.668 delas de ausência. As versões ocupavam 53.698.560 bytes e os retratos detalhados 12.853.248 bytes. A área de staging ocupava 185.458.688 bytes, incluindo espaço físico reservado pelo PostgreSQL. Havia nove lotes e quatro hashes de conteúdo distintos. Esses números descrevem o estado local e não servem de dimensionamento corporativo.

## Arquitetura aplicada

1. **Registro principal.** `logistics_documents` mantém a identidade de emissão, documento, série e tipo por filial de trabalho. Chaves fiscais válidas e aliases permitem conciliar variantes. `logistics_document_invoices` mantém relações individuais a NFs e séries, preservando zeros. Cadastros administrativos e de equipamentos continuam no mesmo banco. Um nome de motorista informado pela origem não é suficiente para criar ou vincular um cadastro pessoal automaticamente.
2. **Histórico.** `logistics_document_observations` guarda lote, referência, recebimento e ponteiros SHA-256 para a composição observada e os campos efetivamente recebidos. `ssa_content` guarda cada conteúdo JSON distinto uma vez. `logistics_document_versions` mantém o contrato de leitura. A ficha exibe diferenças relevantes, valores, lote, data e fonte. A consulta por período pesquisa observações publicadas, sem inferir o estado exato de períodos sem extração.
3. **Operação e retratos.** `ssa_document_facts` lê a projeção atual. Os retratos preservados retêm membros, datas e faixas de prazo em linhas pequenas e compartilham o conteúdo estável de `ssa_content`. `historical_only` e ausência excluem documentos da operação corrente. O modo incremental não retira ausentes. O completo reconcilia a carteira integral confirmada ou o intervalo explícito **de emissão**. A fila de conciliação mostra ausências e documentos operacionais sem referência recente.

`202611260017_persistence` converte as versões e retratos existentes, recompõe os vínculos de NFs e cria índices para viagem e placas normalizadas. `202611260018_operational_evidence` cria baselines, medições de descarga, fila e projeção de expedição. Os índices de documento, prazo, filial e status existentes permanecem. Busca exata usa índices disponíveis. Busca parcial exige três caracteres e fica limitada à filial e às áreas autorizadas. A verificação de consultas ativas acima de dois segundos usa o PostgreSQL sem registrar texto ou argumentos. A análise histórica de SQL lento depende de instrumentação autorizada na infraestrutura.

## Arquivos, publicação e recuperação

- XLSX e XLSM são lidos sem executar fórmulas/macros. XLS legado e CSV entram pelo backend. O importador logístico usa etapas de leitura, normalização, staging, conflitos, publicação e reconciliação. O importador de cadastros e paletes continua com seu mapeamento por aba, coluna e tipo de operação.
- Um hash idêntico retorna o lote anterior, mesmo se nome e referência mudarem. A administração pode reenviar com reprocessamento explícito para corrigir aba ou referência. Identidades repetidas com dados conflitantes ficam retidas. Um lote com erro preserva a última publicação válida.
- O worker limpa apenas arquivos privados gerenciados pelo portal e prévias expiradas. Os padrões são 3 dias para publicados (`SSA_IMPORT_PUBLISHED_DAYS`), 7 para falhas (`SSA_IMPORT_FAILED_DAYS`) e 14 para prévias pendentes (`SSA_IMPORT_PREVIEW_DAYS`). O processamento ativo permanece protegido. Ajuste esses prazos à política da empresa. Lote, hash, tamanho e erros pesquisáveis permanecem no banco. Cópias externas e originais corporativos ficam sob o controle da origem.
- Publicação, reversão e identificação de arquivos serializam por filial no PostgreSQL. A publicação em ordem atualiza o estado diretamente. Inserções históricas fora de ordem e reversões recompõem o estado com os campos fonte. Se um documento não mudou, sua referência pode avançar sem criar versão de negócio ou gravar outra cópia dos campos.
- `npm.cmd run db:migrate` e o servidor nativo fazem backup criptografado antes de aplicar migrations pendentes a um banco existente. A rotina agendada e o teste de restauração estão em [Backup e recuperação](BACKUP.md). Registre o backup antes de qualquer reparo manual em massa. A retenção preserva o último backup com teste de restauração registrado.

## Descargas, Apisul e Benner

- A primeira observação válida de uma viagem aguardando descarga em SSA congela a lista de documentos, volumes, composição e referência. Só uma mudança explícita de etapa, na mesma viagem e filial, com o mesmo volume, conta como conciliação de fonte. Ausência, diferenças de volume e outras viagens ficam visíveis separadamente. O manifesto e as confirmações físicas do portal têm sua própria autoridade. Com referência insuficiente, a estimativa fica indisponível. A projeção de expedição conserva fatos explícitos e precisa de uma fonte autorizada de cargas expedidas de SSA para cobertura completa de saídas.
- Apisul grava captura, posição atual e metadados no PostgreSQL. Apenas mudanças relevantes geram histórico. A falha mantém o último retrato publicado. O intervalo padrão permanece 30 minutos, com preferência administrativa existente. Adaptadores legados podem ler SQLite como fonte; o portal consulta PostgreSQL.
- O contrato de integração Benner é `enqueueBennerExport`. Uma exportação obtida por API, relatório autorizado ou automação aprovada entra por stream e usa o mesmo validador, deduplicação e publicação incremental. Não há conector corporativo configurado nem cobertura anual real homologada. Referências são declaradas pela origem e não inferidas pelo nome do arquivo.

## Acervo do projeto anterior

Em 26/11/2026, foi preservada uma cópia de 35 tabelas operacionais do SQLite antigo em `.local/legacy/patrus-operacao-2026-11-26T20-22-56-811Z.sqlite`. O arquivo contém 55.449 linhas dos lotes de origem, 2.928 agendamentos e 9.612 linhas em retratos operacionais. As contagens coincidiram com a origem e o `PRAGMA quick_check` passou. O acervo é uma fonte para conciliação histórica e fica separado da carteira corrente em PostgreSQL. A incorporação exige identificar a referência real de cada lote, conciliar documentos já publicados e homologar as equivalências dos agendamentos e eventos.

## Administração

A Central de Importações exibe lotes, referência, responsável, tamanho, hash, cobertura, erros e contagens. **Saúde do Sistema** exibe capacidade, contagens, diagnósticos do PostgreSQL, integrações, backups e conciliação para administradores da operação. Configure `SSA_DB_LIMIT_MB` para alertar acima de 80% da capacidade definida.

Relatórios XLSX, CSV e PDF continuam sendo produzidos sob demanda a partir dos filtros, permissões e dados do PostgreSQL.

## Arquivos principais

| Entrega | Arquivos |
|---|---|
| Migrations | `apps/api/prisma/migrations/202611260017_persistence` e `202611260018_operational_evidence` |
| Importação e formatos | `apps/api/src/ssa/import-service.ts`, `import-controller.ts`, `import-reader.ts`, `apps/api/src/import-format.ts` e `imports.ts` |
| Histórico, descargas e rastreamento | `apps/api/src/ssa/history.ts`, `queries.ts`, `unload-reconciliation.ts` e `apps/api/src/tracking.ts` |
| Administração e busca | `apps/api/src/ssa/integration-health.ts`, `search.ts`, `apps/web/src/ssa/SystemHealth.tsx`, `Imports.tsx`, `HistoryPage.tsx` e `apps/web/src/layout/GlobalSearch.tsx` |
| Backup e validação | `scripts/migrate-db.mjs`, `scripts/backup.mjs`, `apps/api/src/ssa/import.test.ts` e `tests/persistence.spec.ts` |

## Validação local

- A comparação antes e depois confirmou as mesmas contagens e os mesmos hashes para 25.878 observações e 17.788 linhas de retrato. Foram preservados 17.533 documentos e 66.911 volumes no recorte de registros ativos, operacionais e não ausentes. A migration materializou 17.362 relações atuais de notas fiscais e cinco detalhes de posições atuais.
- Após compactar as tabelas históricas, versões, retratos e conteúdo compartilhado passaram de 66,6 MB para 56,9 MB neste banco. O PostgreSQL reaproveita páginas livres do staging, e a redução do tamanho físico dessa área depende das prévias ainda em retenção e da manutenção programada.
- Os backups criptografados anterior e posterior às migrations foram restaurados em bases descartáveis com verificação dos hashes das tabelas e dos anexos.
- O ensaio de um ano usou 200.000 documentos sintéticos, 1.400.000 volumes e 365 datas distintas de emissão. A base histórica ficou fora da operação atual. A importação levou cerca de 250 s. A consulta SQL exata por documento levou 0,725 ms no `EXPLAIN (ANALYZE, BUFFERS)`. As medições representam o ambiente local.
- A planilha logística real conferida nos testes pôde ser importada em ambiente de teste. Uma aba separada de lojas da mesma pasta contém um CNPJ com dois registros divergentes, bloqueados para conciliação. Os testes não publicaram esses registros no cadastro local real.
- Entre as bases candidatas reconhecidas em Downloads, a emissão mais antiga encontrada foi 01/04/2026. A data de emissão não comprova a data da extração nem a existência de cobertura histórica diária.
- A suíte comum aprovou 135 testes de API em 16 arquivos. O cenário de carga foi aprovado separadamente. No Edge, passaram o fluxo de importação e busca, as regressões operacionais exercitadas em portas isoladas e a auditoria de 60 rotas, sem erros de API ou transbordamento horizontal no ensaio. Os relatórios ficam em `.local/persistence-e2e-*`.
