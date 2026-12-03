# Patrus Portal Operacional — Patrus Control Tower

## 1. Visual Theme & Atmosphere
Interface operacional densa e legível: navegação azul-marinho, cabeçalho claro compacto, quatro indicadores principais e totais complementares. Os três painéis analíticos ficam no topo, imediatamente após os indicadores. Status e localização combinam gráficos de rosca animados, totais, percentuais e listas consultáveis; os quatro principais status são exibidos no gráfico com os demais agrupados como Outros status. A torre e as prioridades vêm depois; rastreamento, agendamentos e docas encerram a página. Dados exclusivamente consultados no backend; ausência de fonte aparece como estado vazio.

## 2. Color
Tokens obrigatórios: institucional #E60035, escuro #B8002C, laranja #FF8500, navegação #101827 e #1C2638, fundo #F4F6FA, superfície #FFFFFF, borda #E2E8F0, texto #111827, secundário #64748B, sucesso #16A34A, alerta #F59E0B, erro #DC2626, informação #2563EB, agendamento #7C3AED. Tema escuro: fundo #0B1220, superfície #111C2E, borda #263449, texto #F1F5F9, secundário #94A3B8. Status sempre contém texto.

## 3. Typography
Inter local, sem Google Fonts externo. Títulos 26–30px, seções 18–20px, cards 13–15px, números 28–36px, tabelas 12–14px, secundários 11–13px. Números tabulares. Evitar os 9px encontrados na implementação anterior.

## 4. Spacing & Grid
Escala 4/8/12/16/24/32px; bordas 1px, raio 8–12px, sombra discreta. Sidebar 248px/72px. Área de trabalho fluida com colunas minmax e rolagem interna das tabelas. Sem corte horizontal da página no celular.

## 5. Layout & Composition
Grupos recolhíveis com destinos funcionais e autorizados. No dashboard, apenas o módulo atual inicia expandido, sem repetir a navegação por abas. Breadcrumb identifica página. Ctrl+K abre busca acessível inclusive no celular. No desktop, viagens e prioridades compartilham a primeira grade. No celular, prioridades antecedem os cartões de viagens, e indicadores formam uma grade 2×2. Placas das duas carretas, quando disponíveis, são visíveis na tabela, nos cartões e no resumo do rastreamento. A busca considera as duas placas. TV sem shell.

## 6. Components
Reutilizar Modal/Field/Button/Lookup/Toast/Skeleton e permissões existentes. Tabela paginada com seleção, ordenação, largura, ordem, fixação, totais e preferências persistidas. Células da matriz abrem drawer documental. Amanhã usa cabeçalho vermelho e fundo suave. Gráficos clicáveis e unidades explícitas. Presença física é distinta da filial atual declarada.

## 7. Motion & Interaction
Feedback de requisição e erro; nenhum botão decorativo. Indicadores têm transição de entrada quando o valor real muda; barras e colunas se animam na carga, e detalhes usam abertura suave. Desabilitar animações e transições sob prefers-reduced-motion. Atualizações operacionais por SSE e invalidação de cache; não simular progresso por tempo/GPS e não substituir números reais por contagens fictícias durante a animação.

## 8. Voice & Brand
Português brasileiro, rótulos logísticos claros, fontes e referência visíveis. Usar as duas logos oficiais locais. Não há foto logística com autorização comprovada: preservar solução gráfica até fornecimento da imagem adequada.

## 9. Anti-patterns
Não copiar os números, nomes, placas, horários ou GPS da imagem. Não usar total da viagem repetido para somar documentos. Não anunciar integração homologada sem acesso real. Não criar rotas vazias, dados de exemplo em produção, mapas que enviem coordenadas a terceiros, gradientes exagerados ou reconstruir os cadastros existentes.
