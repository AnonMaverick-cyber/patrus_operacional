# Relação Operacional da Torre SSA

A torre existente foi ampliada, sem uma página paralela. A visualização **Relação Operacional** reúne viagens, veículos, documentos, prazos, rastreamento conciliado e operações locais. Os modelos e alterações são salvos no cadastro do usuário, inclusive em outros dispositivos.

A revisão posterior aplica o destaque vermelho permanente de amanhã na tela, no dashboard e no XLSX, conforme a especificação operacional retomada. Em transferência usa verde, aguardando descarga cinza, descarga laranja, aguardando conferência azul e distribuição agendada roxo. Consulte [a revisão atual de docas e acompanhamento](REVISAO-OPERACIONAL-SSA.md); a seção de verificação abaixo preserva os resultados da etapa anterior.

## Consulta e totalização

- A matriz oferece 3, 7, 15 e 30 dias, hoje, amanhã, últimos sete dias vencidos e intervalo personalizado de até 366 datas. O período personalizado pode incluir datas passadas.
- O **Total Geral** representa o critério selecionado em Contar por para a população completa da viagem. Antes do período, datas individuais, após o período e sem prazo formam partições sem sobreposição cuja soma corresponde ao Total Geral.
- CT-es e RPS são componentes do total de documentos; não são somados novamente a ele. Volumes usam as quantidades da fonte. Quantidades ausentes continuam sem confirmação física.
- Os dois rodapés mostram **Total desta página** e **Total geral da consulta**. A consulta inteira é totalizada no backend, antes da paginação. Um resumo permanente continua acessível mesmo com o rodapé oculto pela preferência do usuário.
- Cavalos, carreta 1 e carreta 2 no rodapé representam vínculos às viagens. Os indicadores e a abrangência também informam placas únicas. O mesmo cavalo em duas viagens gera dois vínculos e uma placa única.
- A população logística considera documentos em aberto elegíveis aos filtros; operações físicas continuam consultáveis mesmo sem documentos abertos. Não se trata de todos os documentos históricos do banco.

## Situações operacionais

As etapas registradas pela equipe têm precedência de apresentação, preservando o status corporativo. Aguardando conferência após concluir uma descarga não significa viagem finalizada. Finalizar viagem e Finalizado só aparecem quando a fonte fornece explicitamente essas descrições; não foram criadas transições locais fictícias.

Todos os status efetivamente encontrados são disponibilizados para seleção. Quando os documentos de uma viagem possuem situações diferentes e não há etapa local confirmada, a torre informa **Status divergentes na base**, em vez de escolher silenciosamente uma descrição.

Críticas, próximas de SSA, no pátio e vazias são facetas que podem se sobrepor aos status. Criticidade não substitui a situação operacional. Proximidade exige GPS recente, conciliado e distância explicitamente relacionada ao destino SSA. Veículo vazio exige descarga integral confirmada ou indicação explícita da fonte; ausência de documentos não é prova de vazio.

O resumo por situação atribui uma situação a cada viagem. Os indicadores contam o mesmo conjunto filtrado da tabela; por isso, ao selecionar status, os demais indicadores podem mostrar zero. A interface explica que facetas não devem ser somadas como uma distribuição exclusiva.

## Preferências por usuário

O painel **Personalizar visualização** permite selecionar indicadores, filtros padrão, métricas, colunas, ordem por arraste ou setas, fixação esquerda/direita, densidade, paginação, ordenação, rodapés e intervalo de atualização. Cancelar descarta a edição; Aplicar persiste. Larguras são ajustadas no cabeçalho e podem ser salvas na visualização.

Os modelos disponíveis incluem Relação Operacional, visão geral, críticas, transferências, agendamentos, descarregamentos, conferência, distribuição e pátio. É possível salvar, duplicar, renomear, excluir modelos pessoais e definir o padrão. Ocultar um indicador não altera os filtros da consulta. Os modelos originais permanecem disponíveis.

O modo tela cheia utiliza a área da torre, removendo o menu e o cabeçalho geral do campo de visão; ESC restaura a página. A atualização periódica e os eventos SSE existentes permanecem ativos. O horário exibido de atualização do painel não substitui o horário GPS ou a referência da base.

## Exportação e detalhe

O Excel exporta todos os registros da consulta, com a ordem e visibilidade de colunas selecionadas, datas individuais, cores dos status, total completo, resumo por situação e aba de abrangência. A exportação usa POST para suportar períodos com muitas colunas sem exceder o tamanho seguro de uma URL. CSV e PDF continuam disponíveis pela API de relatórios; cores são próprias do XLSX.

Clique na viagem para abrir o painel lateral com identificação, prazos, agendamentos, descarga, alertas e eventos reais. Clique em uma quantidade de prazo para consultar os documentos correspondentes. A consulta da célula mantém a população e os filtros da torre, inclusive referência original/atualizada e critério de contagem.

## Verificação

- Compilação TypeScript e React aprovada.
- **112 testes de API aprovados**, um teste de carga optativo desativado; novos testes verificam períodos, partições, CT-e/RPS, placas, paginação, filtros de múltiplos status, criticidade separada, consultas de células, isolamento das preferências e conteúdo real do XLSX.
- **Nove fluxos Edge aprovados**, incluindo cancelar/aplicar personalização, persistência após recarregar, duplicação/padrão, painel de viagem e download, além dos fluxos anteriores de paletes e documentos.
- Análise de trabalho do PyCharm solicitada para 18 arquivos alterados. Diagnósticos introduzidos foram corrigidos. Permanecem avisos anteriores relativos a identificadores portugueses nos relatórios e à expressão de permissão explícita em `api.ts`; a sugestão de simplificação não foi aplicada porque distinguir `false` de ausência de concessão é necessário. Não foram suprimidas inspeções. O retorno do IDE não individualiza fontes sem diagnóstico, portanto não é atestado de limpeza integral.
- A remoção de duplicados na importação foi convertida para classificação em lote por identidade, dados e campos adicionais. Uma tentativa presa foi preservada para recuperação antes de cancelar sua consulta; a base publicada não foi substituída.

As metas de LCP 2,5 s, INP 200 ms, CLS 0,1 e acessibilidade AA são objetivos de homologação, não medições comprovadas na rede corporativa. As alterações não adicionam dependências de frontend; permanecem os avisos anteriores de tamanho de bundles. A aceitação operacional dos agrupamentos e dos significados dos status continua necessária.
