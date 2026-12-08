const statuses: Record<string,string> = {
  analysis:'Em análise',awaiting_unloading:'Aguardando descarga',awaiting_branch:'Aguardando outra filial',
  awaiting_appointment:'Aguardando agendamento',awaiting_client:'Aguardando cliente',
  awaiting_resolution:'Aguardando resolução',action_taken:'Providência realizada',resolved:'Resolvido',
  waiting:'Aguardando descarga',unloading:'Em descarregamento',check:'Em conferência',released:'Liberada',
  arrived:'Chegada registrada',completed:'Concluída',confirmed:'Confirmado',pending:'Pendente',
  needed:'Necessita agendamento',requested:'Solicitação enviada',reschedule:'Reagendamento necessário',
  cancelled:'Cancelado',delivered:'Entregue',identified:'Identificado',
  LOGIN:'Entrada no portal',LOGOUT:'Saída do portal',CREATE:'Cadastro',UPDATE:'Atualização',
  DELETE:'Exclusão',PUBLISH:'Publicação',IMPORT:'Importação',APPROVE:'Aprovação',
  auth:'Autenticação',operational:'Operacional',users:'Usuários',branches:'Filiais',settings:'Configurações',
  notifications:'Notificações',SUCCESS:'Concluído',FAILED:'Falha',RUNNING:'Em andamento',
};
export function statusLabel(value?:string|null) { return value ? statuses[value]||value : '—'; }

/** Categories are relative to the preserved snapshot, not to the current day. */
export function historicalBucket(value:string) {
  if(/^d\d+$/.test(value)){
    const offset=Number(value.slice(1));
    return offset===0?'Vencia no dia':offset===1?'Vencia no dia seguinte':`Vencia ${offset} dias depois`;
  }
  return ({overdue:'Vencido no retrato',none:'Sem prazo',other:'Outros',delivered:'Entrega confirmada',closed:'Encerrado'} as Record<string,string>)[value]||value;
}
