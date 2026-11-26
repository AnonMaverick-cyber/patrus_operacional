# Auditoria de UX e responsividade

## Achados

- A Torre compartilhava a consulta de período com a exibição da matriz, sem opção independente para filtrar documentos por vencimento.
- As opções rápidas eram limitadas e não ofereciam uma visão compacta de todos os vencimentos.
- A matriz podia imprimir zeros e datas sem documentos, ocupando largura desnecessária.
- O configurador não permitia buscar colunas nem selecionar densidade ultracompacta ou ampliada.
- Os cards móveis repetiam potencialmente todas as colunas em uma lista extensa.
- O total geral aparecia em regiões redundantes da Torre.
- Preferências não cobriam fins de semana, datas vazias, zeros da matriz e colunas agregadas.
- Larguras e overflow eram tratados de forma dispersa; os limites de formulários, painéis e gráficos precisavam de regras globais.

## Ajustes aplicados

- Criado `responsive-system.css`, importado por último, com tokens institucionais, limites de largura, grids adaptáveis, rolagem confinada às tabelas, modais compatíveis com a viewport, regras para celular e suporte a movimento reduzido.
- Tabelas operacionais agora exibem cartões móveis resumidos, com os dados restantes em uma seção expansível.
- A Torre oferece intervalos rápidos diários, semanais, mensais e personalizados. A visualização de todos os prazos agrupa por mês para evitar centenas de colunas.
- O filtro de documentos por intervalo é separado das datas exibidas. `dueFrom` e `dueTo` são validados e aplicados à consulta operacional.
- Preferências salvas por visualização incluem cinco densidades, zeros, datas vazias, fins de semana e colunas antes/depois. O configurador busca colunas por nome.
- Removida a repetição do total geral e reduzido o rodapé inicial a um resumo de consulta.
- Corrigida a largura do formulário de login em telas estreitas; adicionados limites comuns para grids, filtros, formulários, modais, tabelas e gráficos.

## Limites da auditoria

- Chrome, Firefox e Safari dependem de executáveis disponíveis no ambiente de homologação.
- Escala do Windows e zoom do navegador variam por sistema operacional e são reportados conforme o ambiente usado nos testes.
- Screenshots e resultados ficam em `.local/responsive/`.
