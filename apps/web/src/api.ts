import { uuid } from './id';
export type User = {
  id: string;
  name: string;
  email: string;
  username: string;
  branchId: string;
  branch: { code: string; name: string };
  role: string;
  permissions: Record<string, boolean>;
  mustChangePassword: boolean;
  active: boolean;
  preferences?: any;
  mfaEnabled?: boolean;
  version?: number;
};
let csrf = '';
export const setCsrf = (value: string) => {
  csrf = value;
};
export async function download(path:string,body:unknown,filename:string){
 const response=await fetch('/api'+path,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body)});
 if(!response.ok){const error=await response.json().catch(()=>({message:'Falha ao exportar.'}));throw new Error(error.message||'Falha ao exportar.');}
 const url=URL.createObjectURL(await response.blob()),anchor=document.createElement('a');anchor.href=url;anchor.download=filename;anchor.click();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export async function api(path: string, options: RequestInit = {}) {
  const form = options.body instanceof FormData;
  let response:Response;
  try{
    response = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...options,
      headers: {
        ...(!form ? { 'Content-Type': 'application/json' } : {}),
        'x-csrf-token': csrf,
        ...options.headers,
      },
    });
  }catch(error){
    if(options.signal?.aborted)throw error;
    throw new Error(navigator.onLine?'Não foi possível conectar ao servidor. Tente novamente.':'Sem conexão com a rede.');
  }
  if (!response.ok) {
    let message = 'Não foi possível concluir a operação.';
    let detail: any;
    try {
      detail = await response.json();
      message = detail.message || message;
    } catch {}
    const error: any = new Error(message);
    error.mfaRequired = detail?.mfaRequired;
    error.status = response.status;
    if (response.status === 401 && !path.startsWith('/auth/') && path !== '/account')
      window.dispatchEvent(new Event('patrus:unauthorized'));
    throw error;
  }
  return response.status === 204 ? null : response.json();
}
export const save = (path: string, data: any, method = 'POST', key?: string) =>
  api(path, {
    method,
    body: JSON.stringify(data),
    headers: { 'Idempotency-Key': key || uuid() },
  });
export const query = (params: Record<string, any>) =>
  new URLSearchParams(
    Object.fromEntries(
      Object.entries(params)
        .filter(([, v]) => v !== '' && v !== undefined && v !== null)
        .map(([k, v]) => [k, String(v)]),
    ),
  ).toString();
