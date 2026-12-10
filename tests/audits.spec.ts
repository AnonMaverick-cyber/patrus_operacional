import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import ExcelJS from 'exceljs';
import { auditHeaders } from '../apps/api/src/ssa/audit-workbook';

type AuditFixture = {
  process: string;
  document: string | null;
  value: number;
  status?: string;
};

async function workbook(rows: AuditFixture[]) {
  const book = new ExcelJS.Workbook();
  const sheet = book.addWorksheet('Consulta');
  const headers: string[] = [...auditHeaders];
  headers[5] = 'Danta Encerramento do Processo';
  sheet.addRow(headers);
  for (const { process, document, value, status = 'Pendente' } of rows) {
    sheet.addRow([
      process, 'Salvador - SSA', 'AUDITORIA', 'N/A', new Date('2026-12-01T08:30:00Z'),
      null, 'Em processamento', null, document, 'Feira de Santana - FEC', 'Salvador - SSA',
      'Remetente teste', 'Destinatário teste', 'BA', 'SALVADOR', 'BROTAS', value, 0, 1,
      status, null, 'Praça teste', 'BROTAS',
    ]);
  }
  sheet.addRow(Array(23).fill(' '));
  book.addWorksheet('Painel').addRow(['Resumo']);
  return Buffer.from(await book.xlsx.writeBuffer());
}

test('importação de Auditorias avisa após atualizar a base', async ({ page }) => {
  const account = JSON.parse(readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();
  await page.goto('/operacional/auditorias');
  const buffer = await workbook([{ process: 'PROC-AVISO', document: '0001', value: 10 }]);
  const submit = async () => {
    await page.getByRole('button', { name: 'Importar auditorias', exact: true }).click();
    await page.getByLabel('Planilha de auditorias').setInputFiles({
      name: 'auditoria-aviso.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer,
    });
    await page.getByRole('button', { name: 'Importar planilha', exact: true }).click();
  };
  const notice = page.getByRole('status').filter({ hasText: 'Banco de dados atualizado.' });
  await submit();
  await expect(notice).toBeVisible();
  await notice.getByRole('button', { name: 'Fechar notificação' }).click();
  await expect(notice).toHaveCount(0);
  await submit();
  await expect(page.getByRole('status').filter({ hasText: 'Arquivo já recebido' })).toBeVisible();
  await expect(notice).toHaveCount(0);
});

test('Auditorias preserva as linhas e a foto mais recente de cada processo', async ({ page }) => {
  const account = JSON.parse(readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();

  const newest = await workbook([
    { process: 'PROC-01', document: '0001', value: 10 },
    { process: 'PROC-01', document: '0001', value: 30, status: 'Concluido' },
    { process: 'PROC-02', document: null, value: 15 },
  ]);
  await page.goto('/operacional/auditorias');
  await expect(page.getByRole('heading', { name: 'Auditorias', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Importar auditorias', exact: true }).click();
  await page.getByLabel('Planilha de auditorias').setInputFiles({
    name: 'auditorias.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: newest,
  });
  await page.getByLabel('Data e hora da extração (Salvador)', { exact: true }).fill('2026-12-08T12:00:00');
  await page.getByRole('button', { name: 'Importar planilha', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: '3 linhas aplicadas e 0 ignoradas.' })).toBeVisible();

  const { csrf } = await (await page.request.get('/api/account')).json();
  const upload = async (buffer: Buffer, referenceAt: string) => {
    const response = await page.request.post('/api/ssa/audits/imports', {
      headers: { 'x-csrf-token': csrf },
      multipart: { file: { name: 'auditorias.xlsx', mimeType: 'application/octet-stream', buffer }, referenceAt },
    });
    expect(response.ok(), await response.text()).toBeTruthy();
    return response.json();
  };
  const list = async (params = '') => {
    const response = await page.request.get('/api/ssa/audits?' + params);
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  expect(await upload(newest, '2026-12-08T15:00:00Z')).toMatchObject({ reused: true });
  const older = await workbook([
    { process: 'PROC-01', document: '0001', value: 1 },
    { process: 'PROC-03', document: '3', value: 2 },
  ]);
  expect(await upload(older, '2026-12-07T15:00:00Z')).toMatchObject({ applied: 1, ignored: 1 });
  const all = await list();
  expect(all.summary).toEqual({ processes: 3, rows: 4, activeRows: 3 });
  const retained = all.items.filter((row: { processNumber: string }) => row.processNumber === 'PROC-01');
  expect(retained).toHaveLength(2);
  expect(retained.map((row: { fields: Record<string, number> }) => row.fields['Valor total NF'])).toEqual([10, 30]);
  expect(retained[0]).toMatchObject({ documentNumber: '0001', openedAt: '2026-12-01T11:30:00.000Z', volumes: 0 });
  expect((await list('active=1')).total).toBe(3);
  expect((await list('documentStatus=Concluido')).total).toBe(1);
  expect((await list('q=Destinatário%20teste&from=2026-12-01&to=2026-12-01')).total).toBe(4);

  await page.getByRole('button', { name: 'Ver processo PROC-01, documento 0001', exact: true }).click();
  const detail = page.getByRole('dialog');
  await expect(detail.getByText('R$ 10,00', { exact: true })).toBeVisible();
  await detail.getByRole('button', { name: 'Fechar janela' }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Histórico de importações', exact: true }).click();
  await expect(page.getByRole('dialog').getByText('auditorias.xlsx', { exact: true })).toHaveCount(2);
});
