# Conferência de pendências — Torre SSA

**Revisão mais recente:** [reservas de docas, fila persistida, TV e prazos](REVISAO-OPERACIONAL-SSA.md), com 114 testes de API e nove fluxos Edge aprovados. A homologação das regras e do ambiente corporativo continua separada da validação local. Os registros abaixo descrevem revisões anteriores.

**Atualização posterior em 25/11/2026:** a falha nas importações reais foi corrigida e a Visão Frota foi consultada com o coletor autorizado. Consulte [importação e GPS por placa](IMPORTACAO-GPS-SSA.md) para os formatos de 60/66 colunas, a consulta real de coordenadas, a configuração automática e os testes atuais. O registro abaixo descreve a revisão anterior, realizada antes dessa conexão.

Revisão do código e dos fluxos locais em 25/11/2026. Este documento distingue a implementação verificada da homologação da operação e das fontes externas.

## Lacunas corrigidas nesta revisão

| Área | Correção implementada | Evidência |
|---|---|---|
| Responsabilidades | Consulta real de colaboradores ativos da filial, inclusive concessões adicionais; atribuição a terceiros exige supervisão; nome do responsável exibido no tratamento | Testes PostgreSQL e fluxo Edge |
| Descargas | Ritmo por volumes confirmados, tempo ativo, pausas, espera e conclusão estimada; nenhuma previsão sem evidência suficiente ou durante pausa | Teste de cálculo e fluxo existente de pátio/SSE |
| Docas | Situação visual derivada da operação vinculada; prioridade efetiva disponível na fila | Serviço de pátio integrado à interface |
| Agendamentos | Extração de sinais em AL/AD/BJ/AP/BI, datas explícitas e horários; ano ausente e datas impossíveis permanecem indefinidos; cadastro exige conferência humana | Testes PostgreSQL e Edge |
| Concorrência de agenda | Interface envia a versão do agendamento na atualização | Serviço existente rejeita versões antigas |
| Histórico | Captura transacional detalhada de documentos, viagens, descargas, agendamentos e tratamentos; referências e horário de captura separados; consulta paginada e exportação | Testes de imutabilidade, isolamento e Edge |
| Alertas | Eventos físicos e mudanças locais geram notificações internas; condições de prazo, ausência de responsável, pausa, espera, agenda, risco, GPS e falhas são verificadas periodicamente | Testes de deduplicação, mudança, recorrência e escalonamento |
| Política de alertas | Perfis, colaboradores adicionais, horário, criticidade, intervalo, antecedência, limite de pausa e escalonamento persistidos e auditados | Testes de permissão, filial e Edge |
| Evidências | PDF/PNG/JPEG privados vinculados a documento, agendamento ou descarga; validação de assinatura, tamanho, permissão, filial, hash e scanner configurável | Testes de acesso, conteúdo e Edge |
| Recuperação | Novas evidências incluídas no backup criptografado; restauração confere hashes e tabelas; sequências PostgreSQL ajustadas na restauração lógica | Restauração em banco temporário no teste |
| Prioridades de clientes | Regras por CPF/CNPJ e papel J/M/O/Q, com justificativa e ativação; nunca reduzem urgência do prazo; chave geral para desativar cálculo automático | Testes de regras, duplicidade, permissão e desativação |
| Ocorrências | Categoria gerencial sem alterar AL original; agrupamento por descrição, categoria, filial ou cliente; volumes e tempo médio de resolução quando há evidência | Testes PostgreSQL |
| Resumos | Horário principal e até oito horários adicionais por turno; registros persistidos, sem substituição; horário efetivo de geração visível | Testes de horários, preservação e filial |
| Importação | Relatório CSV de todas as inconsistências, além da prévia limitada a 200; exportação protegida por permissão e neutralização de fórmulas CSV | Backend e interface integrados |
| Fontes | Divergência entre status corporativo e operação local visível; eventos de tratamento e evidência aparecem na ficha do documento | Testes de importação, autoridade das fontes e fluxo Edge |
| Paletes | Totais enviados, recebidos e pendentes calculados dos itens da transferência explicitamente vinculada | Reutilização dos cadastros e registros existentes |

## Cobertura dos requisitos

