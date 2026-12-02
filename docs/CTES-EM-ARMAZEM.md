# CT-es em armazém — diagnóstico e entrega incremental

## Fontes e escopo

Referência lida em 28/11/2026. As seis abas em escopo foram examinadas sem execução de VBA. A aba Base de Dados tem intervalo A1:CI2, com 15 fórmulas e uma única linha abaixo do cabeçalho. Geral e Geral (2) são apresentações. Os totais das tabelas dinâmicas não servem de amostra atual. Para conferir o leitor operacional foi usado o relatório base_entrega (1).xlsx.

## Matriz funcional

| Origem e requisito | Recurso existente | Diagnóstico, implementação e efeito |
|---|---|---|
| Base de Dados, identificação e publicação | import-reader, import-layout, import-service, logistics_documents, data_import_staging, logistics_document_versions | Reutilizados. Chave fiscal com dígito verificador ou composição emissor, número, série e tipo. O leitor distingue CT-e e RPS. Outros tipos ainda exigem definição da identidade. Ausência de status passa a ser pesquisável. Mudança de cabeçalho e divergência de total continuam bloqueantes. |
| Totais e NFs | import-invoices, campos AF/AG/AH/AI e invoiceLines | Consolidação existente para o relatório detalhado por NF. A distribuição soma no nível do documento, sem junção a ocorrências ou notas. Campo financeiro faltante torna o total do grupo incompleto. |
| 15 fórmulas, datas e viagem | facts, deadline-history, GET documents/:id | Corrigida distinção entre idade, atraso efetivo e desvio da entrega perante W e X. Início usa AZ. Datas locais, ausentes e virada do ano cobertos. |
| Cli Agendados | ssa_customer_procedures, POST /api/ssa/imports/customers | Prévia e confirmação existentes aceitam XLSM. Seis campos literais em agenda_source. CNPJ do destinatário em O. Obrigatoriedade explícita pode ser ajustada pelo cadastro interno. Confirmação depende de ssa_appointments. Seis linhas da referência têm CNPJ e campo de nome vazio. |
| Base-Veic x Cnpj Priori | system_settings, cadastro supervisionado de regras, facts | Importação complementar lê as placas e as classificações por CNPJ quando a aba está presente. Conferência antes de gravar. Duas placas fora do padrão nas linhas 47 e 59 ficam fora do vínculo e aparecem na prévia. Placa desconhecida fica sem base. O cruzamento de carga usa destinatário, recebedor e remetente, nesta ordem. Regras manuais têm precedência sobre o catálogo importado. |
| Operação, canal, urgência | GET/PATCH /api/ssa/settings/customer-rules | Campos separados por filial e papel. B2B/B2C depende de cadastro explícito. O cadastro em banco reflete nas consultas sem republicar documentos. Prioridade de prazo continua independente. |
| atraso ope | occurrence-source, ssa_occurrence_sources, ssa_occurrence_source_rows, ssa_treatments | As 33 colunas são persistidas por lote com hash, usuário e horário. O relatório contém 144 pendências com conclusão e uma linha totalizadora. A consulta paginada aceita filtros de conclusão, atraso, responsável e previsão. A ficha só associa uma linha quando tipo, emissor, número e NF identificam um único documento. As tratativas internas são independentes. |
| Geral e Geral (2) | Torre, dashboard, Documents, OperationalTable, reporting | Reuso dos componentes, busca e paginação no servidor. Novos filtros por participante, destino, transporte e classificação. Novas informações na ficha. Configuração integral de colunas, colunas financeiras em todos os relatórios, multifiltros e totais clicáveis em toda a Torre ainda não homologados. |
| Viagens, transferências, distribuição | queries, workspaces, ssa_manifest e módulo de paletes | Redistribuição agendada entra na população e no detalhamento. Totais separados de mercadoria, frete e tributos restritos aos perfis financeiros usados na ficha. Prestação de contas e paletes seguem no módulo existente. |
| Descarga e permanência | yard, unload-reconciliation, ssa_unloading e ssa_discrepancies | O projeto registra eventos locais e divergências. Fonte externa de leitura individual por volume e permanência física após liberação não foram validadas. A filial declarada e o tempo desde emissão não comprovam presença física. |
| Histórico, relatórios e alertas | history, alerts, reporting, scheduler | Existem versões por importação, filtros por filial, relatórios e políticas de alertas. Faltam cobertura integral dos novos indicadores, histórico da regra aplicada por documento e todas as faixas configuráveis de permanência. |
| Autorização, auditoria e desempenho | towerAccess, administrador de cadastros, auditoria, PostgreSQL | A Torre existente restringe o acesso a SSA. Consultas parametrizadas e controles por papel preservados. Ampliação para outras filiais exige adaptar autorização e escopo do importador. Nenhum índice novo. Não foi realizada homologação completa de permissões, custos de todos os planos SQL ou cobertura responsiva de todos os módulos. |

