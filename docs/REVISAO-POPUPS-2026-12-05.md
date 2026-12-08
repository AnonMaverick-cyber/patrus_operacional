# Revisão de pop-ups — 05/12/2026

Dados sintéticos importados em banco isolado. Nenhuma tratativa real foi criada ou alterada.

## Alterações

- Não Embarcados: situação, observação e botão de registro primeiro; investigação opcional abaixo, em duas colunas no computador e uma no celular.
- Histórico: autor e horário juntos no cabeçalho de cada registro, contagem de registros e indicação de ordem recente, observações extensas com quebra de linha.
- Componentes compartilhados: botão de fechar com alvo de 44 pixels, cabeçalhos longos com quebra, campos contidos na largura e fonte de 16 pixels no celular.

## Validação

12 testes aprovados na rodada específica: nove formulários (filiais, usuários, docas, chegada ao pátio, posição Apisul, agendamento, metas, filtros avançados e colunas de datas), transferência de saída, foco e descarte de rascunho, importação e tratativas de Não Embarcados com anexo e observação longa. Capturas a 320, 390 e 1440 pixels; tema escuro também capturado a 390 pixels. Nenhum estouro horizontal detectado nesses diálogos.

Também passaram os percursos preenchidos de personalização e exportação da torre, agendamento vinculado a documento, quadro de tratamentos, documentos do armazém, aprovação de acesso e retorno entre documento e lista com seleção e rolagem preservadas. O fluxo de importação, tratamento coletivo, personalização e busca global passou após atualizar o teste para o domingo e o menu Mais ações.

Build aprovado; index servido pelo portal coincide com a compilação local.

## Alcance e limites

Não significa cobertura de todas as combinações possíveis de permissões, conteúdo e estado. A rodada ampla inicial teve seis falhas: três expectativas antigas de dashboard (links, posição de prioridades e total duplicado), duas expectativas antigas do fluxo da torre e uma referência de importação anterior à base de outro teste. Os três bloqueios dos fluxos de documentos foram corrigidos nos testes e esses fluxos passaram separadamente. Na continuação, as expectativas antigas do dashboard foram atualizadas para conferir pop-ups por data, os dois totais da tabela e o gráfico atual. A rodada conjunta final passou: 39 testes, sem falhas, cobrindo portal.spec.ts, popup-catalog.spec.ts, unshipped.spec.ts, shared-ui.spec.ts e outbound-transfers.spec.ts.

Evidências locais em .local/e2e-results-58423 (capturas por diálogo, fora do Git). Testes adicionados: dialog-review.ts e popup-catalog.spec.ts; testes existentes ampliados para textos longos, autoria, largura e estados do diálogo.
