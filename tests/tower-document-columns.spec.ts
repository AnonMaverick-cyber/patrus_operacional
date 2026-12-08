import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { headers } from '../apps/api/src/ssa/import-reader';

test('a Torre mostra remetente e ocorrência do Benner e omite colunas vazias', async ({ page }) => {
  const { username, password } = JSON.parse(readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(username);
  await page.getByLabel('Senha', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();

  const { csrf } = await (await page.request.get('/api/account')).json();
  const trip = 'COL-' + randomUUID().slice(0, 8);
  const referenceAt = new Date().toISOString();
  const tomorrow = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bahia', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(Date.now() + 86_400_000));
  const cells = Array(65).fill('');
  Object.assign(cells, {
    2: 'SSA', 4: trip, 5: '1', 6: 'RPS', 11: 'Remetente do Benner', 20: 'SSA', 23: tomorrow,
    29: 'Aguardando Descarregamento', 30: 'SSA', 34: 7, 37: 'Ocorrência de teste',
    53: trip, 57: 'FEC - SSA',
  });
  const csv = [headers, cells].map(row => row.map(value => '"' + String(value).replaceAll('"', '""') + '"').join(';')).join('\r\n');
  const requestHeaders = { 'x-csrf-token': csrf };
  const preview = await page.request.post('/api/ssa/imports/preview', {
    headers: requestHeaders,
    multipart: { mode: 'incremental', referenceAt, file: { name: trip + '.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) } },
  });
  expect(preview.ok(), await preview.text()).toBe(true);
  const { id } = await preview.json();
  const batchPath = '/api/ssa/imports/' + id;
  await expect.poll(async () => (await (await page.request.get(batchPath)).json()).status).toBe('PREVIEW');
  expect((await page.request.post(batchPath + '/publish', { headers: requestHeaders, data: {} })).ok()).toBe(true);

  await page.goto('/operacional/torre?q=' + trip);
  await page.getByRole('button', { name: 'Tabela', exact: true }).click();
  await page.getByRole('button', { name: trip, exact: true }).click();
  const drawer = page.getByRole('dialog', { name: 'Viagem ' + trip });
  const documents = drawer.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Documento', exact: true }) });
  await expect(documents.getByRole('columnheader', { name: 'Remetente', exact: true })).toBeVisible();
  await expect(documents.getByRole('cell', { name: 'Remetente do Benner', exact: true })).toBeVisible();
  await expect(documents.getByRole('cell', { name: 'Ocorrência de teste', exact: true })).toBeVisible();
  await expect(documents.getByRole('columnheader', { name: 'Agendamento confirmado', exact: true })).toHaveCount(0);
  await expect(documents.getByRole('columnheader', { name: 'Tipo de carga', exact: true })).toHaveCount(0);
});
