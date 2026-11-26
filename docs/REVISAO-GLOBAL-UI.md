# Revisão global do Portal Operacional Patrus

## Diagnóstico e escopo

O portal usa React 19, TypeScript, Vite, React Router, TanStack Query, TanStack Table, React Hook Form, Lucide e Recharts. A revisão partiu do catálogo de navegação e percorreu login, dashboard, Operacional SSA, Gestão de Paletes, Inteligência Operacional, Integrações, Configurações e Administração.

| Problema encontrado | Correção |
| --- | --- |
| Cores, dimensões e sombras concorrentes entre folhas de estilo | Tokens centrais e estilos compartilhados para os dois temas |
| Conteúdo móvel atrás do menu podia receber foco | Menu móvel modal, fundo inerte, fechamento por Escape e restauração de foco |
| Foco de modais incluía elementos ocultos e não distinguia o painel superior | Controle central da pilha de diálogos, foco inicial, contenção e restauração |
| Campos obrigatórios, ajuda e erros com vínculos inconsistentes | Rótulos semânticos, descrição associada e indicação de erro do login |
| Formulários compartilhados podiam reenviar a mesma ação ou perder um rascunho | Trava durante envio e confirmação ao descartar alterações |
| Falhas de consulta sem ação de recuperação | Mensagem no próprio componente, repetição da consulta e aviso de conexão |
| A primeira sincronização de notificações registrava HTTP 403 | O token da sessão é preparado quando a consulta da conta é resolvida |
| Abrir uma tela operacional importava outras áreas junto | Carregamento das páginas da SSA por rota e carregamento independente da TV |
| Abas acima da Torre mudavam de altura quando o módulo era carregado | O estilo compacto da navegação é aplicado a partir do endereço ativo |

## Implementação

- `design-tokens.css` define a escala de Inter, superfícies, cores semânticas, foco, espaços de 4 a 64 px, camadas, curvas e durações. As larguras de referência ficam em media queries porque CSS custom properties não são aceitas em condições de `@media`.
- `portal-polish.css` reúne botões, campos, tabelas, badges, paginação, estados vazios, feedback, modais e alinhamento do portal. `style.css`, `control-tower.css`, `responsive-system.css` e `main.tsx` passaram a usar a mesma base.
- `App.tsx`, `layout/useDialogFocus.ts` e `layout/useMediaQuery.ts` tratam navegação, teclado, modo móvel, conectividade e tema. Claro continua como padrão. Escuro e «Seguir o sistema» são escolhas explícitas da conta.
- `ui.tsx`, `forms.tsx`, `advanced-forms.tsx`, `api.ts` e `ssa/common.tsx` entregam feedback de envio, tratamento de falhas, cabeçalhos de tabela fixos, rótulos e consultas canceláveis. Tabelas compartilhadas com mais de 120 linhas usam renderização em blocos com `content-visibility`, conservando a semântica e o acesso a todos os registros. As consultas paginadas continuam usando paginação do servidor.
- `ssa/ControlDashboard.tsx`, `ssa/TowerTable.tsx`, `ssa/TowerAnalytics.tsx`, `ssa/tower-refresh.css` e `ssa/appointment-calendar.css` aplicam o padrão a indicadores, filtros, gráfico, calendário e dados da SSA. Os números e os estados vêm das fontes existentes.
- `ssa/Tower.tsx`, `ssa/Insights.tsx`, `vite.config.ts`, `apps/web/package.json` e `package-lock.json` concentram o trabalho de carregamento sob demanda e remoção das dependências de validação do login que ficaram sem uso no frontend. As imagens da marca passaram a carregar em WebP no cabeçalho e na entrada, com redução de aproximadamente 80% nos bytes combinados.
- As transições entre rotas, menus, modais e notificações usam opacidade ou deslocamentos curtos. As ações continuam disponíveis durante a maioria das transições e a preferência de movimento reduzido é respeitada.

## Como foi validado

Os ensaios de navegador executaram em Edge, com servidor e conta de teste em um esquema PostgreSQL separado. As capturas ficam em `.local/ui-audit`. A auditoria `tests/visual-audit.spec.ts` usa o catálogo do portal e verifica overflow de página/conteúdo, exceções JavaScript e respostas de API. O teste `tests/shared-ui.spec.ts` cobre erro de preenchimento, menu móvel por teclado, retorno de foco, descarte de alterações, persistência do tema e perda de conexão.

