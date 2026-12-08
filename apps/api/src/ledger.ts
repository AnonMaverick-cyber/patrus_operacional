import type {Actor} from './access';
import type {Tx} from './db';

export async function audit(
  tx: Tx,
  actor: Actor,
  action: string,
  module: string,
  recordId: string,
  after?: any,
  before?: any,
  justification = '',
) {
  await tx.auditLog.create({
    data: {
      branchId: actor.branchId,
      userId: actor.id,
      action,
      module,
      recordId,
      after: after ? JSON.parse(JSON.stringify(after)) : undefined,
      before: before ? JSON.parse(JSON.stringify(before)) : undefined,
      justification,
    },
  });
}
