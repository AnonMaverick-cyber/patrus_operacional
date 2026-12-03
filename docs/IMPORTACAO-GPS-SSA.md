# Correção da importação e GPS por placa — 25/11/2026

## Importação diária

O erro observado nas tentativas reais era a exigência das abas `base` ou `RELATÓRIO BENNER`. Os arquivos novos utilizam `luiz` (66 colunas) e `RESUMO.24.112` (60 colunas). A migration `202611250013_import_variants` permite preservar o formato de origem, os campos adicionais e as identidades alternativas dos documentos.

O importador reconhece os cabeçalhos e seus contextos, sem depender da posição absoluta de todas as colunas. CGC/CPF continua associado ao cliente correspondente; os dois motoristas continuam associados aos respectivos contextos de viagem. Estruturas ambíguas são recusadas. Para arquivos com várias abas sem nome conhecido, informe a aba no formulário.

| Arquivo validado integralmente | Linhas de dados | Documentos únicos | Volumes informados | Particularidades |
|---|---:|---:|---:|---|
| RESUMO.24.11..xlsx | 12.131 | 12.131 | 68.435 | 60 colunas; cinco campos originais ausentes |
| base 25.11.xlsx | 13.346 | 11.648 | 65.113 | 66 colunas; 774 documentos com várias NFs; 1.698 linhas consolidadas; 97 RPS sem volumes |

As linhas finais de totais são excluídas. A consolidação por NF só ocorre na exportação explicitamente detalhada, com números/séries distintos e concordância dos demais campos do documento. Volumes, pesos e valor das NFs são somados; frete e ICMS não são somados por NF. As linhas originais e os campos adicionais ficam preservados no documento. Divergências de status, motorista, veículo ou identidade continuam bloqueando a publicação.

Quantidades ausentes permanecem nulas e aparecem como aviso. Totais somam somente valores conhecidos. Não se transforma a falta de informação em uma quantidade física confirmada.

A modalidade padrão inclui novos documentos e atualiza somente os correspondentes. Documentos ausentes permanecem ativos. Campos não incluídos na nova planilha preservam o último valor conhecido. Campos presentes e vazios representam o vazio enviado pela fonte. A chave fiscal válida tem precedência; identidades compostas alternativas são registradas sem duplicação. Identidades que apontem para documentos diferentes são bloqueadas.

A prévia mostra novos, alterados, sem alteração, referências antigas, campos ausentes, campos adicionais e inconsistências. Os números são recalculados na publicação. O processamento mantém versões anteriores e eventos operacionais locais. Uma versão histórica não regride o estado atual; restauração recompõe os campos em ordem de referência.

O reenvio do mesmo arquivo de um lote que falhou reinicia o processamento. Um arquivo já publicado com a mesma referência, modalidade e aba não gera nova publicação. Para incorporar informação realmente mais recente, informe sua data de referência real.

## Apisul: duas consultas complementares

O coletor local autorizado continua usando a Visão Logística para delimitar as viagens SSA e obter distância, ETA e dados da viagem. Duas leituras verificam a estabilidade das identidades; mudanças normais de posição entre elas não invalidam a captura mais recente.

A Visão Frota (`https://novoapisullog.apisul.com.br/VisaoFrota`) é consultada por placa, usando os controles efetivamente observados no site. Foram verificados `txtPlacaFiltro`, `ctl00_MainContent_btnPesquisar`, a grade `gridListVeiculos` e as colunas Placa, Últ. Pos., Localização, Latitude e Longitude. A consulta passa pelo login e pelos filtros normais do fornecedor; não utiliza endpoint de API presumido.

As placas das carretas e do cavalo são consultadas sequencialmente. A posição da carreta tem preferência quando disponível; o cavalo funciona como alternativa explícita. O portal mostra a placa efetivamente consultada. A linha retornada deve corresponder exatamente à placa solicitada. Paginação incompleta, coordenadas inválidas, data fictícia de 1900 ou resultados conflitantes não são publicados como GPS válido.

O horário exibido é o horário GPS da fonte, interpretado em America/Bahia. Horário da captura e horário da posição são informações distintas. A localização do veículo não confirma presença física, descarga ou progresso de descarga.

As consultas possuem orçamento de execução; placas não consultadas recebem indicação de pendência e têm preferência nas próximas execuções por uma fila privada em `storage/apisul/fleet-queue.json`. Uma falha individual preserva a última posição válida do mesmo veículo e sinaliza a pendência. O GPS anterior não é transferido automaticamente para uma carreta diferente.