## Uso

Em Clientes (Calamo / Boticário), selecione o XLSM em Importar cadastros e relatórios auxiliares e confira os totais e avisos antes da confirmação. O portal grava os dados auxiliares uma vez e reutiliza o cadastro nas importações operacionais seguintes. Cadastros com confirmação não executam agendamentos de entrega. Em Configurações, as regras de clientes permitem especificar tipo de carga, canal, base por placa ou operação. Em Documentos, abra os filtros de participante e transporte ou acesse a aba Prazos de uma ficha. Em Distribuição, perfis autorizados veem os valores por agrupamento.

## Medidas

A leitura e validação de base_entrega (1).xlsx produziu 11.845 linhas válidas e 11.845 identidades compostas distintas em 1,37 s. Benchmark local do leitor CSV, com 65 colunas e identificadores únicos, em uma execução por volume:

| Linhas | Tempo |
|---:|---:|
| 10.000 | 0,223 s |
| 50.000 | 1,053 s |
| 100.000 | 1,932 s |
| 500.000 | 11,190 s |

As medidas terminam na validação das linhas. Publicação em PostgreSQL, exportação e consultas sob concorrência precisam de medições próprias. Sem série anterior comparável para afirmar ganho percentual.

## Alterações e reversão

Backend em apps/api/src/ssa: import-reader.ts, deadlines.ts, deadline-history.ts, queries.ts, customer-rules.ts, workspaces.ts, controller.ts e import-controller.ts. Interface em apps/web/src/ssa: Insights.tsx, CustomerPriorityRules.tsx e Workspaces.tsx. Regressões em import.test.ts, deadline-history.test.ts, completion.test.ts e workspaces.test.ts. Migração 202611280022_customer_agenda adiciona uma coluna JSONB opcional ao cadastro de clientes. Novas configurações ficam em system_settings. O armazenamento dos documentos continua em logistics_documents.

A migração é aditiva. Para recuar a aplicação, use os binários anteriores e preserve a coluna opcional e os dados nela. Cadastros e regras alterados exigem revisão específica antes de recuar a versão que os interpreta. Para recuperação integral, restaure o backup anterior à migração em instância separada, valide e reconcilie operações registradas desde o backup antes de trocar o banco. Procedimento detalhado em BACKUP.md.

A migração 202611280023_occurrence_sources cria as tabelas de origem e linhas de pendências, com chaves estrangeiras para filial e usuário, unicidade por filial e hash e chave por origem e linha. A API GET /api/ssa/occurrences/source usa paginação e autorização da Torre. O módulo occurrence-source.ts fornece também o cruzamento da ficha. A seção OccurrenceSummary.tsx mostra os registros recebidos e a referência de recebimento. O XLSM foi importado duas vezes em banco de testes para conferir a idempotência. A posição de CT-es em uso não foi sobrescrita pelo arquivo de referência.

## Verificação de implantação

As duas migrações foram aplicadas no PostgreSQL local após backup criptografado com restauração conferida. O teste integral da API passou em 17 arquivos com 154 casos aprovados e dois ignorados. Três testes de navegador passaram usando banco isolado, incluindo o fluxo de confirmação do XLSM real, a importação operacional e a regra de sexta-feira. O teste da consulta documental também validou o filtro de volumes, a ordenação e a alternância entre tabela resumida e detalhada.

A consulta de documentos ganhou totais do recorte, ordenação no servidor e filtros para emissão, entrega, chegada, peso e volumes. A API da rede respondeu HTTP 200. O último build contém todas as alterações. A última reinicialização automática após o ajuste da consulta documental foi bloqueada; essa revisão do backend entra em uso na próxima inicialização normal do portal. Os cadastros do arquivo de referência foram publicados somente nos bancos isolados da validação.
