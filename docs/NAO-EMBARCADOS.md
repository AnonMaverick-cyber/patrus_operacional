# Não Embarcados · operação e implantação

## Implantação do upload manual

1. Na máquina autorizada, obtenha pelo Git a revisão homologada da branch feature/benner-nao-embarcados-auditoria. Preserve o .env, certificados e armazenamento locais. O exemplo de ambiente do portal está em .env.example.
2. Na raiz do projeto execute npm.cmd ci e npm.cmd run db:generate. Para o banco local do portal, use npm.cmd run db:local. Para o PostgreSQL corporativo use a configuração de conexão fornecida pela TI.
3. Execute npm.cmd run db:migrate. O migrador do portal gera backup criptografado antes de atualizar um banco existente. Confira o sucesso antes de reiniciar o serviço.
4. Execute npm.cmd run build. Inicie pelo procedimento existente (node scripts/server.mjs). A consulta requer acesso operacional da filial SSA. O envio e a publicação requerem a permissão de importação.
5. Em **Operacional → Tratamento de Não Embarcados → Importações**, abra **Importar Não Embarcados** e escolha o XLSX com a aba Consulta. Confira as quantidades, as colunas reconhecidas e os erros da prévia. Informe os filtros, filial e período que definem a cobertura. Use uma descrição estável para exportações comparáveis.
6. Publique e selecione **Não Embarcados** na mesma página. Confira documentos, volumes, filtros e agrupamentos. Clique no número de um documento para abrir os campos, o vínculo com o Resumo e as tratativas. Para registrar uma ação é necessária a permissão de edição.
7. Para corrigir dados, ajuste a origem autorizada, exporte novamente e valide uma nova prévia. As versões anteriores ficam no PostgreSQL. Enviar os mesmos bytes novamente reutiliza o lote. Uma consulta parcial pode ser inspecionada na prévia; publique somente quando os filtros e a cobertura corresponderem à consulta vigente. O programa compara a cobertura declarada. O XLSX estático não comprova quais filtros foram usados no Benner.

## Organização da fila por remetente

Na aba Não Embarcados, o painel «Organizar documentos» agrupa a consulta por remetente, tomador, destinatário, destino, rota, tipo de documento ou status do Benner. Os grupos mostram documentos e volumes, permitem busca por nome e ordenação por quantidade ou nome. A seleção filtra a lista na própria página; «Todos os grupos» remove essa seleção. Os filtros e a paginação são aplicados no servidor. Nomes comerciais são exibidos somente aos perfis já autorizados.

A fonte informa nomes de remetentes, mas não uma categoria comercial de remetente. O portal não deduz essa classificação. «Tipo de documento» distingue CT-e, RPS e os demais valores realmente importados.

O botão Importar planilha permanece no cabeçalho. Auditoria, localização e histórico mantêm suas consultas, com filtros recolhidos. Clique no documento para registrar situação e observação no pop-up; a autoria continua vinculada ao login, e o histórico fica abaixo do formulário.

## Campos das fontes

O Resumo de Entregas tem um layout de referência de 65 colunas. Não Embarcados tem 27. Os dados da nova fonte ficam em tabelas próprias no mesmo PostgreSQL. Isso permite comparar documentos exportados em horários diferentes.

| Informação | Não Embarcados | Resumo de Entregas |
|---|---|---|
| Identificação | Origem, tipo, série, número | Filial de emissão C, número E, série F, tipo G; chave de acesso BK quando válida |
| Prazo | Previsão Entrega, Dias Atraso, TPD | Previsões original W e atual X, entrega Y, prazo realizado AT. Equivalência entre os cálculos de atraso depende de homologação |
| Movimentação | Data de Movimentação, Ultima Transferencia, Data Baixa Ocorrência, Última Ocorrência | Ocorrência operacional AL, data AM, responsável AN e observação AP. AM representa data de ocorrência; seu significado difere da baixa |
| Roteirização | Rota operacional e Rota Etiqueta | Região BA e linha BF. Equivalências exigem confirmação operacional |
| Transporte | Sem identificador de viagem, motorista ou carreta no layout | Número de viagem AW, viagem atual BB, placa AX, motorista AY/BD, puxador BC, veículos BG/BH, início efetivo AZ e chegada do rastreador BE |
| Carga | Volumes, Peso, Valor Frete, Valor Total, Notas Fiscais e partes | Volumes AI, peso AG, frete AA, valor NF AF, número NF AJ, partes e seus identificadores. O significado de Valor Total frente a AF requer validação |

