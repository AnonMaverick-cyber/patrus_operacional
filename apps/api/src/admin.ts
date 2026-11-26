import { config } from './config';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { db, transaction } from './db';
import { allowedDomains, passwordHash, temporaryPassword } from './auth';
import { audit } from './ledger';
import { ensure } from './validation';
export async function initialize() {
  return db.branch.upsert({
    where: { code: process.env.DEFAULT_BRANCH_CODE || 'SSA' },
    create: {
      code: process.env.DEFAULT_BRANCH_CODE || 'SSA',
      name: process.env.DEFAULT_BRANCH_NAME || 'Salvador',
      city: 'Salvador',
      state: 'BA',
    },
    update: {},
  });
}
async function main() {
  const rl = createInterface({ input: stdin, output: stdout });
  try {
    const branch = await initialize();
    ensure(
      !(await db.user.count({ where: { role: 'SUPERADMIN' } })),
      'O primeiro superadministrador já foi criado. Use o gerenciamento de usuários.',
    );
    const name = (await rl.question('Nome completo do primeiro superadministrador: ')).trim();
    const email = (await rl.question('E-mail corporativo: ')).trim().toLowerCase();
    ensure(name.length >= 3 && /^[^@\s]+@[^@\s]+$/.test(email), 'Nome ou e-mail inválido.');
    ensure(
      (await allowedDomains()).includes(email.split('@')[1]),
      'Domínio corporativo não autorizado.',
    );
    const password = temporaryPassword();
    const user = await transaction(async (tx) => {
      ensure(
        !(await tx.user.count({ where: { role: 'SUPERADMIN' } })),
        'Já existe um superadministrador.',
      );
      const u = await tx.user.create({
        data: {
          name,
          email,
          username: email.split('@')[0],
          branchId: branch.id,
          role: 'SUPERADMIN',
          passwordHash: await passwordHash(password),
          temporaryExpiresAt: new Date(Date.now() + config.temporaryHours * 3600000),
        },
      });
      await audit(tx, u, 'BOOTSTRAP', 'users', u.id, { name, email, role: u.role });
      return u;
    });
    console.log(
      `\nConta criada. Login: ${user.username}\nSenha temporária (exibida somente agora): ${password}\nAltere no primeiro acesso. Não compartilhe este terminal.\n`,
    );
  } finally {
    rl.close();
    await db.$disconnect();
  }
}
if (require.main === module)
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
