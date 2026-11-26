import { defineConfig } from 'prisma/config';
import dotenv from 'dotenv';
dotenv.config({ path: '../../.env', quiet: true });
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
});