O Lighthouse foi executado localmente em perfil desktop. A verificação automatizada usa os critérios A/AA da [WCAG 2.2](https://www.w3.org/TR/WCAG22/). Resultados de laboratório e varreduras automáticas não substituem medição de campo ou revisão manual assistiva. [Core Web Vitals](https://web.dev/articles/vitals)

| Tela | Lighthouse desempenho | Acessibilidade | Boas práticas | LCP | CLS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Login | 99 | 100 | 96 | 0,89 s | 0,003 |
| Dashboard operacional | 100 | 100 | 100 | 0,45 s | 0,023 |
| Torre de Controle | 100 | 100 | 100 | 0,70 s | 0,012 |

O Lighthouse registrou 0 ms de TBT nas três amostras. O INP em uso real ficou sem medição. O login ainda produz a resposta 401 esperada ao verificar uma sessão inexistente. A rodada de auditoria completa foi distribuída em três instâncias porque concentrar todas as navegações em poucos segundos atingiu o limite de requisições da API.

### Resultados de regressão

- **540 combinações de rota e resolução**. As 60 rotas do inventário foram visitadas nas nove resoluções solicitadas, de 360 × 800 a 3840 × 2160. As três rodadas passaram sem overflow global, exceções JavaScript ou respostas de erro inesperadas da API.
- **Axe em 15 amostras**. Login, dashboard, Torre, agendamentos, paletes, saídas, configurações e usuários foram testados no tema claro. As sete áreas autenticadas também foram testadas no tema escuro. Nenhuma violação automatizada foi reportada nessa amostra.
- **13 cenários funcionais no navegador**. Doze passaram na rodada conjunta. O cenário do quadro de tratamentos e da TV atingiu HTTP 429 durante a rodada conjunta e passou isoladamente. As verificações incluíram publicação de importação, estoque, devoluções, busca e preferências. O teste compartilhado de interação passou também na rodada final.
- **API**. 122 testes passaram na execução que excluiu o arquivo de importação. O teste de importação dos dois arquivos reais excedeu o tempo na rodada conjunta e passou isoladamente em aproximadamente 41 s. O cenário opcional de 200 mil documentos não foi executado.
- **Carregamento no Edge**. A Torre usou cerca de 165 KiB gzip de JavaScript e teve CLS mediano de 0,009 em três navegações. O painel de documentos usou cerca de 145 KiB gzip. Os pesos são a soma do gzip dos arquivos JS solicitados por cada página.

### Capturas comparáveis

| Área | Antes | Depois |
| --- | --- | --- |
| Dashboard, desktop | `.local/ui-audit/before/dashboard-1440.png` | `.local/ui-audit/entrega-desktop/dashboard-1440.png` |
| Torre, desktop | `.local/ui-audit/before/operacional-torre-1440.png` | `.local/ui-audit/entrega-desktop/operacional-torre-1440.png` |
| Dashboard, celular | `.local/ui-audit/before/dashboard-390.png` | `.local/ui-audit/entrega-mobile/dashboard-390.png` |
| Torre, tema escuro | `.local/ui-audit/before/operacional-torre-dark.png` | `.local/ui-audit/entrega-desktop/operacional-torre-dark.png` |

## Reprodução e manutenção

- Execute `npm.cmd run build` para gerar os arquivos do frontend. O servidor interno carrega esses arquivos diretamente.
- Execute `npx.cmd playwright test tests/shared-ui.spec.ts tests/visual-audit.spec.ts` para repetir a cobertura padrão. Para mudar as larguras, informe `UI_AUDIT_FULL_WIDTHS` com valores separados por vírgula e use um `E2E_PORT` próprio em cada rodada.
- O axe é opcional no teste. Com `UI_AUDIT_AXE=1` e o pacote `axe-core` instalado em `.local/ui-audit/tools`, o relatório inclui achados por tela nos dois temas.
- Próximas verificações recomendadas em uso diário incluem INP no equipamento da operação, leitor de tela nos fluxos mais usados e revisão dos gráficos e tabelas em bases com muitos registros.
