import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, '.env');
if (!fs.existsSync(target)) {
  const password = randomBytes(24).toString('hex');
  const content = `# Configuracao do Patrus Portal Operacional. Edite este arquivo para ajustar a instalacao.
APP_NAME=Patrus Portal Operacional
APP_ENV=development
APP_PORT=3000
APP_HOST=0.0.0.0
API_PORT=3001
# Vazio detecta o endereço da máquina. Defina a URL para DNS fixo ou HTTPS em produção.
APP_URL=
APP_TIMEZONE=America/Bahia
DEFAULT_BRANCH_CODE=SSA
DEFAULT_BRANCH_NAME=Salvador
DATABASE_URL=postgresql://patrus:${password}@127.0.0.1:54329/patrus?schema=public
DATABASE_MODE=embedded
SESSION_SECRET=${randomBytes(48).toString('hex')}
SESSION_HOURS=8
STORAGE_PATH=./storage
MAX_UPLOAD_MB=10
SMTP_HOST=
SMTP_PORT=587
SMTP_USER=
SMTP_PASSWORD=
SMTP_FROM=
ALLOWED_EMAIL_DOMAINS=patrus.com.br
TEMP_PASSWORD_EXPIRATION_HOURS=24
BACKUP_RETENTION_DAYS=30
BACKUP_DIRECTORY=./.local/backups
BACKUP_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}
PG_BIN=
TLS_CERT_PATH=
TLS_KEY_PATH=
BACKUP_AUTO_ENABLED=false
BACKUP_TIME=22:00
FILE_SCANNER_PATH=
FILE_SCANNER_ARGS=[]

# Autorização para a coleta Apisul pelos scripts deste projeto.
APISUL_TI_AUTHORIZED=false
# Vazio usa o interpretador do .venv deste projeto.
APISUL_PYTHON_EXECUTABLE=
# Captura SQLite opcional, em um caminho dentro deste projeto.
APISUL_SOURCE_DB=
OPERATIONAL_SYNC_ENABLED=true
OPERATIONAL_SYNC_INTERVAL_MINUTES=30
APISUL_ENABLED=false
APISUL_INTEGRATION_MODE=browser
APISUL_BASE_URL=
APISUL_USERNAME=
APISUL_PASSWORD=
APISUL_API_TOKEN=
APISUL_SYNC_INTERVAL_MINUTES=5
APISUL_FLEET_ENABLED=true
APISUL_TARGET_BRANCH=SSA
APISUL_TARGET_DESTINATION="SALVADOR - SSA"
APISUL_HEADLESS=true
APISUL_TIMEOUT_SECONDS=240
OPERATIONAL_DEADLINE_LOOKAHEAD_DAYS=7
OPERATIONAL_PRIORITY_ENABLED=true
UNLOADING_REALTIME_ENABLED=true
DAILY_SNAPSHOT_ENABLED=true
DAILY_SNAPSHOT_TIME=23:59
WAREHOUSE_STALE_DATA_WARNING_MINUTES=120
# Horários adicionais, em Salvador; não são gerados retroativamente.
OPERATIONAL_SUMMARY_TIMES=
`;
  fs.writeFileSync(target, content, { mode: 0o600 });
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
