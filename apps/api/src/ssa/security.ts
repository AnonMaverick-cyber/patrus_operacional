import { ForbiddenException, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Actor, authorize } from '../access';

export function towerAccess(req: { actor: Actor & {branch?: {code: string}} }, action = 'view'): Actor {
  const actor = req.actor;
  if (actor.branch?.code !== 'SSA' || actor.role === 'MONITOR')
    throw new ForbiddenException('Acesso restrito à operação de Salvador.');
  authorize(actor, 'operational');
  authorize(actor, 'operational', action);
  return actor;
}

export function monitorAccess(req: Parameters<typeof towerAccess>[0]) {
  if (req.actor.role !== 'MONITOR') return towerAccess(req);
  if (req.actor.branch?.code !== 'SSA') throw new ForbiddenException('Monitor exclusivo de SSA.');
  return req.actor;
}

@Injectable()
export class ImportUploadGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    towerAccess(context.switchToHttp().getRequest(), 'import');
    return true;
  }
}
