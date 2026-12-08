import {Body, Controller, Param, Post, Req} from '@nestjs/common';
import {transaction} from './db';
import {authorize, scope} from './access';
import {parse, uuid, ensure} from './validation';
import {audit} from './ledger';
@Controller()
export class ExtensionController {
  @Post('users/:id/mfa-reset') async resetMfa(
    @Req() r: any,
    @Param('id') id: string,
    @Body() data: any,
  ) {
    authorize(r.actor, 'users', 'users');
    ensure(data.reason?.trim().length >= 10, 'Justifique a recuperação do autenticador.');
    return transaction(async (tx) => {
      const user = await tx.user.findUniqueOrThrow({ where: { id: parse(uuid, id) } });
      scope(r.actor, user.branchId);
      ensure(
        r.actor.role === 'SUPERADMIN' || !['ADMIN', 'SUPERADMIN'].includes(user.role),
        'Conta administrativa protegida.',
      );
      await tx.user.update({
        where: { id },
        data: {
          mfaSecret: null,
          mfaPendingSecret: null,
          mfaLastStep: null,
          version: { increment: 1 },
        },
      });
      await tx.session.deleteMany({ where: { userId: id } });
      await audit(tx, r.actor, 'MFA_ADMIN_RESET', 'users', id, undefined, undefined, data.reason);
      return { ok: true };
    });
  }
}
