# Validação local

## Docas e acompanhamento operacional

Compilação aprovada, **114 testes de API aprovados** (um teste de carga optativo desativado) e **nove fluxos Edge aprovados em 20,3 segundos** na porta isolada 3146. Inclui reservas concorrentes, consumo/cancelamento de reserva, reordenação da fila, autorização, TV sem nomes pessoais e operação das reservas no navegador. Veja [a revisão operacional](REVISAO-OPERACIONAL-SSA.md).

## Relação Operacional personalizada

Compilação aprovada, **112 testes de API aprovados** (um teste de carga optativo desativado) e **nove fluxos Edge aprovados em 17,6 segundos** na porta isolada 3144. Inclui partições de datas, totais de toda a consulta e da página, placas únicas, XLSX com ordem selecionada e resumo, persistência por usuário e painel lateral. Consulte [Relação Operacional SSA](RELACAO-OPERACIONAL-SSA.md).

## Importação diária e GPS por placa — 25/11/2026

Compilação aprovada, **106 testes de API aprovados**, sete testes Python do parser de GPS aprovados e oito fluxos Edge aprovados (17,3 segundos, porta isolada 3136). A importação dos arquivos reais de 24/25 de novembro foi validada em PostgreSQL de teste; as tentativas que falharam no portal foram recuperadas para prévia, sem publicação automática. Backup criptografado realizado e migration `202611250013_import_variants` aplicada no servidor local.

A coleta real completa Apisul confirmou seis viagens SSA com GPS válido para as seis viagens, usando a Visão Frota por placa e a Visão Logística para o escopo. Consultas de carretas sem posição usam o GPS do cavalo com identificação explícita da placa consultada. Intervalo configurado: cinco minutos; SSE avisa os painéis após a coleta. Consulte [a documentação desta correção](IMPORTACAO-GPS-SSA.md).

Os registros abaixo correspondem às validações anteriores e conservam suas contagens e limites históricos.

## Complementação das pendências — 25/11/2026

- Compilação da API e da interface aprovada.
- Suíte atual: **101 testes aprovados**, um teste de carga optativo desativado por padrão, em 11 arquivos. A carga de 200 mil documentos permanece coberta pela execução específica registrada anteriormente.
- Edge: **oito testes aprovados em 18,9 segundos**, porta isolada 3129 e resultados em `.local/ssa-completion-final`. O novo fluxo importa documento, registra providência, armazena/baixa evidência privada, confere sugestão de agenda, preserva retrato e salva a política de pausa excessiva.
- Testes adicionais em PostgreSQL verificam destinatários por filial, atribuição, sugestões sem inferir ano, ritmo descontando pausa, snapshot preservado, deduplicação/recorrência/escalonamento, arquivos falsos, autorização, regras de cliente, categorias de ocorrência e resumos por horário.
- Backup criptografado com evidência SSA restaurado em banco temporário; conferência de hashes, tabelas e anexos aprovada. A restauração lógica foi ajustada para nomes de colunas com dígitos e para restaurar os valores das sequências.
- Migrations novas: `202611250011_ssa_completion` e `202611250012_ssa_attachments`. Não se trata de substituição da arquitetura ou remoção dos fluxos de paletes.

Veja [a matriz de atendimento e as dependências externas](PENDENCIAS-SSA.md). Os ensaios usam schemas e arquivos de teste. Nenhuma integração corporativa externa foi acionada.

## Torre SSA — 25/11/2026

- `npm.cmd run build`: aprovado, API TypeScript e interface React. Permanecem avisos do Vite sobre anotações do Zod e tamanho de bundles; não são falhas de compilação.
- `npm.cmd test`: **90 testes aprovados, um teste de carga desativado por padrão**, em dez arquivos. PostgreSQL local com schemas de teste. Inclui prazos, histórico, importação real, concorrência de docas, SSE, autoridade das fontes, procedimentos, permissões e fluxos existentes de paletes.
- Execução específica com `SSA_LOAD_TEST=true`: **sete testes de importação aprovados**, incluindo publicação de 200.000 documentos e 1.400.000 volumes gerados exclusivamente para teste. O caso de carga levou aproximadamente 61 segundos nesta máquina; não representa dimensionamento do ambiente corporativo.
- Edge: **sete testes aprovados** em 27,8 segundos, com `E2E_PORT=3124` e resultados em `.local/ssa-final-e2e-3124`. Abrange estoque/retorno, viagem mista, navegação e celular, login, manutenção/QR, transferência e importação SSA com publicação, prazo de amanhã, histórico e exportação XLSX do catálogo operacional.
- O teste de navegação percorre rotas pelo histórico do navegador sem repetir a carga completa de sessão e cadastros. Os outros fluxos mantêm acessos diretos. O limite de requisições da API permanece em vigor.
- Corrigidos o menu móvel que interceptava cliques, a tipagem dos indicadores/gráficos, a apresentação dos eventos reais e das alterações de prazo, a disponibilidade do catálogo de relatórios e o reconhecimento do QR exportado. A leitura tenta o detector comum de imagem e, quando necessário, o detector de QR puro.
- O servidor de teste pode usar `E2E_PORT` para separar schema, conta temporária, armazenamento e cópia estável do frontend. A cópia evita que compilações simultâneas removam arquivos servidos durante o ensaio. `WEB_DIST_PATH` é uma configuração do servidor, não um caminho aceito do usuário; o fallback serve exclusivamente o index fixo.

