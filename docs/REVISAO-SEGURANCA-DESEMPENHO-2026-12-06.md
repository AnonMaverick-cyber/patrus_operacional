# Revisão de segurança e desempenho — 06/12/2026

## Escopo

Revisão direcionada de autenticação, autorização por filial, CSRF/origens,
anexos, SQL, dependências de produção e entrega dos arquivos da interface.
As alterações foram aplicadas sobre o trabalho local existente.
Não representa um pentest completo nem uma medição de latência com a base real.

## Correções aplicadas

- **Dependências:** atualização de `cross-spawn` para 7.1.2 para eliminar os alertas de
  injeção de comandos/argumentos no Windows; atualização de `tar` para 8.1.3,
  usada nos backups. Essa série exige Node.js 22+, compatível
  com o Node.js 24 recomendado no projeto.
- **Limitação de tentativas:** a tabela em memória agora tem capacidade máxima
  de 50 mil chaves e limpeza periódica. Antes, após 10 mil chaves, cada chamada
  percorria toda a tabela, que continuava crescendo com chaves ativas.
  Ao atingir a capacidade, novas chaves são rejeitadas sem apagar bloqueios
  existentes. Excesso de tentativas retorna HTTP 429.
- **Troca de senha:** limite por usuário antes de executar Argon2; a transação
  confere novamente a conta e o hash, impedindo uma troca baseada em uma senha
  que tenha sido substituída por outra operação concorrente.
- **Interface:** arquivos gerados pelo Vite com hash no nome recebem cache
  imutável por um ano. HTML e arquivos sem hash continuam sujeitos a
  revalidação, permitindo receber novas versões do portal. A API continua
  usando `no-store`.

## Auditoria de dependências e instalação

`npm audit --omit=dev` passou de **8 alertas (1 crítico, 1 alto e 6 moderados)**
para **zero vulnerabilidades conhecidas** na execução final.

O ExcelJS foi mantido em 4.4.0. Overrides direcionados atualizam `glob` para
14.0.7 na cadeia archiver-utils e `unzipper` para 0.12.5 na cadeia ExcelJS.
Testes verificam exclusões absolutas em diretórios contendo chaves e
escrita/leitura em streaming de 2 mil linhas XLSX, incluindo estilos.

`main.py` e `python main.py --preparar-servidor` usam `npm ci`, preservando o lockfile
auditado. Para recalcular dependências, usar npm 12.2.3 ou posterior:
npm 11.12.1 ignorou overrides de workspaces durante a atualização incremental;
npm 12.2.3 reconheceu a árvore corrigida.

O limitador é local ao processo: implantações com vários processos precisam
de contadores compartilhados para manter um limite global.

## Verificação

- Build completo da API e interface: aprovado.
- Verificação HTTP dos arquivos compilados: asset com hash recebeu cache
  imutável; raiz e rota SPA receberam `no-cache`.
- Testes adicionados para expiração, HTTP 429, capacidade máxima e preservação
  do limite por IP ao liberar o contador de uma conta.
- Microbenchmark local: 5 mil consultas sobre 10.001 chaves ativas passaram
  de aproximadamente 207 ms para 0,34 ms no trecho do limitador. É uma medição
  sintética desse componente, não um ganho equivalente no portal inteiro.
- Suíte da API: 136 testes passaram e 3 foram ignorados (21 arquivos),
  incluindo backup/restauração em ambiente isolado.
- Os testes adicionais de segurança e compatibilidade de planilhas passaram.
  Total validado: 136 testes aprovados, 3 ignorados na API.
- A suíte E2E encontrou e corrigiu a rotação incompleta da TV: a paginação
  usava o número de linhas-resumo do painel em vez da quantidade real de
  viagens. Agora a rotação percorre todas as viagens, inclusive em 4K.
- Busca de Não Embarcados: atualização imediata da URL e atraso somente na
  consulta ao servidor; limpar filtros remove busca, regra e paginação numa
  única navegação, impedindo restauração por timers antigos.
- Suíte E2E completa: **68 testes passaram** em 3,1 minutos.

Para medir a próxima etapa de otimização, coletar duração e planos de execução
das consultas do dashboard/torre com volume representativo. A revisão observou
consultas paralelas e carregamento lazy de páginas já existentes; mudanças
nas consultas exigem preservar a reconciliação e as regras operacionais.
