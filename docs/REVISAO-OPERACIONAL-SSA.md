# Revisão operacional — docas, fila e acompanhamento

Complemento à implementação existente, conferido em 25/11/2026. A aplicação mantém os módulos, dados e autenticação do portal. Os registros anteriores de validação permanecem como histórico; esta revisão acrescenta os controles abaixo.

## Controles entregues

- **Reserva antecipada de doca:** supervisores reservam uma doca para uma viagem identificada, com justificativa. Reservar não registra chegada física. A reserva é persistida e auditada, impede ocupação por outra viagem e alterações de disponibilidade incompatíveis. A atribuição à viagem correta utiliza a reserva; cancelar exige justificativa.
- **Fila de descarga:** ordem manual persistida por filial, usuário e horário, além das ordenações por prioridade, chegada e prazo. O servidor rejeita viagens repetidas, ausentes ou uma fila alterada desde a consulta. Reordenar exige permissão de supervisão.
- **Indicadores e relatórios:** docas reservadas ficam fora da contagem de disponíveis e das premissas de disponibilidade usadas no risco. O relatório de docas inclui reserva e viagem, sem apresentar uma reserva como ocupação física.
- **Volumetria:** chegada com documentos elegíveis sem quantidade prevista exige conciliação. O portal não converte quantidades desconhecidas em zero nem fabrica um percentual de descarga.
- **Prazos:** amanhã destacado em vermelho, inclusive no XLSX e no dashboard; D+2 laranja, D+3 amarelo e vencidos em vermelho escuro. Total Geral continua incluindo documentos fora do período e sem prazo. A aparência dos status acompanha a especificação operacional mais recente.
- **Ficha do documento:** abas de rastreamento e volumes mostram posições históricas reais e diferenciam volumes previstos do documento das conferências registradas para a viagem.
- **TV:** cinco seções com torre/prioridades, docas/descargas, transferências, prazos e agendamentos. Identificação de viagem, posição e previsão conciliadas são reais; dados pessoais de motoristas e clientes não são incluídos no retorno exclusivo da TV.

## Banco, autorização e testes

A migration `202611260014_ssa_dock_reservations` adiciona reservas e ordem da fila, com referências por filial e unicidade para reservas ativas de doca/viagem. Transações serializáveis e bloqueios protegem as decisões concorrentes. Os novos endpoints reutilizam sessão, autorização e eventos SSE existentes.

- Compilação TypeScript/React aprovada.
- **114 testes de API aprovados**, em PostgreSQL isolado; um teste de carga optativo desativado. Inclui os arquivos reais de 24/25 de novembro, atualização sem duplicação, reservas concorrentes, autorização, fila desatualizada e conteúdo seguro da TV.
- **Nove fluxos Edge aprovados** em 20,3 segundos, incluindo criação de doca, reserva e cancelamento pela interface, personalização, exportação, importação e os módulos de paletes.
- Análise de trabalho do PyCharm solicitada para 17 arquivos. Imports sem uso e atribuição numérica ambígua foram corrigidos; permanecem avisos anteriores sobre identificadores portugueses em relatórios. O retorno não individualiza todos os arquivos sem diagnóstico, portanto não atesta limpeza integral do IDE.

## Aplicação local

A migration foi aplicada e o portal reiniciado na porta 3000, com resposta de saúde `ok` e banco conectado. Uma consulta de conferência encontrou 157 viagens e 4.864 documentos elegíveis; as partições de prazos totalizaram os mesmos 4.864 documentos e o resumo por status totalizou as mesmas 157 viagens. São números observados na conferência, não valores fixos da aplicação.

O backup criptografado anterior à aplicação foi restaurado e verificado em banco isolado (`patrus-2026-11-26T02-17-52-873Z.pbackup.verified.json`). A implantação local não criou docas fictícias nem publicou automaticamente prévias de importação: é necessário cadastrar as docas reais e revisar/confirmar a base na tela de importações. Tentativas antigas com falha permanecem no histórico.

## Homologações que permanecem necessárias

O código não define significados ausentes nas fontes: coluna manual 0/1, percentuais do Apisul, ETA final versus parada, encerramento sem entrega, feriados e exceções contratuais continuam sujeitos à validação operacional. Pontuações e tempos são parâmetros iniciais. O agrupamento de viagens e as divergências entre fontes devem ser homologados pela equipe.

O coletor Apisul já configurado trabalha em intervalos e publica atualizações aos painéis após a coleta; isso não equivale a um fluxo contínuo fornecido pelo Apisul. API oficial depende de documentação real. Limites de acesso, rede, segurança, backups externos e desempenho devem ser homologados no ambiente corporativo. Consulte [importação e GPS](IMPORTACAO-GPS-SSA.md) e [Relação Operacional](RELACAO-OPERACIONAL-SSA.md).
