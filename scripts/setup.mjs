import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.env');
if (!fs.existsSync(target)) {
  const password = randomBytes(24).toString('hex');
  const content = fs
    .readFileSync(path.join(root, '.env.example'), 'utf8')
    .replace('SUBSTITUA_A_SENHA', password)
    .replace('SUBSTITUA_POR_32_OU_MAIS_CARACTERES_ALEATORIOS', randomBytes(48).toString('hex'))
    .replace(
      /^BACKUP_ENCRYPTION_KEY=.*$/m,
      'BACKUP_ENCRYPTION_KEY=' + randomBytes(32).toString('base64'),
    );
  fs.writeFileSync(target, content, { mode: 0o600, flag: 'wx' });
  console.log('.env local criado com segredos aleatórios. Nenhuma conta de usuário foi criada.');
} else {
  const existing = fs.readFileSync(target, 'utf8');
  if (!/^BACKUP_ENCRYPTION_KEY=.+$/m.test(existing)) {
    const updated = existing.replace(/^BACKUP_ENCRYPTION_KEY=.*\r?\n?/m, '');
    fs.writeFileSync(
      target,
      updated + `\nBACKUP_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}\n`,
      { mode: 0o600 },
    );
    console.log('Chave local de backup criada. Demais configurações preservadas.');
  } else console.log('.env existente preservado.');
}
fs.mkdirSync(path.join(root, '.local'), { recursive: true });
fs.mkdirSync(path.join(root, 'storage'), { recursive: true });