## Configuração e execução

- `APISUL_TI_AUTHORIZED=true` e `APISUL_ENABLED=true` habilitam a coleta já autorizada.
- `APISUL_PYTHON_EXECUTABLE`: use um caminho interno ao projeto ou deixe vazio para usar `.venv`.
- `APISUL_SOURCE_DB=./storage/apisul/snapshot.sqlite`: captura SQLite local para o modo corporativo. A data original da publicação é preservada.
- `APISUL_FLEET_ENABLED=true`: habilita a consulta de coordenadas por placa.
- `APISUL_SYNC_INTERVAL_MINUTES=5`: intervalo padrão, ajustável no painel administrativo. O servidor precisa permanecer ativo.
- Cadastre as credenciais no painel de integrações. O portal as armazena criptografadas no PostgreSQL.

Em um clone novo no Windows, use o interpretador do coletor para executar `python -m pip install -r scripts/requirements-apisul.txt`. No PowerShell, defina `$env:PLAYWRIGHT_BROWSERS_PATH="$PWD/.local/apisul-browser"` e execute `python -m playwright install chromium`. Deixe `APISUL_PYTHON_EXECUTABLE=` vazio para essa detecção. Com autorização da TI, ajuste os dois sinalizadores acima no `.env` do novo computador, reinicie o portal e salve a configuração antes de clicar em **Sincronizar agora**.

Para preparar manualmente com o Python da `.venv`:

```powershell
& .\.venv\Scripts\python.exe -m pip install -r scripts/requirements-apisul.txt
$env:PLAYWRIGHT_BROWSERS_PATH = Join-Path (Get-Location) '.local/apisul-browser'
& .\.venv\Scripts\python.exe -m playwright install chromium
```

O agendador verifica as execuções a cada minuto e respeita o intervalo configurado, exclusão mútua e novas tentativas progressivas. Não há promessa de transmissão contínua pelo fornecedor: a fonte é consultada periodicamente. Após a conclusão de uma coleta, SSE informa os painéis conectados; eles buscam o resultado sem F5. O horário real da posição continua visível.

O mapa atual é uma grade local de latitude/longitude. Não envia rastreamento a fornecedores de mapas externos. Uma base cartográfica corporativa poderá ser adicionada quando disponibilizada e autorizada.

## Validação

- 106 testes de API aprovados, incluindo PostgreSQL real, arquivos fornecidos, UPSERT, referências históricas, restauração, autoridade de fontes, GPS preservado e mudança do cursor SSE. Um teste de carga optativo permanece desativado na suíte comum.
- Sete testes do parser da Visão Frota aprovados: placa, cabeçalhos, coordenadas, horário GPS, paginação, conflito e ausência de resultado.
- Oito fluxos de interface aprovados no Edge; compilação TypeScript/React aprovada.
- Login autorizado e duas consultas reais por placa retornaram coordenadas e horários GPS válidos nesta revisão. Isso comprova o fluxo observado, sem garantir a disponibilidade futura do fornecedor.
- Coleta completa com seis viagens SSA e seis GPS válidos confirmada; uma segunda execução iniciada automaticamente pelo agendador concluiu às 12:19:49 de Salvador, também com GPS para as seis viagens. Os backups operacionais de antes e depois da migration foram restaurados e conferidos em bancos temporários.
- Backup criptografado do banco operacional realizado antes da aplicação da migration e do reinício; restauração conferida em banco temporário. Foi corrigida a inclusão de migrations pendentes no backup lógico: a recuperação reconstrói somente o esquema efetivamente aplicado, conferindo os checksums. Arrays PostgreSQL também são restaurados com seu tipo correto. As tentativas recentes dos dois arquivos foram recuperadas para **prévia**, mantendo a referência originalmente informada pelo usuário. A publicação depende da confirmação da prévia no portal.

Análise de trabalho do PyCharm executada nas fontes alteradas. Foram corrigidas as referências estáticas ao plugin externo opcional e os avisos introduzidos nas rotinas de importação e de arquivamento de migrations. Permanecem avisos preexistentes sobre o nome português da chave `Ocorrências` em `Insights.tsx` e sobre exceções capturadas localmente nas rotinas de backup; não houve supressão de inspeções. O retorno do IDE lista arquivos com diagnósticos, sem atestar individualmente todas as fontes sem aviso.
