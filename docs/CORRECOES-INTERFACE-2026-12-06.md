# Correções da revisão de interface

## Alterações aplicadas

- Validação de datas reais na agenda e recuperação de exceções por rota.
- Recuperação de erros sem remontar a página a cada mudança de filtro.
- Seleção explícita de “Todos” em Armazém, Prioridades e Ocorrências.
- Metas habilitadas exigem um valor; zero explícito continua permitido.
- Persistência de relatórios, abas e filtros na URL.
- Busca de Não Embarcados com persistência imediata e atraso apenas na consulta.
- Padronização de botões, datas, rótulos e estados sem dados.
- Tema escuro no cabeçalho e menu lateral.
- Organização das configurações da torre e das credenciais Apisul.
- Reserva de espaço para indicadores da torre.
- Ajustes de layout do dashboard e enquadramento das placas duplas em TV 4K.
- Cartões legíveis por padrão no celular; ajuste da tabela à tela permanece opcional.
- Texto de configuração de colunas diferencia preferências persistentes de opções temporárias.
- Cenário de TV isolado, sem consultar a base operacional local.
- Compilação automática antes de `npm run test:e2e`, evitando resultados de código antigo.

## Validação

A compilação passou. A última execução da API terminou com 136 testes aprovados
e 3 ignorados. Foram acrescentadas regressões de datas inválidas, “Todos”,
metas e persistência de filtros.

A auditoria `fixes-verified-2026-12-06` percorreu 32 rotas, sem transbordamento
horizontal, erros JavaScript ou falhas de API registrados. Os testes de datas
inválidas, filtros, metas, persistência, modais, armazém, TV 4K e dashboard móvel
passaram. Uma falha de persistência do som de chegada após recarga não se
reproduziu no teste isolado nem nas cinco repetições seguintes.

**Confirmação conjunta final:** compilação aprovada e **72 testes de navegador
aprovados**, sem falhas, incluindo auditoria visual completa. Log:
`.local/interface-complete-tests.log`. Capturas e resultados:
`.local/ui-audit/fixes-complete-2026-12-06/`.

O relatório
`ANALISE-CODIGO-E-INTERFACE-2026-12-06.md` documenta os achados anteriores às correções.