Os campos que devem permanecer independentes são TPD, data da última transferência, data da última movimentação, baixa da ocorrência e as duas rotas. Preserve também os prazos, valores e dias de atraso por fonte. A unidade do peso e a definição do TPD aguardam confirmação. Manifesto oficial, embarque físico, viagem anterior e histórico de ocorrências não podem ser deduzidos dessa planilha. Registros operacionais do pátio no portal têm origem própria.

## Conferência local das três referências

| Referência | Conteúdo observado | Uso no módulo |
|---|---|---|
| nao_embarcados.xlsx | Consulta, 27 colunas, 61 documentos e 66 volumes | Alimenta a fila por upload. As duas linhas finais servem à conferência. |
| base 2.xlsx | 65 colunas, 16.025 documentos | Complementa o documento a partir do importador operacional existente. |
| DOCS NÃO EMBARCADOS BASE 3.xlsx | 9 abas. BASE DE DADOS reúne as 27 colunas e seis auxiliares. OBS RPS inclui RESPONSAVEL e Planilha2 inclui SITUAÇÃO. | Referência de trabalho para o acompanhamento manual e a consulta de usuários da origem. |

Entre as duas exportações, três dos 61 documentos coincidem por número, série e tipo. Nesses três casos, as siglas de origem SEI, FEC e BRA correspondem às filiais por extenso no Resumo. O cruzamento automático também exige a origem equivalente e uma única identidade interna. A origem aceita uma sigla isolada de três letras ou o formato explícito do Benner «Nome - SIGLA», com a sigla no final; outros formatos continuam dependendo do cadastro de filiais. Isso não cria filiais nem altera permissões. A migration 202612050004_unshipped_source_branch_codes aplica essa comparação às fontes atuais e históricas. Os 58 documentos restantes continuam na fila e podem aparecer em versões históricas futuras. Uma identidade repetida em várias versões conta uma vez. Duas identidades distintas exigem validação. A tela apresenta a data de referência da versão que originou a correspondência.

Na Base 2, BL e BM estão preenchidos em 16.025 registros, AW em 14.210 e BB em 11.473. Ocorrência operacional AL e responsável AN estão preenchidos em 1.888. BI, AQ, Y e Z estão vazios nesta exportação. Os dois campos Motorista ficam associados às posições AY e BD. O vínculo específico do segundo motorista com o puxador depende de homologação.

Na Base 3, DATA ATUAL usa a data da consulta. DIAS EM ABERTO SSA usa a distância em dias até Data de Movimentação e DIAS EM ABERTO DOC usa Data Emissão. A primeira medida não comprova permanência física em Salvador. O portal informa os dias desde a movimentação e desde a emissão e registra separadamente a primeira e a última observação na lista. As colunas manuais Ultimo usuario alterou e Ultimo usuario incluiu procuram pelo número em BASE RPS. Nesse layout específico, os retornos ficam em BI e BK. Na Base 2 padrão, os campos correspondentes ficam em BL e BM. PEDIDO consulta Numero Pedido na aba PEDIDO. O layout padrão de 65 colunas não contém esse campo. Não há vínculo homologado para preencher pedido automaticamente.

## Validação da amostra anterior de 137 documentos

137 documentos, 161 volumes, peso 910,531, frete 4.913,11 e valor total 113.125,21 reconciliados. A soma de Dias Atraso é 2. O totalizador de TPD e o rodapé de média ficam fora da soma. O arquivo usa o calendário Excel 1900. Os horários sem fuso são tratados como horários locais de America/Bahia; o serial original também permanece no registro bruto.

| Critério | Ocorrências na amostra |
|---|---:|
| Ocorrência informativa Mercadoria Embarcada | 88 |
| AUD002 · Sem última ocorrência informada | 34 |
| AUD003 · Zero volumes | 8 |
| AUD004 · Sem previsão | 8 |
| AUD005 · Atraso positivo informado | 2 |
| AUD006 · Rota a definir | 13 |
| AUD007 · Rota vazia | 9 |
| AUD008 · Destino vazio | 1 |
| AUD009 · Sem data de baixa informada | 137 |
| AUD010 · Sem data da última transferência | 122 |
| AUD011 · Transferência anterior à emissão | 1 |