As planilhas foram analisadas localmente; ver [fontes, mapeamento e cobertura](SSA-IMPLEMENTACAO.md). Nenhuma credencial ou integração corporativa foi presumida. Os testes não atestam homologação integral dos 36 grupos de requisitos nem operação Apisul real. As seções abaixo são registros anteriores, com contagens e arquitetura correspondentes àquelas execuções.

## Execução nativa confirmada

Em 24/11/2026 às 23h20, um backup criptografado do schema de testes foi restaurado no PostgreSQL nativo. O verificador confirmou banco, saldos e anexos. O relatório local foi gravado em `.local/completion-backups/patrus-2026-11-25T02-20-01-449Z.pbackup.verified.json`.

Após remover a configuração de Docker, `npm.cmd run build` e `npm.cmd run test:e2e` passaram no Windows. Os seis testes do Edge executaram a API e a interface pelo `scripts/server.mjs`, usando PostgreSQL local e schema de teste. A conexão local configurada utiliza `127.0.0.1:54329`. Para iniciar o portal, use `node scripts/server.mjs` ou execute `main.py` no PyCharm.

## Adequação ao controle completo de paletes

- API com PostgreSQL real em schemas de teste, 64 testes aprovados na suíte comum. O ensaio adicional de 200.000 documentos e 1.400.000 volumes também passou, com publicação em aproximadamente 96 segundos nesta máquina. A execução com carga aprovou os cinco testes de importação.
- Edge com seis testes aprovados, incluindo estoque inicial de 100, saída física de 50, retorno conferido de 30, estoque disponível de 80, obrigação remanescente de 20 e exportação XLSX de estoque.
- Navegação exercitada nos módulos de estoque, tipos, inventários, ajustes, RPS, divergências, compensações, cobranças, viagens e torre SSA. O ensaio também verifica o menu no celular.
- Referências de viagem e RPS conferidas entre o controle de viagens e o razão físico. O backend rejeita a prestação simplificada sobre um documento que exige devolução física conferida.
- A execução adotada é nativa no Windows: Node.js e PostgreSQL local persistente, iniciados por `node scripts/server.mjs` ou pelo `main.py` no PyCharm. Os arquivos e as instruções de implantação em Docker foram removidos conforme solicitado. Os ensaios anteriores nesse ambiente não atestam a recuperação do servidor nativo; consulte o registro de recuperação local abaixo.
- Auditoria npm das dependências de produção executada com zero vulnerabilidades reportadas.
- Análise de trabalho do PyCharm solicitada para 13 fontes alteradas, incluindo o inicializador administrativo com validade configurável da senha provisória. Permanecem avisos anteriores de imports sem uso e inferência de retorno em chamadas de teste. A resposta não detalhou individualmente todas as fontes. A análise integral do IDE permanece sem atestado de limpeza. TypeScript, testes e execução real dos fluxos acima foram aprovados.

A implantação corporativa ainda depende da planilha desbloqueada, inventário e corte conferidos, perfis aprovados, SMTP, certificado, rede e destino de backup da empresa. As logos locais existentes foram preservadas. A fotografia institucional autorizada para o login precisa ser disponibilizada pelo responsável.

## Retomada noturna — integração de viagens e SSA

