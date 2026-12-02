# Modo TV — Patrus SSA

Implementação de 27/11/2026, na rota `/operacional/tv`.

## Entrega

- Oito painéis: resumo, Torre, transferências, descargas, vencimentos, agendamentos, prioridades e produtividade.
- Gráficos de rosca, barras e evolução histórica, sem bibliotecas adicionais. Transições, atualização visual de números e animação dos gráficos respeitam `prefers-reduced-motion`.
- Todas as viagens elegíveis são recebidas pelo endpoint. A capacidade de cada página considera a área disponível e o tamanho de leitura. A rotação percorre as páginas antes de trocar de assunto.
- Cabeçalho compacto, identidade Patrus, prazos de amanhã em vermelho, controles que reaparecem com mouse ou teclado, pausa e tela cheia. Setas navegam; espaço pausa quando o foco está fora dos controles.
- Em Configurações da Torre, o administrador escolhe painéis, ordem, duração específica, omissão de listas vazias e distribuídos destinados a SSA. As configurações são persistidas por filial na estrutura existente.
- Consulta a cada 30 segundos, repetição controlada em falhas e preservação do último resultado. Referências Benner, Apisul e horário da consulta permanecem separados.

## Dados e proteção

A projeção da TV usa as consultas operacionais existentes e explicita os campos permitidos ao perfil MONITOR. Não encaminha motorista, cliente, documentos fiscais, coordenadas ou notas livres de supervisão.

Contagem por etapa considera as viagens efetivamente apresentadas. Os vencimentos continuam usando os documentos em aberto do dashboard. A inclusão opcional de distribuídos altera a consulta de viagens da TV, preservando o comportamento padrão das outras telas.

Distância e previsão são exibidas como destino SSA somente quando sua abrangência é `destination`. Posições antigas são sinalizadas, e posições manuais são identificadas.

Descargas usam o manifesto e as confirmações locais ou o histórico conciliado Benner. Quantidade inicial, volumes desconhecidos e transferidos permanecem separados. Ausência de documentos e passagem do tempo não geram progresso.

Histórico usa até 14 retratos diários registrados. Com menos de dois retratos válidos, o painel informa a cobertura insuficiente. Lacunas e métricas ausentes não são convertidas em zero.

Não foram criadas tabelas, migrations ou cadastros para esta entrega.

## Arquivos principais

- `apps/web/src/ssa/OperationalTV.tsx`, `TVCharts.tsx`, `tv-types.ts`, `operational-tv.css`.
- `apps/web/src/ssa/TVSettings.tsx`, `tv-settings.css`, `Tower.tsx`.
- `apps/api/src/ssa/dashboard.ts`, `tv-presenter.ts`, `settings.ts`.
- `apps/api/src/ssa/tv-presenter.test.ts`, `operations.test.ts`, `tests/tv.spec.ts`.

## Validação

- Compilação TypeScript e build de produção.
- Testes de projeção e integração: completude das viagens, totais, campos autorizados, previsão de destino, volumes iniciais, conciliação, lacunas históricas e configuração.
- Navegador em ambiente isolado: importação de 18 viagens, comparação com o dashboard, percurso completo das páginas, configurações, pausa, atualização, falha e recuperação de conexão, animações e movimento reduzido.
- Os oito painéis são verificados em 1366×768, 1920×1080, 2560×1440, 3440×1440 e 3840×2160. Verificação adicional em tablet 820×1180 e celular 390×844.
- Resultado final: 150 testes de API aprovados, dois cenários opcionais ignorados e cinco testes de navegador aprovados, incluindo a regressão anterior do modo TV.
- Cenários sintéticos e suas capturas são exclusivos dos testes; não são publicados como dados reais.

As resoluções foram verificadas por navegador automatizado. Distância física de leitura, brilho da TV e comportamento específico do equipamento ainda dependem da instalação na empresa.