AUD009 mede disponibilidade do campo e não recebe tratativa individual. Uma mesma linha pode satisfazer vários critérios. Uma tratativa registra a decisão do usuário e conserva o valor importado.

## API e armazenamento

- POST /api/ssa/imports/unshipped/preview recebe multipart com o campo file. Tamanho máximo de 16 MB compactados.
- POST /api/ssa/imports/unshipped/:id/publish recebe coverage e publica uma prévia válida.
- GET /api/ssa/imports/unshipped/current aceita q, rule e page. A resposta contém totais e agrupamentos da consulta filtrada.
- GET /api/ssa/imports/unshipped/:id/rows/:line consulta os campos permitidos, o histórico e o vínculo com o Resumo.
- POST /api/ssa/imports/unshipped/:id/rows/:line/actions registra rule, state e note sob a identidade autenticada.

As migrations 202612040001_unshipped e 202612040002_unshipped_history criam tabelas de lotes, registros, diferenças e ações. A publicação ocorre em transação, com bloqueio por filial. A interface identifica novidades, alterações e ausências em relação à publicação anterior. O horário de publicação marca a observação do portal. O horário do evento permanece no campo correspondente do Benner.

## Diagnóstico e homologação

Execute node scripts/test-runner.mjs api unshipped.test.ts na raiz para testar com XLSX sintético e PostgreSQL descartável. A amostra corporativa fica fora do repositório. Se houver divergência nos totais, confira as linhas indicadas, os campos decimais, o rodapé e o arquivo escolhido. Se o lote não aparecer, verifique a filial, a publicação e as permissões. Um arquivo aceito na prévia ainda não foi publicado.

Não foi localizado neste checkout um extrator Benner Sync com navegação ou calibração para esta consulta. Esta versão usa upload manual. A TI deverá confirmar o procedimento de extração, a identidade de base_naoembarcados, filtros, cobertura, recepção completa e política de armazenamento antes de ativar uma sincronização periódica. A calibração existente de outros sistemas não é usada. Esta versão não instala um agendador corporativo.

## Recebimento de uma exportação já concluída

O receptor local opcional usa a mesma API autenticada do upload manual. Ele não controla o Benner. Copie docs/benner-profiles.example.json para .local/benner-profiles.json. Os perfis começam desabilitados. Para homologar Não Embarcados, configure o endereço de loopback e porta do portal, pasta absoluta, nome local do XLSX e cobertura. Preencha os metadados documentais de navegação, filtros e calibração apenas após confirmação. Somente o importador unshipped é suportado por este receptor.

O produtor autorizado deve fechar o XLSX e publicar por último um arquivo vizinho chamado NOME.xlsx.ready.json com os campos bytes, sha256 e coverage. A cobertura deve coincidir exatamente com a configuração. O receptor verifica o tamanho e o hash antes do upload. Configure BENNER_RECEIVER_USER e BENNER_RECEIVER_PASSWORD no ambiente protegido de uma conta autorizada. Uma conta que exija MFA interativo deve usar o fluxo manual; o receptor não contorna MFA.

Use node scripts/receive-benner.mjs .local/benner-profiles.json para uma leitura, ou acrescente --watch para repetir no intervalo do perfil. O padrão sugerido é 30 minutos. Com publish desativado, o receptor valida e registra a prévia. Durante a homologação, confira o relatório reenviando o mesmo arquivo pela interface. Depois de aprovada a origem e a cobertura, publish pode ser habilitado na máquina autorizada. Repetir os mesmos bytes preserva o lote. A configuração em .local fica fora do Git.

Administradores também podem cadastrar nomes alternativos de coluna em Importações, em **Mapear cabeçalho alternativo**. O portal registra o autor da configuração e aplica o mapeamento ao revalidar o arquivo. A API oferece GET e POST /api/ssa/imports/unshipped/mapping. Alterações de presença, preenchimento e tipos das colunas aparecem na prévia seguinte.

O teste de ponta a ponta usa o navegador, conta de teste, arquivo sintético e uma instância descartável do PostgreSQL. Execute node scripts/test-runner.mjs e2e tests/unshipped.spec.ts para testar a prévia, publicação, detalhe em largura móvel e recepção autenticada de um arquivo concluído.

## Gestão da fila e evidências

