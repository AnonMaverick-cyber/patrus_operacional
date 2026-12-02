# Correções do Portal Operacional Patrus SSA

Implementação baseada na [revisão e no mega prompt](MEGA-PROMPT-CORRECAO.md). A validação ocorreu no Windows, com PostgreSQL descartável, Node.js 24, Edge e o interpretador Python do projeto.

## Resultado por etapa

| Etapa                    | Entrega                                                                                                                                                                                                                                                                                                                                                             | Verificação                                                                                                                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Ambiente e recuperação   | Testes provisionam um PostgreSQL e armazenamento por execução. O setup usa o modelo de ambiente. A API valida variáveis antes de o inicializador migrar, configura o cookie segundo a origem HTTPS e restringe o Swagger de desenvolvimento ao loopback. A agenda de backup persiste cada tentativa e confirma o artefato antes de registrar sucesso.               | [Modelo](../.env.example), [executor](../scripts/test-runner.mjs), [configuração](../apps/api/src/config.ts), [regressão de backup](../apps/api/src/ssa/completion.test.ts)                            |
| Dados e operação         | Lotes mostram fila, processamento, retomada e expiração. Conflitos preservam a prévia e voltam com mensagem de erro. A publicação automática verifica a permissão do responsável. A agenda tem totais por dia e detalhe paginado. A origem da nova captura Apisul fica registrada. SSE compartilha a consulta por filial e sinaliza os conjuntos de dados afetados. | [Importação](../apps/api/src/ssa/import-service.ts), [agenda](../apps/api/src/ssa/care.ts), [eventos](../apps/api/src/ssa/operations-controller.ts), [saúde](../apps/web/src/ssa/SystemHealth.tsx)     |
| Interface                | A Torre móvel apresenta filtros e relação antes dos gráficos. Indicadores e análises podem ser expandidos conforme a tarefa. Prioridades e avisos de sincronização receberam contraste por tema. O calendário tem resumo do intervalo, e alertas zerados usam destaque neutro.                                                                                      | [Torre](../apps/web/src/ssa/TowerTable.tsx), [calendário](../apps/web/src/ssa/AppointmentCalendar.tsx), [axe no E2E](../tests/visual-audit.spec.ts)                                                    |
| Organização e desempenho | O painel de backup ganhou módulo e contrato tipado. O leitor QR carrega ao abrir a ação e libera a câmera se o diálogo for fechado durante a inicialização. O cálculo de risco de agenda compartilha as consultas de contexto por requisição. Os módulos de gráficos e de escalas foram divididos. Instalação, operação, papéis e recuperação foram atualizados.    | [Painel](../apps/web/src/BackupPanel.tsx), [câmera](../apps/web/src/QrScanner.tsx), [agenda](../apps/api/src/ssa/appointment-risk.ts), [build web](../apps/web/vite.config.ts), [triagem](OPERACAO.md) |

## Verificações e medições

- A compilação e os 140 testes da rodada completa da API passaram, incluindo publicação de 200 mil documentos sintéticos. O ensaio adicional de migração também passou. Os 7 testes Python passaram. A checagem npm, incluindo ferramentas de desenvolvimento após atualizar Vitest, retornou zero alertas no registro consultado.
- O setup em diretório limpo gerou configuração e chaves e preservou o arquivo na repetição. A simulação de configuração HTTPS aceitou proxy explícito e rejeitou origem HTTPS sem proxy ou TLS nativo.
- O cenário de agenda verificou 102 janelas em dois dias, com 101 no primeiro dia e o registro do segundo visível no resumo. Os testes também cobrem revogação de importação, disputa pelo uso de uma doca, evento SSE, falha e nova tentativa de backup e restauração do arquivo criptografado.
- O ensaio de atualização partiu das 18 migrations anteriores. O inicializador de migrations gerou o backup criptografado antes de aplicar os dois novos arquivos. Os registros antigos de filial, backup e Apisul foram preservados. O verificador restaurou a cópia em banco descartável e confirmou os registros e as 18 migrations originais. [Teste de atualização](../apps/api/src/ssa/completion.test.ts)
- Os 14 testes finais no Edge passaram. O navegador percorreu 60 rotas em três larguras e a Torre em 12 tamanhos até 3840 px. O axe avaliou 15 telas ou estados de tema em desktop e retornou zero violações. O baseline registrava 21 ocorrências de contraste. As capturas e métricas podem ser consultadas em `.local/ui-audit/correcao-mega-prompt/`.
- O build passou de um módulo de gráficos de 503,04 kB minificados para módulos de 427,89 kB e 75,31 kB. A soma transferida pelos gráficos é semelhante. O módulo principal de gráficos ficou abaixo do limite de aviso. O leitor QR tem entrada própria de cerca de 3,15 kB e carrega o decodificador quando solicitado.
- As medições de navegador são de laboratório, na máquina local, com dados de teste. Elas permitem comparar a próxima regressão. Medidas de rede corporativa, distribuição p50/p95 de carga concorrente e INP em uso real ainda exigem coleta representativa.
- Nas três navegações medidas por rota, a mediana do LCP ficou em 76 ms no Dashboard, 352 ms na Torre e 348 ms em Documentos. As medianas de CLS foram 0,045, 0,013 e 0,005 respectivamente. Esses valores se referem ao cenário local da suíte.
- Uma execução de navegador simultânea ao teste de carga teve um timeout de interface. A requisição de registro de viagem foi concluída no backend em cerca de 14,5 s. A rodada final de navegador foi feita separadamente para registrar o baseline funcional.

