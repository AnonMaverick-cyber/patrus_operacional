# Não Embarcados · operação e implantação

## Implantação do upload manual

1. Na máquina autorizada, obtenha pelo Git a revisão homologada da branch feature/benner-nao-embarcados-auditoria. Preserve o .env, certificados e armazenamento locais. O exemplo de ambiente do portal está em .env.example.
2. Na raiz do projeto execute npm.cmd ci e npm.cmd run db:generate. Para o banco local do portal, use npm.cmd run db:local. Para o PostgreSQL corporativo use a configuração de conexão fornecida pela TI.
3. Execute npm.cmd run db:migrate. O migrador do portal gera backup criptografado antes de atualizar um banco existente. Confira o sucesso antes de reiniciar o serviço.
4. Execute npm.cmd run build. Inicie pelo procedimento existente (iniciar-servidor.cmd). A consulta requer acesso operacional da filial SSA. O envio e a publicação requerem a permissão de importação.
5. Em Importações, abra **Importar Não Embarcados** e escolha o XLSX com a aba Consulta. Confira as quantidades, as colunas reconhecidas e os erros da prévia. Informe os filtros, filial e período que definem a cobertura. Use uma descrição estável para exportações comparáveis.
6. Publique e abra **Mercadorias em transferência → Não Embarcados**. Confira documentos, volumes, filtros e agrupamentos. Clique no número de um documento para abrir os campos, o vínculo com o Resumo e as tratativas. Para registrar uma ação é necessária a permissão de edição.
7. Para corrigir dados, ajuste a origem autorizada, exporte novamente e valide uma nova prévia. As versões anteriores ficam no PostgreSQL. Enviar os mesmos bytes novamente reutiliza o lote. Uma consulta parcial pode ser inspecionada na prévia; publique somente quando os filtros e a cobertura corresponderem à consulta vigente. O programa compara a cobertura declarada. O XLSX estático não comprova quais filtros foram usados no Benner.

## O que cada fonte oferece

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

A conferência local da amostra encontrou 4 documentos com coincidência de número, série e tipo, mas zero com coincidência também da filial de origem. A consulta adicional pela chave canônica do importador do Resumo também retornou zero. O vínculo exibido exige uma correspondência única, da mesma filial de acesso, na base ativa. Confirmar se as exportações cobrem as mesmas filiais e datas antes de propor equivalências.

## Validação da amostra

137 documentos, 161 volumes, peso 910,531, frete 4.913,11 e valor total 113.125,21 reconciliados. A soma de Dias Atraso é 2. O totalizador de TPD e o rodapé de média ficam fora da soma. O arquivo usa o calendário Excel 1900. Os horários sem fuso são tratados como horários locais de America/Bahia; o serial original também permanece no registro bruto.

| Critério | Ocorrências na amostra |
|---|---:|
| AUD001 · Embarque registrado com transferência pendente | 88 |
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
