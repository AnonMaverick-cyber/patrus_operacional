import { defineConfig } from 'prisma/config';
import dotenv from 'dotenv';
if (!process.env.PATRUS_TEST_ROOT) dotenv.config({ path: '../../.env', quiet: true });
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
});
