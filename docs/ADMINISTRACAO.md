# Manual administrativo

## Primeiro administrador

O primeiro início pelo `main.py` ou `node scripts/server.mjs` solicita nome completo e e-mail corporativo no terminal quando não há usuários. A conta recebe login em minúsculas, extraído da parte anterior ao `@`, e senha temporária aleatória. Ela é exibida uma vez, vence em 24 horas por padrão e exige troca antes do acesso operacional. O cadastro inicial é exclusivo do terminal local, sem registro público pela internet ou pela tela de login.

## Usuários

Em Usuários e permissões, cadastre o colaborador, filial e perfil. Domínios autorizados ficam em Configurações. Usuários e e-mails não podem ser duplicados. Um administrador de filial só gerencia contas operacionais da própria unidade; superadministradores gerenciam administradores e filiais. Permissões adicionais aceitam herdar o perfil, permitir ou negar uma ação específica. O backend verifica as permissões independentemente da interface.

Entregue a senha provisória pelo canal corporativo autorizado. Após a janela ser fechada, use Redefinir acesso para gerar outra; a senha atual nunca pode ser consultada. Redefinição, desativação e alterações administrativas revogam sessões. A troca da própria senha fica no menu Meu perfil e exige a senha atual.

## Políticas de estoque

O tipo de palete deve refletir a identificação real utilizada na operação. Defina estoque mínimo e situação. Em Estoque, uma entrada inicial, contagem de inventário ou ajuste gera solicitação, sem mudar quantidades até aprovação. Operadores não têm edição direta do saldo. Quem solicita não aprova a própria solicitação, salvo o superadministrador de implantação.

A política de danificados decide se a quantidade conferida em quarentena também quita a obrigação. Quando não quita, o sistema mantém uma pendência de qualidade e aceita a reposição posterior em boas condições. A política de bloqueio impede saídas para motorista com pendência vencida quando ativada.

## Auditoria e estornos

Consulte Registro de auditoria para operação, usuário, filial, data e valores anteriores/posteriores. Senhas e tokens não são auditados. Documentos confirmados não são apagados. O estorno exige permissão e justificativa, grava lançamentos inversos e preserva o documento. Saídas com devoluções exigem estornar as devoluções primeiro. Transferências já recebidas exigem tratamento formal da situação em vez de estorno simplificado.

## Migração

Solicite a planilha desbloqueada. Cadastre ou importe primeiro as referências: tipos, filiais, motoristas e placas. Em Importação de planilhas, selecione aba, destino e colunas; confira a prévia e os erros. Saldos iniciais exigem data de corte única. O relatório de importação preserva hash, arquivo, usuário e resultado. O mesmo arquivo/aba/destino confirmado não é reaplicado. Não importe saldos consolidados junto aos eventos que os originam.

## E-mail, retenção e recuperação

SMTP fica desativado enquanto as variáveis correspondentes não forem configuradas. Solicitações de recuperação também notificam administradores. A central de cobranças prepara texto, e-mail e anexos para envio pelo canal autorizado. Antes da homologação, configure permissões, retenção, destino de backup, horários de execução e responsável pelos testes de restauração. Consulte BACKUP.md e ARQUITETURA.md para limites e complementos previstos.


## Recursos da revisão de conclusão

O superadministrador pode conceder filiais adicionais no cadastro de usuários; cada sessão alterna seu contexto no cabeçalho. Contas e cadastros verificam versão ao editar e sessões são revogadas nas alterações administrativas. O último superadministrador ativo é protegido.

Cada colaborador configura TOTP em Meu perfil e segurança mediante senha atual e confirmação de código. O segredo é mostrado somente na configuração. Reutilização do código é bloqueada. Recuperar autenticador exige justificativa administrativa e revoga sessões; confirme a identidade do colaborador pelo canal corporativo.

Configurações inclui faixas de atraso, antecedência dos alertas, retenção de dados e agenda de backup. A retenção operacional registra a política, sem apagar automaticamente razões ou auditoria. A exclusão/anonimização deve seguir procedimento corporativo para preservar os registros obrigatórios. A agenda diária executa enquanto o servidor estiver ligado e registra sucesso/falha. Execute Testar restauração para validar banco, saldos, todas as tabelas e anexos.

FILE_SCANNER_PATH e FILE_SCANNER_ARGS conectam o antivírus local aprovado. Argumentos devem ser um array JSON; o caminho do arquivo é acrescentado automaticamente e código de saída diferente de zero impede o upload. A ativação real depende do binário e do protocolo do scanner fornecidos pela TI.
