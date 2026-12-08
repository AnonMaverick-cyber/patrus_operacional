# Análise do código e da interface — 06/12/2026

## Resultado geral

O portal compila e os principais fluxos estão funcionando. A interface já tem identidade visual, navegação móvel, estados de carregamento, permissões, modais e uma cobertura de testes relevante. Os principais pontos a corrigir são filtros que não podem ser limpos, uma quebra de tela por data inválida, instabilidade visual no carregamento da torre e inconsistências entre componentes.

| Verificação executada | Resultado |
|---|---|
| `npm.cmd run build` | API e interface compiladas sem erros |
| `npm.cmd test` | 18 arquivos aprovados; 129 testes aprovados e 3 ignorados |
| `npm.cmd run test:e2e` com `UI_AUDIT_ALL=true` | 62 aprovados e 2 falhas, de 64 testes |
| Auditoria de rotas | 32 entradas, incluindo detalhes de documento/viagem e transferências de saída |
| Larguras da auditoria completa | 390, 1024 e 1440 px |
| Temas | Claro e escuro; 130 verificações axe, sem violações detectadas |
| Transbordamento horizontal da página | Nenhum detectado na matriz da auditoria |
| Erros de aplicação/API na navegação normal da auditoria | Nenhum registrado |
| Navegação complementar | 30 entradas; 12 abas de documento, 10 de viagem, 6 modos da agenda e 3 reproduções de filtro |

Os testes de responsividade também passaram nos tamanhos definidos na suíte, incluindo 320 px e 4K. Isso não significa que cada página tenha sido verificada em cada resolução.

### Como foi feita a análise

1. Mapeamento dos menus e rotas em `portal-modules.tsx`, `App.tsx` e `ssa/Tower.tsx`.
2. Leitura dos componentes compartilhados, filtros, formulários, consultas e estilos.
3. Compilação e execução das suítes existentes.
4. Navegação complementar em navegador, abertura de abas e captura de telas.
5. Inspeção das capturas em computador e celular, incluindo tema escuro.
6. Reprodução de problemas e classificação das melhorias.

As ações de cadastro/importação dos testes usaram o ambiente descartável da suíte. Há uma exceção identificada: `tests/local-pair4.spec.ts:12-14` consulta a base configurada localmente para montar seu cenário de TV. Esse teste não está totalmente isolado como os demais.

O relatório avalia o estado atual da árvore de trabalho, que já continha muitas alterações. Foram acrescentados este documento e um roteiro local de inspeção; não foram aplicadas correções à aplicação.

## 1. Erros e problemas prioritários

### 1.1 — Agendamentos pode deixar o portal inteiro em branco

**Prioridade: alta. Confirmado no navegador.**

- Abrir `/operacional/agendamentos?day=2026-99-99`.
- A tela fica vazia.
- O console apresenta `RangeError: Invalid time value`, originado em `Date.toISOString`.
- Em `apps/web/src/ssa/AppointmentCalendar.tsx:15-19,29`, a validação aceita o formato `AAAA-MM-DD`, mas não verifica se a data existe.
- Não foi encontrado um componente de contenção de erros React (`ErrorBoundary`) na interface; a exceção afeta a árvore inteira.

**Melhoria:** validar a data de calendário antes de calcular intervalos, normalizar o parâmetro inválido e adicionar uma tela de recuperação por rota. Cobrir também datas impossíveis como 31 de fevereiro.

**Critério de aceite:** URLs com datas inválidas exibem aviso ou voltam à data atual; cabeçalho e menu continuam utilizáveis.

### 1.2 — “Todos” não funciona em três consultas

**Prioridade: alta para confiabilidade da consulta. Confirmado no navegador.**

| Página | Seleção feita | Resultado observado |
|---|---|---|
| Armazém | Todos | Volta para `open` / Em aberto |
| Prioridades | Todos | Volta para `critical` / Prioritários |
| Ocorrências | Todos | Volta para `occurrence` / Com ocorrência |

**Causa:** `useFilters().set()` remove parâmetros vazios (`apps/web/src/ssa/common.tsx:61`), enquanto `Documents` reaplica o filtro padrão quando o parâmetro não existe (`apps/web/src/ssa/Insights.tsx:45,49`).