Use **Não Embarcados** para pesquisar e abrir um documento. Em **Tratativas**, selecione documentos para registrar uma providência em lote. O servidor grava o usuário autenticado e aplica a seleção em uma transação. O encaminhamento da próxima ação é opcional. A localização, a resolução e a reabertura são decisões por documento. Situação e observação aparecem no topo do painel. O histórico logo abaixo identifica autor e horário. O cadastro de motivos, locais e limites fica em **Importações → Motivos, locais e prioridade da fila**, disponível à administração.

Em **Localização**, a filial e a viagem são referências sistêmicas. Para registrar uma busca, informe resultado, local, quantidade e evidência. Um leitor em modo teclado pode preencher um código por linha. Quando informados, os códigos devem ser distintos e a quantidade deve coincidir com a conferência. A quantidade esperada e a faltante ficam registradas no momento da busca. Uma nota posterior preserva a última conferência. As leituras da descarga existentes identificam a viagem e não contêm chave individual de documento. A conferência manual é necessária para atribuir volumes a um documento. Evidências em PDF, PNG ou JPEG usam o armazenamento existente do portal, a verificação de integridade e as permissões de edição da filial.

**Auditoria** permite pesquisar o usuário de alteração, o responsável pela ocorrência, a classificação, o documento, a filial, a data e as viagens. Os dados da Base 2 aparecem com a sua data de referência. A diferença de status, previsão, volumes ou filial atual pede conferência. A confirmação de uma divergência ou de responsabilidade exige supervisão, motivo e referência de evidência. A ocorrência de cliente “Mercadoria Embarcada” permanece disponível para leitura. Somente uma ação explícita com justificativa e evidência pode encerrar a tratativa.

**Histórico e Resolvidos** inclui ausências, reincidências e encerramentos. Ausência é observada entre publicações compatíveis. Reincidência exige reaparecimento após uma ausência. A equipe pode concluir a investigação de um documento ausente. O histórico da tratativa e da localização sobrevive a novas importações. A publicação de uma base não executa resolução automática.

**Visão Geral** oferece totais e agrupamentos por documento ou volume. A fila considera a prioridade registrada e a quantidade de critérios aplicáveis, incluindo atraso, prazo atualizado, tempo na lista, ausência de movimentação, busca sem localização, volume faltante, ocorrência de falta, retorno à lista e prazo interno vencido. O critério de valor só é aplicado para perfis com visibilidade financeira e limite configurado. Os limites iniciais são parâmetros locais para homologação.

## Entrega técnica

- A migration `202612050001_unshipped_assignee` acrescenta o responsável registrado na ação. `202612050002_unshipped_operations` acrescenta o contexto da investigação, índices de identidade, as views `ssa_unshipped_matches` e `ssa_unshipped_cases` e o vínculo de evidências. Os relatórios antigos permanecem como registros das importações originais.
- `GET /api/ssa/imports/unshipped/cases` consulta as filas paginadas, os indicadores e a cobertura do cruzamento. Aceita aba, página, indicador e filtros. `GET /api/ssa/imports/unshipped/team` consulta os destinatários de encaminhamento da filial.
- `GET|POST /api/ssa/imports/unshipped/policy` consulta ou configura motivos, locais e critérios. `POST /api/ssa/imports/unshipped/:id/bulk` registra uma providência em lote. O vínculo de evidência usa a API existente `/api/ssa/evidence`, com `kind=unshipped`.
- O servidor separa as ações manuais, as observações da importação e o log administrativo. As informações financeiras, comerciais e de autoria da Base 2 seguem a projeção autorizada pelo servidor.
- Para homologar, publique uma exportação com escopo conhecido, confira uma correspondência ativa, uma ausência e uma busca parcial, e repita com outra exportação compatível. Valide a fila com os filtros e o cadastro de filiais corporativos antes de ativar o receptor automático.

### Antiguidade e ordem da fila

A fila e as listas de acompanhamento ordenam pela emissão crescente no backend, antes da paginação e dos critérios secundários de prioridade. No histórico, documentos presentes precedem os ausentes. Emissões ausentes ficam ao final de cada conjunto. O selo mostra dias corridos desde a emissão em America/Bahia; movimentação permanece separada. Datas futuras são identificadas para conferência. Esses indicadores não comprovam tempo físico sem embarque, pois a exportação não fornece o início dessa espera.
