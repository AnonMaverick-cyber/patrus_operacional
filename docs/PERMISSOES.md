# Perfis operacionais especializados

Os perfis `DISTRIBUTION` (Distribuição) e `SCHEDULER` (Agendamento) utilizam as mesmas contas, sessões, política de senha e concessões por filial dos demais colaboradores. O cadastro continua restrito à administração. A conta começa com senha temporária e não acessa os módulos antes de trocar a senha.

| Capacidade padrão                                       | Distribuição | Agendamento |
| ------------------------------------------------------- | ------------ | ----------- |
| Consultar a operação SSA e o dashboard executivo        | Sim          | Sim         |
| Exportar relatórios operacionais SSA                    | Sim          | Sim         |
| Consultar motoristas e veículos da filial               | Sim          | Sim         |
| Consultar e tratar notificações próprias                | Sim          | Sim         |
| Criar tratamentos de documentos                         | Sim          | Sim         |
| Criar/alterar agendamentos                              | Não          | Sim         |
| Confirmar chegada ou executar descarga                  | Não          | Não         |
| Importar bases ou sincronizar rastreamento              | Não          | Não         |
| Aprovar docas, prioridade ou conciliação                | Não          | Não         |
| Acessar controle físico de paletes ou seus relatórios   | Não          | Não         |
| Alterar cadastros de motoristas/veículos                | Não          | Não         |
| Gerenciar usuários, filiais, configurações ou auditoria | Não          | Não         |

O dashboard executivo usa `operational:view`; `dashboard:view` é a permissão legada do controle de paletes e não é concedida a esses perfis. O acesso SSA permanece condicionado à filial da sessão. Consultas e gravações mantêm as restrições da filial no backend.

As ações `operational:arrive`, `operational:unload`, `operational:schedule` e `operational:treat` podem receber concessão ou negação individual explícita, registrada por administrador autorizado. A ação depende também de `operational:create` e do acesso de consulta à operação. Concessões em outros módulos seguem a política já existente: somente quem possui uma permissão pode concedê-la. Portanto a matriz acima descreve os padrões, não substitui a revisão administrativa das exceções individuais.

O backend valida as ações; ocultar botões no frontend não substitui autorização. O perfil Monitor permanece exclusivo do painel de TV.

Para publicar automaticamente importações SSA, o responsável precisa continuar ativo, sem troca de senha pendente, com vínculo à filial e permissões `operational:view` e `operational:import`. Se o acesso mudar enquanto o lote estiver na fila, a prévia fica disponível para revisão e publicação por outro usuário autorizado. A atualização ao vivo também revalida sessão, filial, vínculo e acesso à operação.

## Central de notificações

As consultas, contadores e operações em lote de `/api/notifications-center` usam simultaneamente o usuário autenticado e a filial da sessão. “Marcar todas como lidas” afeta todas as notificações ativas desse escopo, independentemente da página exibida; “Arquivar lidas” arquiva apenas as já lidas. A mudança individual em `/api/notifications/:id` também exige esse mesmo escopo.

Como o cadastro atual não contém uma criticidade independente, a central deriva a classificação da categoria registrada em `key`: `overdue`, `trip_risk` e `discrepancy` são críticas; `due`, `tomorrow`, `trip_waiting`, `stale`, `tracking`, `import`, `maintenance` e `collection` exigem atenção; outras categorias são informativas. São classificações de apresentação dos alertas existentes, não novos eventos nem metas corporativas. Os prefixos SSA e das notificações legadas são reconhecidos. A paginação não limita o contador de não lidas.