**Melhoria:** distinguir “primeiro acesso à página” de “usuário escolheu Todos”. Usar um valor explícito para a seleção geral ou preservar o parâmetro vazio e respeitá-lo.

**Critério de aceite:** a seleção permanece em Todos e a consulta enviada corresponde ao recorte anunciado. Se a página deve obrigatoriamente manter um recorte, remover essa opção ou esclarecer seu alcance.

### 1.3 — Meta vazia é convertida em zero

**Prioridade: média. Identificado por leitura do fluxo completo; não submetido manualmente.**

Em `apps/web/src/ssa/Workspaces.tsx:72`, marcar “Acompanhar esta meta” sem preencher o valor produz `Number('')`, ou seja, zero. O campo não é obrigatório quando a meta está marcada. O esquema de `apps/api/src/ssa/workspaces.ts:213` aceita zero.

**Impacto:** uma meta habilitada pode ser salva com um valor não escolhido pelo usuário; dependendo do critério, o acompanhamento pode indicar meta atingida indevidamente.

**Melhoria:** exigir valor nas metas habilitadas e diferenciar vazio de zero explícito. Desabilitar os campos de metas não selecionadas.

### 1.4 — TV 4K: falha de enquadramento de placas duplas

**Prioridade: média. Falha automatizada confirmada; alcance visual requer ajuste e nova medição.**

`tests/local-pair4.spec.ts:32` falhou em `stats.inside`: um texto de placa ultrapassou os limites do contêiner usado pela verificação.

A captura mostra o painel “Carretas em transferência”, com um cartão contendo duas placas. A imagem sozinha não comprova que o texto esteja cortado no limite externo do cartão: o teste mede o contêiner interno. Portanto, o achado é uma falha de enquadramento, não uma conclusão de perda de todas as placas.

**Revisar:** `apps/web/src/ssa/operational-tv.css`, especialmente `.tv-card-top`, `.tv-trip-plates` e regras de tela cheia. Reservar espaço para duas placas e o indicador GPS, permitindo quebra controlada quando necessário.

**Melhoria no teste:** criar um cenário sintético estável de placas duplas. Hoje o teste lê dados locais reais e seu resultado depende dessa base.

### 1.5 — Torre muda de posição durante o carregamento

**Prioridade: média. Medição de laboratório.**

As três cargas registradas em `/operacional/torre` apresentaram CLS de aproximadamente **0,275 a 0,276**. Os filtros e o painel de análises deslocaram-se cerca de **98 px** após a primeira renderização.

Isso pode fazer o usuário perder a posição de leitura ou clicar em um controle que acabou de mudar de lugar.

**Melhoria:** reservar a altura dos indicadores enquanto carregam; manter o esqueleto de carregamento com dimensões próximas às do conteúdo final. Revisar `TowerTable.tsx` e os estilos do cabeçalho/indicadores.

**Critério de aceite:** reduzir a movimentação e buscar CLS abaixo de 0,1 na mesma medição. Os números obtidos localmente não representam uma medição de desempenho em produção.

### 1.6 — Botões aparecem com estilo nativo, fora do padrão

**Prioridade: média. Confirmado nas capturas e no CSS.**

No Armazém, “Selecionar filiais” e o botão de aplicar cidade aparecem pequenos, com borda nativa e aparência diferente dos demais controles.

- `apps/web/src/ssa/WarehouseRegion.tsx:48,50,59` usa `<button className="btn secondary">`.
- O estilo comum cobre `.button` e `a.btn`, em `apps/web/src/portal-polish.css:119-130`.
- Portanto, `button.btn` não recebe o mesmo estilo-base.

**Melhoria:** usar o componente compartilhado `Button` nos botões de ação e manter a apresentação de links com aparência de botão consistente. Procurar o mesmo padrão em outras telas, como “Limpar colaboradores adicionais”.

### 1.7 — Dashboard e teste discordam sobre o layout desktop

**Prioridade: média para manutenção da suíte.**

`tests/portal.spec.ts:412` espera que o rastreamento fique ao lado da relação de viagens em larguras a partir de 1440 px. A captura atual mostra os blocos empilhados; a asserção falhou.

