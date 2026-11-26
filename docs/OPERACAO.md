# Manual operacional

## Estoque, saídas e devoluções

Em Gestão de Paletes, cadastre os modelos em Tipos de paletes. Faça a contagem física e solicite a entrada inicial no Estoque. Confira a data de corte e a aprovação antes de registrar as saídas.

Em Saída de paletes, selecione motorista e placa, informe prazo, conferente e os itens por tipo. Confirme a saída e anexe os comprovantes no documento gerado. A operação reduz o disponível e registra a obrigação do motorista.

Em Retorno de paletes, selecione o responsável, o tipo e as quantidades boas e danificadas. Confira a distribuição sugerida entre as pendências mais antigas. A distribuição manual depende da permissão de aprovação. Confirme o recebimento físico para atualizar estoque e dívida. As quantidades danificadas seguem a política configurada e ficam separadas do disponível.

## Transferências, saldos e divergências

Em Transferências e RPS, informe a unidade destinatária, a RPS original, as placas, o motorista, os itens e os prazos. A expedição registra o trânsito. O recebimento confirma as quantidades e mantém as diferenças em investigação. Registre a origem da comprovação quando SSA conferir por outra filial.

Use Retorno de paletes com responsabilidade Filial para registrar a devolução. Previsão e retorno expedido reservam as alocações. A dívida é baixada na conferência física, conforme a qualidade. Consulte Saldo por filial para os saldos brutos nos dois sentidos e os extratos históricos. Compensações e baixas exigem solicitações formais e aprovação.

Em Divergências, registre o tratamento e as evidências. Em Central de cobranças, selecione as pendências, gere o extrato e registre os contatos, respostas e a próxima cobrança. As alterações permanecem na auditoria e no histórico dos documentos.

## Paletes por viagem

Os registros anteriores por viagem estão na aba **Viagens e devoluções**. A consulta permite localizar viagem, motorista e prestações. Viagens de transferência existentes preservam remetente, destinatária, baú, data e RPS.

Para entregas, selecione **Mista**, identifique o motorista e informe a viagem e a quantidade retirada. A saída recebe a data do servidor. No retorno, localize o número da viagem e registre a quantidade efetivamente devolvida. Confira a filial e o motorista quando houver registros antigos com o mesmo número.

Uma saída de 30 paletes começa como **Aguardando retorno**. Uma prestação sem devolução deixa a viagem **Pendente**. Devoluções de 20 e 6 deixam, respectivamente, 10 e 4 em **Devolução parcial**. Ao registrar os últimos 4, o saldo chega a zero e a viagem fica **Regularizada**. A ficha do motorista consolida as viagens e permite consultar cada prestação. Registros históricos com baixa administrativa ou divergência devem ser conferidos antes de interpretar seus totais.

Esses registros acompanham as quantidades declaradas por viagem. Na implantação do estoque físico, confira o inventário e as pendências com o responsável. Uma referência já registrada nesse controle é rejeitada ao tentar registrá-la novamente como saída física ou transferência. Documentos do razão físico exigem o retorno conferido descrito acima.

## Torre de Controle Operacional — Patrus SSA

Use o contexto SSA da sessão corporativa. Em Importação e atualização de bases, informe a data e a hora **da extração** com o modo adequado. A prévia confere as 65 colunas da aba base, apresenta inconsistências e exige publicação para atualizar a operação. Uma importação histórica pode acrescentar evidências anteriores. A restauração administrativa se aplica ao lote publicado mais recentemente e exige justificativa.

Prefira uma extração completa dos documentos em aberto ou uma extração que inclua documentos modificados. Uma extração por emissão pode deixar documentos antigos sem atualização. Confira os ausentes no sistema de origem e reconcilie periodicamente a base. O horário de publicação e a referência da fonte aparecem separadamente.

Na torre, alterne a matriz entre documentos e volumes e abra as células para consultar seus documentos. Amanhã é calculado em America/Bahia. O manifesto de descarga registra a carga prevista na chegada. Confirme a doca, as quantidades, as pausas e as divergências pelo fluxo local. GPS e filial atual são sinais de localização; a equipe registra os eventos físicos. Um agendamento identificado em observação precisa de conferência antes da confirmação da janela.

## Configuração e homologação

Na ficha do documento, **Tratamentos** permite atribuir o responsável autorizado e registrar a próxima ação. **Anexos** aceita PDF, PNG e JPEG privados. Agendamentos e ações de descarga também permitem anexar evidências após o registro inicial.

Na central de agendamentos, confira as sugestões extraídas das observações. Uma sugestão não confirma a janela; datas sem ano continuam indefinidas. No pátio, o painel de ritmo usa volumes confirmados e desconta pausas. Sem volumes ou durante pausa, a conclusão permanece indeterminada.

Em Configuração da torre, defina a política de notificações, colaboradores, horários, antecedência e escalonamento, além das regras de prioridade por CPF/CNPJ e papel do cliente. Em Ocorrências, as categorias gerenciais preservam a descrição original. O histórico informa o horário real de captura e permite consultar e exportar os registros preservados. Resumos por turno podem receber até oito horários adicionais; o servidor precisa permanecer ligado.

Aplique as migrations versionadas com o inicializador descrito no README. Faça primeiro um ensaio de restauração do backup e valide a carga em uma instância privada de homologação. A API usa as permissões e a filial da sessão. O perfil Monitor acessa o painel de TV.

Os padrões de prazos, espera, pontuação e horários ficam em Configurações da torre e no arquivo `.env` da raiz. O servidor executa os jobs enquanto estiver ligado. Snapshots são registrados no horário configurado da Bahia quando existe base publicada. Datas anteriores com extração podem apresentar apenas o retrato logístico disponível.

O rastreamento aceita contingência manual, uma captura SQLite em `storage/apisul` e a coleta autorizada pelos scripts deste projeto. O portal consulta todas as páginas da Bahia e confere duas leituras completas antes de publicar SSA. A próxima parada e a previsão do último destino são campos separados. A Visão Frota fornece coordenadas e horário da posição quando a consulta por placa retorna dados válidos. O servidor registra falhas e mantém a última publicação válida.

Na referência logística base.xlsx foram conferidos 8.345 documentos, 8.140 CT-es, 205 RPS, 58.759 volumes e 107 RPS sem previsão. A linha final de totais foi excluída. GESTÃO DE VIAGENS (1).xlsx foi lida: contém 14 abas e outro retrato com 11.811 documentos na aba RELATÓRIO BENNER. Confira a data real de extração antes de publicar qualquer retrato. A referência anterior de paletes e paleteiras, mencionada nos registros antigos, é distinta dessas duas fontes logísticas. RPS logística sozinha não gera lançamento de paletes. Consulte [o diagnóstico das fontes e as regras de atualização](SSA-IMPLEMENTACAO.md).