export function can(user: User | undefined, module: string, action = 'view') {
  if (!user) return false;
  if(user.role==='MONITOR') return false;
  if(module==='operational' && user.branch.code!=='SSA') return false;
  if (user.role === 'SUPERADMIN') return true;
  if(module==='operational' && ['arrive','unload','schedule','treat'].includes(action)){
    if(!can(user,module,'create'))return false;
    const custom=user.permissions?.[module+':'+action];
    if(typeof custom==='boolean')return custom;
    if(['ADMIN','SUPERVISOR'].includes(user.role))return true;
    const operationalRoles:Record<string,string[]>={arrive:['OPERATOR','CHECKER'],unload:['CHECKER'],schedule:['OPERATOR','SCHEDULER'],treat:['OPERATOR','DISTRIBUTION','SCHEDULER']};
    return operationalRoles[action].includes(user.role);
  }
  if (user.permissions?.['pallets:view'] === false && ['pallets','dashboard','dispatches','returns','transfers','stock','pallet-types','jacks','collections','reports','imports','apisul','drivers','vehicles'].includes(module)) return false;
  const o = user.permissions[`${module}:${action}`];
  if (typeof o === 'boolean') return o;
  if(['DISTRIBUTION','SCHEDULER'].includes(user.role))return module==='operational'?['view','create','export'].includes(action):['notifications','drivers','vehicles'].includes(module)&&action==='view';
  if (['users', 'settings'].includes(module) && user.role !== 'ADMIN') return false;
  if (module === 'audit' && !['ADMIN', 'SUPERVISOR'].includes(user.role)) return false;
  const roles: Record<string, string[]> = {
    ADMIN: [
      'view',
      'create',
      'edit',
      'approve',
      'cancel',
      'reverse',
      'export',
      'adjust',
      'import',
      'users',
    ],
    SUPERVISOR: ['view', 'create', 'edit', 'approve', 'export', 'adjust', 'import'],
    OPERATOR: ['view', 'create', 'export'],
    CHECKER: ['view', 'create'],
    VIEWER: ['view'],
  };
  return (roles[user.role] || []).includes(action);
}
export const date = (v?: string) =>
  v
    ? new Intl.DateTimeFormat('pt-BR', {
        timeZone: 'America/Bahia',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(v))
    : '—';
export const number = (v: number = 0) => new Intl.NumberFormat('pt-BR').format(v);
export const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bahia' }).format(new Date());
export const iso = (day: string, end = false) => `${day}T${end ? '23:59:59' : '00:00:00'}-03:00`;
export const roleNames: Record<string, string> = {
  MONITOR: 'Monitor operacional',
  SUPERADMIN: 'Superadministrador',
  ADMIN: 'Administrador da filial',
  SUPERVISOR: 'Supervisor operacional',
  OPERATOR: 'Operador',
  CHECKER: 'Conferente',
  DISTRIBUTION: 'Distribuição',
  SCHEDULER: 'Agendamento',
  VIEWER: 'Visualizador',
};
export const labels: Record<string, string> = {
  PLANNED: 'Planejado',
  CANCELLED: 'Cancelado',
  SCHEDULED: 'Agendado',
  IN_PROGRESS: 'Em andamento',
  WAITING_PARTS: 'Aguardando peças',
  COMPLETED: 'Concluído',
  RUNNING: 'Em execução',
  SUCCESS: 'Concluído',
  FAILED: 'Falhou',
  RESERVED: 'Reservado',
  DAMAGED: 'Danificado',
  DISCARDED: 'Descartado',
  TRANSFERRED: 'Transferido definitivamente',
  RETURN_TRANSIT: 'Retorno em trânsito',
  PURCHASE: 'Aquisição',
  RESERVE: 'Reserva',
  UNRESERVE: 'Liberação de reserva',
  QUALITY_RELEASE: 'Liberação de quarentena',
  REPAIR: 'Reparado',
  DAMAGE: 'Danificado',
  DISCARD: 'Descarte',
  OPEN: 'Em aberto',
  AWAITING: 'Aguardando confirmação',
  PARTIAL: 'Devolução parcial',
  CLOSED: 'Concluído',
  IN_TRANSIT: 'Em trânsito',
  DISCREPANCY: 'Em divergência',
  REVERSED: 'Estornado',
  RECEIVED: 'Recebido',
  AVAILABLE: 'Disponível',
  DRIVER: 'Com motorista',
  EXTERNAL: 'Em outras filiais',
  TRANSIT: 'Em trânsito',
  QUARANTINE: 'Quarentena',
  INVESTIGATION: 'Em investigação',
  LOST: 'Extraviado',
  PENDING: 'Aguardando aprovação',
  APPROVED: 'Aprovado',
  REJECTED: 'Rejeitado',
  IN_USE: 'Em utilização',
  MAINTENANCE: 'Em manutenção',
  TRANSFER: 'Em transferência',
  RETIRED: 'Baixada',
  WAITING: 'Aguardando cobrança',
  SENT: 'Cobrança realizada',
  AWAITING_RESPONSE: 'Aguardando resposta',
  EXPECTED: 'Retorno previsto',
  RESOLVED: 'Resolvida',
  PREVIEW: 'Prévia validada',
  COMMITTED: 'Importado',
  LOAN: 'Com devolução',
  DEFINITIVE: 'Definitiva',
  RETURN_DAMAGED:'Devolução com avaria', PENDING_RETURN:'Pendente de devolução', REVERTED:'Revertido',
  WITHDRAW: 'Retirada',
  RETURN: 'Devolução',
  RELEASE: 'Liberada',
  RETIRE: 'Baixa',
  INITIAL: 'Entrada inicial',
  ADJUSTMENT: 'Ajuste',
  INVENTORY: 'Inventário',
};
