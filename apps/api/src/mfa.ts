import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import * as OTPAuth from 'otpauth';
import { config } from './config';
import { ensure } from './validation';
export function encryptSecret(secret: string) {
  const iv = randomBytes(12),
    key = createHash('sha256').update(config.secret).digest(),
    cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([
    iv,
    cipher.update(secret, 'utf8'),
    cipher.final(),
    cipher.getAuthTag(),
  ]).toString('base64');
}
export function decryptSecret(secret: string) {
  const data = Buffer.from(secret, 'base64'),
    key = createHash('sha256').update(config.secret).digest(),
    cipher = createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  cipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([cipher.update(data.subarray(12, -16)), cipher.final()]).toString('utf8');
}
export function totp(secret: string, label: string) {
  return new OTPAuth.TOTP({
    issuer: 'Patrus Portal Operacional',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secret),
  });
}
export function validateTotp(secret: string, code: string, last?: bigint | null) {
  ensure(/^\d{6}$/.test(code), 'Informe o código de seis dígitos do autenticador.');
  const delta = totp(secret, '').validate({ token: code, window: 1 });
  ensure(delta !== null, 'Código do autenticador inválido ou expirado.');
  const step = BigInt(Math.floor(Date.now() / 30000) + delta);
  ensure(
    last === null || last === undefined || step > last,
    'Código já utilizado. Aguarde um novo código.',
  );
  return step;
}
