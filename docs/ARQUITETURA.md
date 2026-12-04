# Arquitetura e situação da entrega

O servidor executa diretamente no Windows, por main.py, iniciar-servidor.cmd ou npm.cmd start. Node.js serve React e a API NestJS na mesma porta. PostgreSQL persiste os dados e pode ser o banco nativo local ou um servidor corporativo autorizado. Os clientes utilizam o navegador na rede interna.

## Domínios e integridade

- auth.ts, access.ts, account.ts e mfa.ts: Argon2id, sessões opacas, primeiro acesso, recuperação, CSRF, limites de tentativas, permissões, contexto de filial e autenticador TOTP. Os segredos MFA são criptografados e omitidos das consultas e da auditoria.
- ledger.ts, returns.ts, operations.ts e compensations.ts: transações Serializable, idempotência, versões e movimentações auditadas. Previsões e retornos em trânsito reservam alocações sem baixar a dívida; o recebimento físico realiza a baixa. Cancelamentos liberam reservas e revertem a expedição quando necessário.
- queries.ts e analytics.ts: filtros, faixas de atraso, séries diárias/semanais/mensais, saldos brutos e extratos por data. O histórico usa a data efetiva do lançamento, preservando a data real da auditoria.
- imports.ts e import-history.ts: abas e cabeçalho selecionáveis, mapeamento, prévia, erros, cadastros, equipamentos, saldos e histórico encadeado. Cada lote utiliza os mesmos serviços operacionais dentro de uma transação.
- reports.ts, report-catalog.ts e pdf-report.ts: relatórios especializados, filtros, quantidades numéricas em XLSX, totalizadores, CSV e PDF com logo, identificação e páginas. Colunas extensas são distribuídas em páginas adicionais; textos longos recebem complemento.
- notifications.ts e jobs.ts: alertas periódicos com preferências e deduplicação, agenda de backup e teste de restauração por administrador.

Os razões de estoque, obrigações e auditoria são protegidos por gatilhos contra UPDATE/DELETE. Suas projeções são atualizadas na mesma transação. Correções usam lançamentos inversos. As migrations preservam chaves estrangeiras, restrições e índices.

AVAILABLE representa estoque utilizável. DRIVER, TRANSIT, EXTERNAL e INVESTIGATION acompanham custódia ou localização externa. RETURN_TRANSIT representa devolução expedida sem baixa da obrigação. Quarentena, manutenção e danificados ficam separados. A localização externa na origem acompanha a custódia no destino: não some todas as localizações de todas as filiais como se representassem um inventário físico global único. Dívida e estoque são dimensões distintas.

Cada confirmação crítica recebe Idempotency-Key. Repetir a mesma solicitação devolve a resposta anterior; reutilizar a chave com outro conteúdo é rejeitado. Reservas, devoluções, compensações e baixas administrativas disputam o mesmo saldo sob controle transacional. Edições verificam a versão para rejeitar sobrescrita concorrente.

## Fluxos disponíveis

Saídas, retornos parciais, FIFO validado no backend, distribuição manual autorizada, qualidade, inventários, ajustes, aquisições, reservas, manutenção e descarte de paletes, baixas administrativas aprovadas, estornos e cancelamentos. Transferências nos dois sentidos, cadastro por SSA de expedição comprovada de outra unidade, recebimentos, divergências, devoluções planejadas/expedidas/conferidas, saldos históricos e compensação sem movimento físico fictício.

Cadastros e perfis operacionais, usuários com concessões por filial, cobranças com histórico e preparação de mensagem, anexos privados, notificações configuráveis, exportações, importações, manutenção recorrente de equipamentos com checklist e QR Code por câmera ou foto. Permissões são verificadas no backend e aplicadas também ao menu.

O scanner corporativo pode ser conectado por FILE_SCANNER_PATH e FILE_SCANNER_ARGS. Executa localmente sem shell; erro impede salvar o anexo. Sem scanner configurado continuam ativos os limites de formato, tamanho e autorização. Arquivos não são enviados a análise externa.

## Migração e implantação

A planilha fornecida está criptografada e não foi migrada. Não foram presumidas abas ou colunas. Após obter a cópia desbloqueada, o administrador deve mapear e conferir os dados reais.

Para pendências, escolha histórico detalhado ou saldos consolidados de implantação; o sistema rejeita misturar esses modos. O estoque físico inicial é independente. Na reprodução histórica, sua data-base deve ser anterior ao primeiro evento; são rejeitados movimentos que deixariam estoque histórico negativo. Registros já importados são detectados também em outro arquivo.

Veja VALIDACAO.md para os testes locais. A implantação na Patrus depende de dados e corte conferidos, computador autorizado, DNS/IP, firewall, certificado, perfis aprovados, retenção, destino separado para backups e dimensionamento no servidor real. A recuperação de senha usa SMTP quando configurado; as cobranças permitem preparar/copiar mensagens e baixar extratos sem envio automático.

O módulo SSA inclui torre de controle, importação logística, pátio, docas e agendamentos. Apisul possui contingência manual e coleta local configurável; a conexão com a fonte corporativa depende da configuração e homologação descritas no manual operacional. Benner permanece como expansão futura. A interface usa componentes próprios, CSS responsivo, Lucide, TanStack Query/Table, React Hook Form, Zod e Recharts.

## Integração das viagens de paletes

O dashboard de paletes utiliza o razão físico e de obrigações em `/api/dashboard`. Saídas, transferências, devoluções, inventários, ajustes, compensações, cobranças e relatórios utilizam os serviços transacionais descritos acima. O menu apresenta os respectivos cadastros e operações conforme as permissões do usuário.

Os registros de viagens existentes continuam acessíveis em `/viagens` e suas páginas subordinadas, utilizando `PalletTrips.tsx` e `/api/pallet-trips`. Uma mesma referência de viagem ou RPS é conferida entre esses registros e os documentos de estoque para impedir duplicação entre os fluxos. Devoluções de documentos que movimentam estoque exigem a conferência física, a classificação de qualidade e as alocações em `/returns`. A prestação simplificada fica restrita às viagens do seu próprio registro.

Os indicadores de transferências enviadas/recebidas filtram a filial da sessão; o indicador de pendências exclui viagens quitadas, canceladas e estornadas. A manutenção de paleteiras carrega seus equipamentos pelo cadastro individual. O servidor distingue `/api` e `/api/` da página `/apisul`, permitindo abrir o monitoramento diretamente pelo navegador.
