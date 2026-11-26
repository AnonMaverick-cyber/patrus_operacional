import dotenv from 'dotenv';
import path from 'node:path';
const root = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(root, '.env'), quiet: true });
export const config = {
  root,
  production: process.env.APP_ENV === 'production',
  development: !process.env.APP_ENV || process.env.APP_ENV === 'development',
  port: Number(process.env.API_PORT || 3001),
  url: process.env.APP_URL || 'http://localhost:3000',
  storage: path.resolve(root, process.env.STORAGE_PATH || 'storage'),
  secret: process.env.SESSION_SECRET || '',
  sessionHours: Number(process.env.SESSION_HOURS || 8),
  temporaryHours: Number(process.env.TEMP_PASSWORD_EXPIRATION_HOURS || 24),
  maxUpload: Number(process.env.MAX_UPLOAD_MB || 10) * 1024 * 1024,
};
if (config.production && (config.secret.length < 32 || !config.url.startsWith('https://'))) {
  throw new Error('Produção exige SESSION_SECRET com 32 caracteres ou mais e APP_URL HTTPS.');
}
