import { realpath } from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

export async function verifyTestDatabase(env = process.env) {
  const root = env.PATRUS_TEST_ROOT;
  const expectedUrl = env.PATRUS_TEST_DATABASE_URL;
  if (!root || !expectedUrl || env.DATABASE_URL !== expectedUrl) {
    throw new Error('Inicie a suíte com npm test ou npm run test:e2e na raiz.');
  }
  const url = new URL(expectedUrl);
  if (
    url.protocol !== 'postgresql:' ||
    url.hostname !== '127.0.0.1' ||
    !url.port ||
    url.username !== 'patrus_test' ||
    !/^\/patrus_test_[a-f0-9]{16}$/.test(url.pathname) ||
    url.search ||
    url.hash
  )
    throw new Error('Destino de testes inválido.');
  const client = new pg.Client({ connectionString: expectedUrl, connectionTimeoutMillis: 3000 });
  try {
    await client.connect();
    const result = await client.query('SHOW data_directory');
    if (
      (await realpath(result.rows[0].data_directory)) !==
      (await realpath(path.join(root, 'postgres')))
    ) {
      throw new Error('O banco não pertence à execução de testes.');
    }
  } finally {
    await client.end();
  }
}