O conteúdo continua disponível. Isso pode ser uma alteração intencional de design com teste desatualizado, ou uma regressão de layout.

**Melhoria:** definir qual composição é desejada e alinhar CSS e teste. Não basta remover a asserção sem preservar um critério útil de legibilidade e acesso.

### 1.8 — Histórico e auditoria expõem valores técnicos

**Prioridade: baixa a média. Confirmado nas capturas.**

- Histórico mostra datas como `2026-12-07T00:00:00` e categorias `d1` e `none`.
- Auditoria mostra `LOGIN`, `UPDATE`, `PUBLISH`, `auth`, `operational` e identificadores curtos de usuário.
- Produtividade usa a data anterior no formato `2026-12-05`, enquanto outras telas usam formato brasileiro.

**Referências:** `apps/web/src/ssa/HistoryPage.tsx:14-17`, `apps/web/src/ssa/Workspaces.tsx:66` e a apresentação da página de auditoria.

**Melhoria:** usar rótulos portugueses, datas formatadas e nomes de usuário quando disponíveis; deixar códigos e IDs nos detalhes. No histórico, traduzir categorias em relação à data do retrato — não ao dia atual.

## 2. Revisão página por página

“Melhoria” nesta tabela é recomendação de usabilidade, salvo referência explícita a um erro acima.

