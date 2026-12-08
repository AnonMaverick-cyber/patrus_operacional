# Torre de Controle Operacional — Patrus SSA

Complemento atual: [reservas de docas, fila de descarga, TV, ficha de volumes/rastreamento e cores dos prazos](REVISAO-OPERACIONAL-SSA.md). Migration `202611260014_ssa_dock_reservations`; controles integrados às permissões e eventos existentes.

A relação de viagens foi reformulada com datas individuais, totais da página e da consulta, status com cores/ícones, personalização lateral e modelos salvos por usuário. Consulte [Relação Operacional](RELACAO-OPERACIONAL-SSA.md) para a abrangência dos totais, exportação, regras de status e validação.

Atualização de importação e GPS por placa: veja [a correção dos arquivos de 24/25 de novembro e a configuração do coletor](IMPORTACAO-GPS-SSA.md). Inclui a migration `202611250013_import_variants`, formatos com colunas variáveis, consolidação de NFs e Visão Frota com atualização automática dos painéis.

Consulte a [revisão de pendências e cobertura](PENDENCIAS-SSA.md) para as complementações de 25/11/2026, incluindo evidências privadas, alertas, retratos detalhados, responsáveis, regras de clientes e análises de ocorrências.

## Integração no portal

O módulo utiliza o login, a sessão, os usuários e as permissões existentes. A navegação começa em `/operacional/dashboard`. API NestJS em `/api/ssa`, PostgreSQL e migrations `202611240006_ssa_base`, `202611240007_ssa_operacoes` e `202611240008_ssa_analytics`. Não há uma segunda autenticação nem um banco independente.

Os serviços de importação, consultas, prazos, rastreamento, pátio, docas, agendamentos, tratamentos, relatórios e snapshots estão em `apps/api/src/ssa`. As interfaces estão em `apps/web/src/ssa`. As informações de origem permanecem em JSONB com as posições A:BM e os índices de consulta nas migrations.

## Conferência das fontes fornecidas

Análise local integral dos arquivos, sem transmissão a serviços externos:

| Fonte | Documentos | CT-es | RPS | Volumes | Sem prazo |
|---|---:|---:|---:|---:|---:|
| base.xlsx — aba base | 8.345 | 8.140 | 205 | 58.759 | 107 |
| GESTÃO DE VIAGENS (1).xlsx — RELATÓRIO BENNER | 11.811 | 11.417 | 394 | 70.365 | 100 |

Cada fonte possui uma linha de totalização excluída. Chaves compostas e fiscais válidas são distintas em cada arquivo. Na base principal, há 4.843 documentos com filial atual SSA e 3.502 em outras filiais; todos pertencem ao escopo de entrega SSA. Filtrar pela filial atual eliminaria a antecipação das transferências.

A segunda pasta contém 14 abas, incluindo tabelas dinâmicas, relações por placa e APISUL LOG. As 17 células com erros armazenados na aba APISUL LOG não são utilizadas como posições verificadas. RELATÓRIO BENNER possui 106.308 fórmulas auxiliares; o importador utiliza somente as 65 colunas logísticas contíguas de J:BV. Fórmulas auxiliares sem resultado armazenado não impedem a leitura; erros dentro dos campos logísticos continuam impedindo a importação.

Os arquivos representam retratos diferentes. Informe a referência real de cada extração antes de publicá-los; a data de referência não é inferida do nome, das fórmulas ou da data de modificação do arquivo. O diagnóstico agregado reproduzível pode ser gerado por `node_modules/.bin/tsx.cmd scripts/analyze-ssa.ts`; o resultado fica em `.local/ssa-workbook-analysis.json`, sem nomes de clientes, documentos fiscais ou motoristas.

## Mapeamento e atualização

`import-reader.ts` reconhece cabeçalhos e contextos e os normaliza para os 65 campos originais A:BM. J/M/O/Q são os documentos fiscais de tomador/remetente/destinatário/recebedor. AY e BD preservam os motoristas dos dois contextos. Campos ausentes da nova extração são preservados; campos adicionais ficam armazenados separadamente. A identificação utiliza a chave fiscal validada de CT-e ou a composição C/E/F/G, com identidades compostas alternativas. Conflitos entre identidades são retidos para conferência.

O worker lê lotes, produz staging e inconsistências e aguarda publicação. A publicação transacional preserva versões; arquivos históricos não fazem o estado atual regredir. O modo completo marca ausentes sem presumir entrega. O hash, a referência e a modalidade identificam a reimportação. A recuperação do último lote exige justificativa e preserva a auditoria.

## Prazos e autoridade das fontes

X tem precedência sobre W; ausência de ambas significa Sem prazo. A classificação diária consulta o calendário America/Bahia, inclusive sem nova importação. A situação original permanece disponível e divergências são exibidas. A ficha apresenta o número de alterações efetivamente observadas no prazo, a referência da mudança e o recebimento no portal. Motivos não fornecidos pela origem aparecem como não informados.

O histórico é reconstruído das versões publicadas em ordem de referência, incluindo arquivos históricos recebidos posteriormente. A primeira evidência é o ponto inicial; ela não conta como mudança. Não são inventadas alterações anteriores à cobertura conhecida.

Eventos físicos pertencem ao portal. Uma importação que ainda indique aguardando descarga não apaga uma descarga local ativa. O manifesto congela os volumes previstos na chegada, e a equipe confirma o progresso. A ficha apresenta os eventos reais vinculados ao manifesto. GPS não confirma presença física nem progresso de descarga.

## Execução e homologação

Use `node scripts/server.mjs` ou `npm.cmd start`. A configuração da instalação fica no `.env` da raiz. Consulte `OPERACAO.md` e `IMPLANTACAO.md`. Credenciais não devem ser incluídas no repositório. A integração externa depende de fonte, credenciais e fluxo autorizados pela TI. Nenhuma chamada corporativa foi realizada nesta validação.

Pontos que exigem homologação operacional: agrupamento BB/BC/BD/BF/BG/BH, significado de 0/1 e percentuais Apisul, encerramento sem entrega confirmada, regras de dias úteis, capacidade das docas, parâmetros de prioridade e tempos previstos. Coordenadas e previsões para paradas intermediárias não são tratadas como posição ou ETA final de Salvador sem identificação confiável.

Os testes locais não substituem a homologação corporativa, o dimensionamento no servidor definitivo nem uma validação integral de todos os requisitos do projeto.

## Validação desta continuação

Em 25/11/2026, a compilação foi aprovada, assim como 90 testes da API e sete testes do Edge. O teste de carga permanece optativo na suíte comum e passou na execução específica com 200.000 documentos. Consulte `VALIDACAO.md` para escopo e comandos.

A tela de relatórios usa o catálogo autorizado retornado pelo backend, incluindo descargas, docas, agendamentos, tratamentos, histórico e importações. O histórico da ficha distingue a referência logística do recebimento no portal e exibe eventos físicos efetivamente registrados. As consultas de armazém e prioridades oferecem filtros por etapa física e tratamento.

Para executar o Edge sem disputar a porta e o schema padrão com outra sessão, use `$env:E2E_PORT='3124'; npm.cmd run test:e2e -- --output .local/ssa-final-e2e-3124`. Escolha uma porta local livre. O teste utiliza uma cópia estável da interface compilada. Os schemas com prefixo `patrus_e2e` destinam-se exclusivamente aos ensaios e não devem receber dados de produção.
