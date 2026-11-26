import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import argon2 from 'argon2';
dotenv.config({ quiet: true });
const port=Number(process.env.E2E_PORT||3100);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('E2E_PORT inválida.');
const accountFile=port===3100?'.local/e2e-account.json':`.local/e2e-account-${port}.json`;
const url = new URL(process.env.DATABASE_URL);
url.searchParams.set('schema', port===3100?'patrus_e2e':`patrus_e2e_${port}`);
process.env.DATABASE_URL = url.toString();
const migrate = spawnSync(
  process.execPath,
  [
    'node_modules/prisma/build/index.js',
    'migrate',
    'deploy',
    '--schema',
    'apps/api/prisma/schema.prisma',
  ],
  { env: process.env, stdio: 'pipe' },
);
if (migrate.status !== 0) throw new Error(migrate.stderr.toString());
const db = new PrismaClient();
const branch = await db.branch.upsert({
  where: { code: 'SSA' },
  create: { code: 'SSA', name: 'Salvador', city: 'Salvador', state: 'BA' },
  update: {},
});
const password = `Test!${randomBytes(18).toString('hex')}a9`;
await db.user.upsert({
  where: { username: 'e2e.local' },
  create: {
    username: 'e2e.local',
    email: 'e2e.local@patrus.com.br',
    name: 'Usuário de Teste Local',
    branchId: branch.id,
    role: 'SUPERADMIN',
    passwordHash: await argon2.hash(password),
    mustChangePassword: false,
  },
  update: { passwordHash: await argon2.hash(password) },
});
fs.mkdirSync('.local', { recursive: true });
fs.writeFileSync(accountFile, JSON.stringify({ username: 'e2e.local', password }), {
  mode: 0o600,
});
await db.$disconnect();
// Serve a stable build while other workspace sessions may rebuild dist.
const webSnapshot=path.resolve('.local',`e2e-web-${port}`);
fs.cpSync(path.resolve('apps/web/dist'),webSnapshot,{recursive:true});
const env = {
  ...process.env,
  APP_ENV: 'e2e',
  APISUL_ENABLED: 'false',
  APP_PORT: String(port),
  APP_HOST: '127.0.0.1',
  APP_URL: `http://127.0.0.1:${port}`,
  STORAGE_PATH: `.local/e2e-storage-${port}`,
  WEB_DIST_PATH: webSnapshot,
};
const api = spawn(process.execPath, ['scripts/server.mjs'], {
  env,
  stdio: 'ignore',
  windowsHide: true,
});
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    api.kill();
    process.exit(0);
  });
api.on('exit', (code) => {
  if (code) process.exit(code);
});
setInterval(() => {}, 60000);
