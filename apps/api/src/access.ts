import {
  ForbiddenException,
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { db } from './db';
export const actions = [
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
  'arrive',
  'unload',
  'schedule',
  'treat',
] as const;
export const modules = [
  'operational',
  'pallets',
  'apisul',
  'dashboard',
  'dispatches',
  'returns',
  'transfers',
  'stock',
  'drivers',
  'vehicles',
  'branches',
  'pallet-types',
  'jacks',
  'collections',
  'reports',
  'imports',
  'users',
  'settings',
  'audit',
  'notifications',
] as const;
export const roles: Record<string, string[]> = {
  SUPERADMIN: [...actions],
  ADMIN: [...actions],
  SUPERVISOR: ['view', 'create', 'edit', 'approve', 'export', 'adjust', 'import'],
  OPERATOR: ['view', 'create', 'export'],
  CHECKER: ['view', 'create'],
  DISTRIBUTION: ['view', 'create', 'export'],
  SCHEDULER: ['view', 'create', 'export'],
  VIEWER: ['view'],
};
export type Actor = {
  id: string;
  name: string;
  email: string;
  branchId: string;
  role: string;
  permissions: any;
  mustChangePassword: boolean;
  sessionId?: string;
  homeBranchId?: string;
};
export function can(user: Actor, module: string, action = 'view') {
  if (user.role === 'MONITOR') return false;
  if (user.role === 'SUPERADMIN') return true;
  if(module==='operational'&&['arrive','unload','schedule','treat'].includes(action)){
    if(!can(user,module,'create'))return false;
    const custom=user.permissions?.[module+':'+action];
    if(typeof custom==='boolean')return custom;
    if(['ADMIN','SUPERVISOR'].includes(user.role))return true;
    const operationalRoles:Record<string,string[]>={arrive:['OPERATOR','CHECKER'],unload:['CHECKER'],schedule:['OPERATOR','SCHEDULER'],treat:['OPERATOR','DISTRIBUTION','SCHEDULER']};
    return operationalRoles[action].includes(user.role);
  }
  if (user.permissions?.['pallets:view'] === false && ['pallets','dashboard','dispatches','returns','transfers','stock','pallet-types','jacks','collections','reports','imports','apisul','drivers','vehicles'].includes(module)) return false;
  const override = user.permissions?.[`${module}:${action}`];
  if (typeof override === 'boolean') return override;
  if(['DISTRIBUTION','SCHEDULER'].includes(user.role))return module==='operational'?['view','create','export'].includes(action):['notifications','drivers','vehicles'].includes(module)&&action==='view';
  if (['users', 'settings'].includes(module) && user.role !== 'ADMIN') return false;
  if (module === 'audit' && !['ADMIN', 'SUPERVISOR'].includes(user.role)) return false;
  return (roles[user.role] || []).includes(action);
}
export function authorize(user: Actor, module: string, action = 'view') {
  if (!can(user, module, action))
    throw new ForbiddenException('Seu perfil não possui permissão para esta operação.');
}
export function scope(user: Actor, branchId: string) {
  if (user.role !== 'SUPERADMIN' && user.branchId !== branchId)
    throw new ForbiddenException('Registro de outra filial.');
}
export function hashToken(value: string) {
  return createHash('sha256').update(value).digest('hex');
}
export const safeUser = (u: any) => ({
  id: u.id,
  name: u.name,
  email: u.email,
  username: u.username,
  branchId: u.branchId,
  branch: u.branch,
  role: u.role,
  permissions: u.permissions,
  mustChangePassword: u.mustChangePassword,
  active: u.active,
  pendingApproval: u.pendingApproval,
  registration: u.registration,
  position: u.position,
  department: u.department,
  createdAt: u.createdAt,
  version: u.version,
  preferences: u.preferences || {},
  mfaEnabled: Boolean(u.mfaSecret),
  homeBranchId: u.homeBranchId || u.branchId,
  allowedBranches: u.branches?.map((g: any) => g.branch).filter(Boolean) || [],
});

@Injectable()
export class AuthGuard implements CanActivate {
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    if (req.path === '/api/health' || req.path.startsWith('/api/auth/')) return true;
    const session = req.cookies?.patrus_session
      ? await db.session.findUnique({
          where: { id: hashToken(req.cookies.patrus_session) },
          include: { user: { include: { branch: true, branches: { include: { branch: true } } } } },
        })
      : null;
    if (!session || session.expiresAt < new Date() || !session.user.active)
      throw new UnauthorizedException('Sua sessão expirou. Entre novamente.');
    if (session.user.role === 'MONITOR' && !['/api/ssa/tv', '/api/account', '/api/password'].includes(req.path))
      throw new ForbiddenException('Perfil exclusivo do painel de TV.');
    if (session.user.mustChangePassword && !['/api/account', '/api/password'].includes(req.path))
      throw new ForbiddenException('Altere sua senha temporária antes de acessar a operação.');
    if (
      !['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
      req.get('x-csrf-token') !== session.csrf
    )
      throw new ForbiddenException('Verificação de segurança inválida. Atualize a página.');
    const branchId = session.branchId || session.user.branchId;
    if (
      branchId !== session.user.branchId &&
      session.user.role !== 'SUPERADMIN' &&
      !session.user.branches.some((b) => b.branchId === branchId)
    )
      throw new ForbiddenException('Acesso à filial revogado.');
    const branch =
      branchId === session.user.branchId
        ? session.user.branch
        : await db.branch.findUnique({ where: { id: branchId } });
    if (!branch?.active) throw new ForbiddenException('A filial está inativa.');
    req.actor = {
      ...session.user,
      homeBranchId: session.user.branchId,
      branchId,
      branch,
      sessionId: session.id,
    };
    req.session = session;
    return true;
  }
}