| Página/área | Observação e melhoria recomendada |
|---|---|
| Login | Validação, mostrar/ocultar senha, recuperação, pedido de acesso e responsividade passaram. Manter a mesma linguagem visual nos formulários secundários. |
| Menu e cabeçalho | Navegação móvel e foco passaram. Existem vários níveis simultâneos em Inteligência: menu lateral, abas de seção e subabas. Reduzir repetição sem perder contexto. |
| Dashboard `/` e `/operacional/dashboard` | Hierarquia de indicadores funciona. Página longa, com viagens e rastreamento empilhados; resolver a divergência do teste (§1.7) e priorizar exceções operacionais no primeiro bloco. |
| Notificações | Estado vazio é explicativo. Filtros ficam encostados nas bordas do painel e ocupam linhas inteiras no desktop; aplicar espaçamento e grade consistentes. |
| Torre de controle | Boa separação por status e acesso a documentos. Corrigir salto de layout (§1.5); melhorar quebra de “Com agendamento”, que se divide no meio da palavra na coluna estreita. |
| Transferências — chegando | Reaproveita a torre. Evidenciar o recorte de chegada e manter os filtros coerentes com esse contexto; mesma melhoria de densidade da torre. |
| Transferências — saindo | Fluxo móvel de abertura de documentos passou. Manter retorno ao mesmo contexto e filtros entre lista e detalhe. |
| Rastreamento Apisul | Estado de integração desativada está explícito. Reduzir áreas vazias quando não há posições e oferecer ligação contextual à configuração para perfis autorizados. |
| Gestão de armazém | Matriz regional e abertura de documentos por célula passaram. Corrigir Todos (§1.2) e botões sem estilo (§1.6); tornar a seleção de filiais visualmente consistente. |
| Não Embarcados | Suíte passou por importação, filtros, agrupamento, tratativa, evidência e sete áreas. Persistir aba/filtros na URL para que atualizar a página e compartilhar um recorte preserve o contexto. |
| Entregas por motorista | Consulta e estado vazio carregaram. Explicar melhor se não existem entregas na base ou se apenas o filtro não encontrou resultados. |
| Documentos logísticos | Alternância de colunas e filtros disponíveis. Muitos filtros avançados: agrupar por cliente, transporte, datas e quantidades; exibir filtros ativos em resumo. |
| Prazos e prioridades | Corrigir Todos (§1.2). Explicar os níveis P0–P4 junto ao primeiro uso ou por legenda acessível. |
| Quadro de tratamentos | Registro individual/coletivo passou. Colunas exigem rolagem interna; tornar esse movimento mais evidente e favorecer o filtro de etapa no celular. |
| Agendamentos | Seis modos abriram. Corrigir data inválida (§1.1). Ajustar “1 agendamentos” para singular. Em Lista e Risco, esclarecer que a data de referência não restringe a consulta como nos modos de calendário. |
| Ocorrências operacionais | Corrigir Todos (§1.2); deixar explícita a diferença entre ocorrência da fonte e tratamento registrado no portal. |
| Calamo / Boticário | Estado vazio repetido em dois painéis grandes; colocar a ação de importar mais próxima da orientação inicial e compactar a tela sem cadastro. Estado preenchido não recebeu inspeção visual aprofundada nesta revisão. |
| Produtividade | Corrigir meta vazia (§1.3). Gráficos sem dados mostram eixos vazios; substituir por mensagem contextual. Padronizar data anterior e alinhar alturas dos indicadores. |
| Histórico operacional | Formatar datas/categorias (§1.8). Validar início ≤ fim antes de consultar período e manter a data do retrato sempre visível junto aos resultados. |
| Relatórios operacionais | Exportações estão organizadas, mas falta prévia do que será exportado. Mostrar descrição, recorte, colunas e quantidade quando disponíveis; persistir o relatório escolhido na URL. |
| Resumo Operacional Diário | A lista de prioridades alonga o cartão e estica blocos curtos vizinhos. Usar cartões com altura independente ou prioridades em seção própria. |
| Painel de TV | Rotação, oito painéis, mouse/toque e cenários sintéticos passaram. Tratar o caso de placas duplas (§1.4). Rever também os controles pequenos com aparência nativa na captura 4K. |
| Importação de bases | Publicação, erros e indicador ao fechar diálogo passaram. Melhorar a percepção de rolagem no histórico; manter referência da base e resultado de validação sempre próximos ao arquivo. |
| Saúde do Sistema | Informação útil, mas distribuída em blocos com muito espaço. Separar “sem registro” de “saudável” e priorizar problemas que demandem ação. |
| Configuração Apisul | Mensagem de desativação está clara. Campo de senha e explicação desalinhados em relação aos demais; reorganizar credenciais e frequência em grupos. Sincronização externa real não foi exercitada. |
| Configurações do sistema | Formulários longos; separar visualmente políticas, backup e reset. Dar à ação destrutiva uma seção claramente distinta das ações de manutenção. |
| Configuração da torre | Muitos campos numa única tela; criar seções de tempos, prioridade, notificações, TV e resumos. Aproximar cada botão Salvar do escopo que ele altera. |
| Usuários e permissões | Cadastro e aprovação passaram. Tornar o significado dos ícones de ação mais evidente e manter solicitações pendentes destacadas. |
| Filiais | Layout simples. O placeholder de busca menciona placa/documento, que não corresponde a esta entidade; adaptar o texto ao cadastro. |
| Registro de auditoria | Melhorar rótulos, identificação do usuário e leitura de IDs (§1.8). Oferecer filtros mais específicos por ação/módulo quando necessário. |
| Busca no portal | Fluxo básico e busca global passaram. Acrescentar exemplos de termos e mostrar o tipo do resultado para reduzir tentativas. |
| Detalhes do documento | As 12 abas abriram. Algumas dependem de informações ausentes no cenário; usar estados vazios específicos por aba e preservar aba selecionada na URL. |
| Detalhes da viagem | As 10 abas abriram. Há valores de situação/evento crus; aplicar a mesma tradução usada nas listas. Ajustar o texto de configuração de colunas para não prometer persistência quando `persistSettings=false`. |
| Modais | Sete modais do catálogo passaram, além de detalhes/tratativas dos fluxos. Padronizar tamanho, ações e textos de confirmação usando os componentes compartilhados. |

### Tema escuro

O conteúdo principal muda para escuro, mas cabeçalho e menu lateral permanecem brancos na captura. O contraste automático passou, porém a experiência é de tema misto. Se o objetivo é conforto visual noturno, aplicar os tokens escuros também à estrutura de navegação.

### Celular

A adaptação evita transbordamento da página, mas a torre com dezenas de viagens forma uma lista muito longa de cartões. Melhorar densidade, resumo por grupo, acesso à paginação e retorno ao topo. Uma página caber na largura não garante que a operação seja rápida.

