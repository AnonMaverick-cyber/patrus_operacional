# Manual operacional

## Transferências saindo de SSA

Em **Operacional → Torre de controle → Mercadorias em transferência**, selecione **Saindo de SSA** para acompanhar as viagens cuja linha atual começa em SSA. A consulta apresenta destino final da linha, carretas, puxador, motorista, status informado e documentos vinculados. Clique na quantidade de documentos para abrir a relação no pop-up. Busca, destino e status recalculam os totais gerais da consulta, incluindo todas as páginas.

O acompanhamento usa a viagem atual do Resumo de Entregas e os documentos ativos sem entrega informada. Documentos da mesma viagem que estejam sem linha também entram na contagem e recebem indicação. Composições ou linhas diferentes na mesma viagem exigem conferência. Os totais representam os vínculos disponíveis na base publicada. A referência de cada viagem permite conferir a atualização da informação.

## Torre de Controle Operacional — Patrus SSA

Use o contexto SSA da sessão corporativa. Em Importação e atualização de bases, selecione a planilha. O envio começa imediatamente. O portal usa a data de modificação interna do Excel ou o horário de gravação interna do pacote XLSX (em Salvador) quando disponível e, nos demais arquivos, a data de modificação do original informada pelo navegador. Um lote automático anterior à última publicação operacional entra como histórico. O nome e o login da pessoa autenticada ficam gravados no lote. Após a publicação, consultas e restaurações usam o PostgreSQL e a cópia de processamento é descartada. O portal valida todo o arquivo antes da publicação automática. Reconhece os campos pelo cabeçalho e bloqueia o lote se a ordem mudar no meio da planilha, se faltar status ou se houver dados sem cabeçalho. Quando o relatório inclui uma linha final de totalização reconhecida, o portal confere os volumes e, quando informado em formato numérico, o total de linhas de origem antes da consolidação das notas fiscais.

No lote bloqueado, consulte a linha e o motivo na tabela de erros ou baixe o CSV do lote. Confira o relatório na origem, corrija o arquivo e envie novamente. Se duas extrações operacionais atribuírem status diferentes ao mesmo documento no mesmo horário, confira a referência real de cada uma. Arquivos antigos podem ser enviados no modo histórico. A restauração administrativa se aplica ao lote publicado mais recentemente e exige justificativa.

Prefira uma extração completa dos documentos em aberto ou uma extração que inclua documentos modificados. Uma extração por emissão pode deixar documentos antigos sem atualização. Confira os ausentes no sistema de origem e reconcilie periodicamente a base. O horário de publicação e a referência da fonte aparecem separadamente.

Na torre, alterne a matriz entre documentos e volumes e abra as células para consultar seus documentos. Amanhã é calculado em America/Bahia. O manifesto de descarga registra a carga prevista na chegada. Confirme a doca, as quantidades, as pausas e as divergências pelo fluxo local. GPS e filial atual são sinais de localização; a equipe registra os eventos físicos. Um agendamento identificado em observação precisa de conferência antes da confirmação da janela.

## Configuração e homologação

Use o calendário mensal ou semanal para consultar o total por data. Abra um dia para listar suas janelas, com paginação quando necessário. Na Torre pelo celular, os filtros antecedem a relação de viagens e os gráficos ficam em Indicadores e análises.

Na ficha do documento, **Tratamentos** permite atribuir o responsável autorizado e registrar a próxima ação. **Anexos** aceita PDF, PNG e JPEG privados. Agendamentos e ações de descarga também permitem anexar evidências após o registro inicial.

Na central de agendamentos, confira as sugestões extraídas das observações. Uma sugestão não confirma a janela; datas sem ano continuam indefinidas. No pátio, o painel de ritmo usa volumes confirmados e desconta pausas. Sem volumes ou durante pausa, a conclusão permanece indeterminada.

Em Configuração da torre, defina a política de notificações, colaboradores, horários, antecedência e escalonamento, além das regras de prioridade por CPF/CNPJ e papel do cliente. Em Ocorrências, as categorias gerenciais preservam a descrição original. O histórico informa o horário real de captura e permite consultar e exportar os registros preservados. Resumos por turno podem receber até oito horários adicionais; o servidor precisa permanecer ligado.

Aplique as migrations versionadas com o inicializador descrito no README. Faça primeiro um ensaio de restauração do backup e valide a carga em uma instância privada de homologação. A API usa as permissões e a filial da sessão. O perfil Monitor acessa o painel de TV.

### Triagem operacional

| Estado                                    | Ação e responsável                                                                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Lote em fila, em retomada ou com erro     | O operador confere a referência e os erros do lote. Administração verifica fila e leases em Saúde do Sistema. Reenvie uma fonte corrigida quando a prévia estiver expirada ou indicar erro de arquivo. |
| Conflito após tentativa de publicação     | Compare a inconsistência com o Benner, preserve a prévia e confirme se a base publicada conserva a referência anterior.                                                                                |
| Apisul desativado, sem dados ou com falha | Conferir última captura válida e origem. A supervisão pode usar contingência manual com evidência. TI verifica configuração, credenciais e disponibilidade do fornecedor.                              |
| Backup ou teste de restauração falhou     | Superadmin confere a última tentativa e seu resultado. TI valida caminho, capacidade, permissões, chave e binários e registra nova verificação.                                                        |
| Divergência de saldo ou volume            | Conferência compara razão, manifesto e comprovantes. Supervisão acompanha a resolução pela operação de ajuste ou conciliação auditada.                                                                 |

Os padrões de prazos, espera, pontuação e horários ficam em Configurações da torre e no arquivo `.env` da raiz. O servidor executa os jobs enquanto estiver ligado. Snapshots são registrados no horário configurado da Bahia quando existe base publicada. Datas anteriores com extração podem apresentar apenas o retrato logístico disponível.

O rastreamento aceita contingência manual, uma captura SQLite em `storage/apisul` e a coleta autorizada pelos scripts deste projeto. O portal consulta todas as páginas da Bahia e confere duas leituras completas antes de publicar SSA. A próxima parada e a previsão do último destino são campos separados. A Visão Frota fornece coordenadas e horário da posição quando a consulta por placa retorna dados válidos. O servidor registra falhas e mantém a última publicação válida.

Na referência logística base.xlsx foram conferidos 8.345 documentos, 8.140 CT-es, 205 RPS, 58.759 volumes e 107 RPS sem previsão. A linha final de totais foi excluída. GESTÃO DE VIAGENS (1).xlsx foi lida: contém 14 abas e outro retrato com 11.811 documentos na aba RELATÓRIO BENNER. Confira a data real de extração antes de publicar qualquer retrato. Consulte [o diagnóstico das fontes e as regras de atualização](SSA-IMPLEMENTACAO.md).