## Atualização e decisões de homologação

### Revisão visual ampliada de 27/11/2026

A revisão seguinte cobriu as 60 rotas do menu e da busca, além dos detalhes de uma viagem e de um documento com dados sintéticos. O Edge percorreu as 62 rotas a 320, 390, 768, 1024, 1440 e 1920 px. O axe verificou cada rota em claro e escuro a 390 e 1440 px, além do login, totalizando 249 verificações. A rodada registrou zero violações automatizadas, estouros horizontais de página, erros JavaScript ou respostas de API inesperadas.

- **Saída e retorno de paletes, cadastros e estoque.** As listas compartilhadas apresentam cartões no celular e mantêm as tabelas no desktop. Saldo, prazo e responsável ficam visíveis na saída. Seleção, detalhes, ações, exportação e ordenação continuam disponíveis. Os filtros de data ganharam rótulos visíveis e a busca ganhou espaço para a lupa.
- **Torre, dashboard e agenda.** A viagem e a expansão de detalhes têm controles independentes no celular. O gráfico de vencimentos oferece valores e links por prazo. O mês ocupa sete colunas também no celular, destaca o dia atual e permite abrir os dias com janelas. Os indicadores ficam disponíveis em uma seção expansível.
- **Navegação, administração e estados.** O seletor móvel oferece as páginas permitidas do módulo. A saúde do sistema agrupa fontes, importações, recuperação e armazenamento. A busca direta aceita um termo sem ficar presa em carregamento. Foram corrigidos contraste, alvos de toque, acesso por teclado às tabelas e seleção de arquivo de importação.

Para repetir a cobertura ampliada depois de compilar, execute no PowerShell:

```powershell
$env:UI_AUDIT_ALL = 'true'
$env:UI_AUDIT_FULL_WIDTHS = '320,390,768,1024,1440,1920'
npm.cmd run test:e2e
```

A suíte prepara sua base isolada e grava capturas e resultados em `.local/ui-audit/`. A aceitação com operadores, leitor de tela e equipamento físico do pátio segue pendente.

### Implantação e operação

- Na primeira rodada, o portal de operação permaneceu encerrado e o arquivo `.env` local foi ajustado para escutar em loopback no modo desenvolvimento. A revisão visual usou um servidor de teste em porta própria. Configurações e dados corporativos precisam passar pela janela aprovada de implantação. Use o procedimento de migration e reversão. [Implantação](IMPLANTACAO.md)
- Administração e TI devem confirmar DNS, TLS/proxy, SMTP, scanner, destino de backup, janela de restauração e RPO/RTO. Teste a câmera no dispositivo com a origem HTTPS definitiva. A leitura de imagem foi exercitada no Edge.
- A integração Apisul ao vivo e a ingestão automática Benner dependem de fonte e acesso autorizados. O operador deve homologar regras de prazo, feriados, exceções por cliente e docas, e validar as jornadas móveis com o equipamento e a rede do pátio. O histórico legado de captura Apisul continua acessível e informa quando a origem de coleta anterior não foi registrada.
- A separação de componentes foi incremental. As telas e formulários restantes podem ser divididos por domínio quando uma correção demandar mudança nesses módulos. A verificação operacional completa deve executar as jornadas do mega prompt com a equipe.