## 3. Melhorias no código

1. **Centralizar validação de parâmetros de URL:** datas, paginação, abas e filtros. O erro da agenda demonstra a necessidade.
2. **Separar ausência, vazio e zero:** especialmente filtros padrão e formulários numéricos.
3. **Consolidar componentes:** evitar `.btn` e `.button` com comportamentos distintos; reutilizar `Button`, campos, estados vazios e formatadores.
4. **Tipar os contratos da API:** `Row = Record<string, any>` e `useRead<T=any>` em `ssa/common.tsx` reduzem a proteção contra nomes e estruturas inconsistentes.
5. **Organizar componentes grandes:** `Insights.tsx`, `Workspaces.tsx` e `Tower.tsx` concentram responsabilidades e JSX muito comprimido. Separar páginas/formulários facilita revisão e manutenção.
6. **Consolidar CSS por responsabilidade:** `main.tsx` importa várias camadas globais, incluindo `style`, `completion`, `control-tower`, `responsive-system`, `portal-polish` e `operation-review`. A cascata torna mudanças locais difíceis de prever.
7. **Uniformizar estado navegável:** algumas telas usam query string; outras guardam aba/relatório apenas em `useState`. Escolher um padrão para filtros compartilháveis e retorno da navegação.
8. **Reduzir consultas durante digitação:** buscas ligadas diretamente a `useFilters` mudam a chave da consulta a cada tecla. Considerar pequeno debounce ou confirmação explícita conforme a tela.
9. **Adicionar contenção de erros por rota:** o componente `Result` trata falhas de consulta, mas não exceções de renderização.
10. **Fortalecer a auditoria:** testar opções “Todos”, parâmetros malformados, formulários incompletos e cenários com muitos registros. A auditoria automática passou mesmo com esses problemas presentes.
11. **Corrigir isolamento dos testes:** substituir a leitura da base local em `local-pair4.spec.ts` por fixtures. Documentar claramente os testes que dependem de arquivos ou dados externos.
12. **Atualizar a documentação:** o README afirma que o localStorage guarda somente o tema, mas `Unshipped.tsx:40-42` também persiste preferências de colunas. São preferências de interface, porém a descrição está incorreta.

## 4. Ordem sugerida de implementação

1. Corrigir validação de datas e recuperação de erro.
2. Corrigir a seleção Todos e a validação de metas.
3. Resolver as duas falhas E2E, distinguindo regressão visual de teste desatualizado.
4. Estabilizar o carregamento da torre e padronizar botões.
5. Traduzir valores técnicos e melhorar estados vazios.
6. Reorganizar configurações, filtros e cartões longos no celular.
7. Consolidar componentes, estilos e contratos tipados.

## 5. Evidências e limites

- Resultado completo da auditoria: `.local/ui-audit/review-2026-12-06/results.json`.
- Capturas por rota/largura/tema: `.local/ui-audit/review-2026-12-06/`.
- Capturas e resultados complementares de abas: `.local/ui-audit/review-navigation-2026-12-06/`.
- Falha TV: `.local/e2e-results-54069/local-pair4-rotação-4K-com-pares-reais/`.
- Falha dashboard: `.local/e2e-results-54069/portal-dashboard-resume-ra-cba1f-hes-placas-mapa-e-paginação/`.
- Modais: `.local/e2e-results-54069/popup-catalog-*`.
- Roteiro complementar: `.local/review-navigation.mjs` — requer servidor de teste e conta temporária ativos.

A captura complementar de TV pegou um estado de carregamento; as conclusões sobre TV usam os testes dedicados e a captura da falha 4K. A quebra por data inválida foi confirmada separadamente no navegador integrado, após a navegação normal.

As capturas foram feitas durante testes que populam a base: números podem variar entre imagens. Não comparar totais de capturas feitas em momentos diferentes como se fossem uma divergência funcional.

Foi coberto o conjunto de rotas do menu e os detalhes indicados. Isso não equivale a testar todas as combinações de filtros, permissões, dados e estados de cada formulário. A acessibilidade automática sem violações também não substitui uma avaliação completa com leitor de tela. Os três testes de API ignorados permanecem fora da validação executada.