- Compilação da API e da interface aprovada. Permanecem os avisos de anotações do pacote Zod durante o Vite.
- Suíte comum: 63 testes aprovados e um teste de carga desativado por padrão, em schemas de teste.
- Carga explícita: cinco testes de importação aprovados, incluindo publicação de 200.000 documentos gerados para teste e 1.400.000 volumes. O caso de carga levou aproximadamente 58 segundos nesta máquina; isso não representa dimensionamento do servidor corporativo.
- Edge: cinco testes aprovados. Cobertura atual: viagem mista de 50 paletes com retornos de 35 e 15, histórico dos abatimentos, exportação PDF de motoristas, transferência com baú/RPS/destinatária, manutenção com recorrência e QR, login, navegação nas áreas SSA e layout móvel.
- Corrigida a integração das telas de viagens com a API vigente, a busca de equipamentos de manutenção e o acesso direto à página `/apisul`. Os testes de navegador passaram a exercitar os fluxos atuais de viagens, substituindo os cenários de escrita antigos desativados.
- Análise de trabalho do PyCharm: oito fontes consultadas (`App.tsx`, `portal-modules.tsx`, `advanced-forms.tsx`, `forms.tsx`, `main.ts`, `pallet-trips.ts`, `pallet-trips.test.ts`, `portal.spec.ts`). O IDE retornou avisos `ES6UnusedImports` já existentes nos três primeiros arquivos; nenhuma supressão ou limpeza fora do escopo foi aplicada. As demais consultas retornaram listas vazias, sem detalhamento individual por arquivo; não se declara análise integral limpa do IDE.

Os registros abaixo descrevem validações anteriores e incluem fluxos legados. Esta retomada não acessou fontes corporativas externas nem alterou o firewall.

- Compilação TypeScript da API e frontend: aprovada.
- Testes unitários e de integração: **47 aprovados**, utilizando PostgreSQL real em schema exclusivo.
- Testes de navegador: **5 aprovados** no Microsoft Edge, utilizando o servidor nativo que serve API e interface na mesma porta.
- Fluxo verificado pelo navegador: cadastro de tipo, motorista e veículo, entrada inicial aprovada, saída de 50, retorno de 35 e pendência de 15; relatório PDF real.
- Navegação em todos os módulos e layout de celular de 390 px: aprovados.
- Concorrência: duas devoluções competindo pelo mesmo saldo e duas saídas competindo pelo mesmo estoque não produziram saldo negativo ou baixa duplicada.
- Transferências: expedição, confirmação de 95/100, divergência de 5, resolução, devolução parcial e retorno em trânsito verificados.
- Autorização: primeiro acesso, sessão revogada, senha expirada, conta inativa, CSRF, permissões, isolamento de filial e anexo privado verificados.
- Recuperação: backup criptografado de schema de teste com documentos, saldos, razão, auditoria e anexo restaurado em banco temporário. Contagens, hashes de estoque/obrigações e conteúdo do anexo coincidiram. Foi utilizado o modo lógico local, pois pg_dump não está instalado nesta máquina.
- Auditoria de dependências de produção: sem vulnerabilidades informadas no resultado obtido após as atualizações.
- `main.py`: compilação Python e verificação do PyCharm sem erro reportado. O PyCharm informou diagnóstico de build limitado; a execução nativa também foi exercitada pelo teste de navegador.

A rede interna da Patrus não foi acessada por esta validação. Firewall, DNS, permissões do computador servidor, certificado corporativo, entrega SMTP e dados reais de implantação dependem da configuração e homologação no ambiente de destino. A planilha criptografada original não foi migrada. Veja ARQUITETURA.md para o que ainda requer complementação antes da utilização corporativa integral.

## Retomada da validação

- API: 47 testes aprovados com PostgreSQL real no schema patrus_test.
- Navegador: 5 testes aprovados no Edge, incluindo cadastro/estoque/saída/retorno/PDF, navegação e celular, login, manutenção recorrente com checklist e QR por imagem, e transferência com devolução em trânsito.
- Compilação TypeScript e Vite aprovada. O Vite emite avisos sobre comentários de anotação no pacote Zod, sem impedir a geração.
- O limite de requisições se aplica a /api; arquivos e rotas da interface deixam de consumir a cota. O teste de regressão confirma que a API continua retornando 429 ao atingir seu limite.
- A busca de manutenção encontra o código e o patrimônio do equipamento, preservando o isolamento por filial. Fotos locais do QR são permitidas pela diretiva img-src da CSP.
- Análise do IDE: trabalho, seis arquivos (apps/api/src/main.ts, apps/api/src/queries.ts, apps/api/src/portal.test.ts, tests/portal.spec.ts, apps/web/src/forms.tsx e apps/web/src/completion.css). Removidos imports/variáveis sem uso (ES6UnusedImports e JSUnusedLocalSymbols). Resultado final: três avisos JSVoidFunctionReturnValueUsed em portal.test.ts, nas expressões headers.get, Reports.export e Date.toISOString, fora das alterações desta retomada. Não foram suprimidos. A compilação TypeScript e os testes dessas expressões passaram.
- O build do PyCharm informou sucesso com diagnósticos limitados; os comandos nativos acima forneceram a validação executável.
- Foram observadas alterações simultâneas em módulos adicionais. Este registro cobre os fluxos exercitados acima e não atesta a conclusão desses módulos adicionais.