| Requisitos do projeto | Implementação disponível |
|---|---|
| 1–5: escopo, navegação, fontes e atualização | React/NestJS/PostgreSQL existentes; 65 colunas por posição, staging, publicação, três modalidades, identidades, conflitos, versões e recuperação |
| 6–10: dashboard, torre, matriz, prazos e prioridades | Agregação no backend, documentos/volumes separados, datas Bahia, matriz clicável, filtros, regras de urgência e de clientes, prioridades manuais auditadas |
| 11–12: Apisul e monitoramento | Contingência manual, coletor local autorizado configurável, histórico de posições, conciliação, falhas e última posição válida, mapa sem envio a fornecedor externo |
| 13–15: armazém, pátio, descargas e docas | Presença física por manifesto/eventos, etapas locais, doca exclusiva, volumes reais, pausas, divergências, ressalvas autorizadas, ritmo e SSE |
| 16–19: agenda, risco, responsabilidades e ocorrências | Calendário, documentos agrupados, sugestões não confirmadas, premissas de risco, atribuição, tratamento independente e categorias |
| 20–21: documento e histórico | Campos originais, versões, alterações de prazo, eventos, tratamentos, anexos, captura detalhada por data e cobertura explícita |
| 22–25: notificações, TV, relatórios e resumo | Políticas persistidas, deduplicação, escalonamento, painel sem dados pessoais, catálogo/exportações, resumo atual e registros por turno |
| 26–29: fontes, banco, paletes e permissões | Separação de autoridade, migrations versionadas, vínculos explícitos de paletes e autorização da filial no backend |
| 30–33: experiência, segurança, arquitetura e configuração | Identidade existente, tabelas e navegação, sessão corporativa, credenciais protegidas, arquivos privados, backend por domínio e configuração documentada |
| 34–36: testes, implantação por fases e diretrizes | 101 testes de API aprovados, oito testes Edge aprovados, compilação e recuperação local verificadas; homologação corporativa permanece distinta |

A cobertura acima não equivale a aprovação formal de cada regra pela Patrus. O ensaio local não acessou o Apisul corporativo nem atesta os limites ou a disponibilidade da fonte em produção.

## Dependências de fonte e homologação

1. **TI e Apisul:** disponibilizar o método autorizado, contrato de dados, credenciais de serviço, máquina/rede e limites de coleta. API oficial só poderá ser implementada a partir da documentação real disponibilizada pelo fornecedor. Não foram inventados endpoints nem realizadas coletas corporativas nesta revisão.
2. **Responsável operacional:** validar agrupamento BB/BC/BD/BF/BG/BH e contextos de viagens repetidas; confirmar o significado de 0/1, percentuais de rastreamento, filial da parada e ETA final/intermediária. Divergências continuam visíveis e não são conciliadas automaticamente.
3. **Regras contratuais:** homologar pontuações, regras por cliente, tempos previstos, janelas, encerramento sem entrega confirmada, feriados e exceções de dias úteis. O cálculo padrão continua por calendário Bahia. As regras não definidas não são presumidas.
4. **Cadastros reais:** cadastrar docas, equipes, usuários destinatários, regras específicas e prioridades de clientes. A implantação não cria esses dados operacionais ficticiamente.
5. **Produção:** aplicar migrations `202611250011_ssa_completion` e `202611250012_ssa_attachments`, além das anteriores; configurar HTTPS, acesso interno, scanner, retenção, destino separado de backup e cofre de segredos; executar ensaio de restauração no servidor definitivo.
6. **Volumes físicos:** homologar o identificador individual dos volumes ou integração autorizada com coletores. Sem identificação confiável, usa-se lançamento por quantidade; chave de CT-e não é identificador de volume.

## Limites históricos e operacionais explícitos

- Retratos anteriores à captura detalhada podem conter apenas os indicadores agregados. Novos registros não criam artificialmente evidências anteriores.
- O retrato detalhado é único por dia e mostra seu horário real. A primeira captura explícita do dia não é sobrescrita pelo job noturno. Para acompanhar turnos, os resumos possuem horários independentes, e os eventos locais preservam suas datas reais.
- Os resumos são gerados com o retrato disponível no horário efetivo de execução. Se o servidor iniciar depois do horário programado, o horário efetivo fica registrado; não se apresenta a operação passada como conhecida.
- Estimativas de descarga e risco dependem de volumes confirmados, ETA final e parâmetros disponíveis. Não representam garantia de entrega ou liberação da doca.
- Anexos válidos exigem autenticação e permissão. O scanner corporativo só atua quando configurado; sua ausência não é apresentada como varredura antivírus concluída.
- O servidor precisa permanecer ativo para jobs, notificações periódicas e snapshots. O dimensionamento definitivo e os tempos na rede da empresa precisam ser medidos no ambiente corporativo.
