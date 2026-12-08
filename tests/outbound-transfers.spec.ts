import {test, expect} from './dialog-review';
import fs from 'node:fs';
import {headers as logisticsHeaders} from '../apps/api/src/ssa/import-reader';

test('acompanha saídas de SSA e abre documentos no mesmo painel em tela móvel', async ({page}) => {
  const account = JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', {exact: true}).fill(account.password);
  await page.getByRole('button', {name: 'Entrar no portal'}).click();
  await expect(page.getByRole('heading', {name: 'Dashboard operacional'})).toBeVisible();
  const session = await (await page.request.get('/api/account')).json();
  const csrf = {'x-csrf-token': session.csrf};
  const rows = [
    ['OUT-00001', 'SAIDA-TESTE', 'SSA -> FEC', 2],
    ['OUT-00002', 'SAIDA-TESTE', '', 3],
    ['IN-00001', 'ENTRADA-TESTE', 'FEC -> SSA', 9],
  ].map(([document, trip, line, volumes]) => {
    const cells = Array(logisticsHeaders.length).fill('');
    Object.assign(cells, {2: 'SSA', 4: document, 5: '01', 6: 'RPS', 20: 'SSA',
      29: 'Em Transferência', 30: 'SSA', 34: volumes, 53: trip, 54: 'TST1A23',
      55: 'Motorista de teste', 57: line, 58: 'TST2B34', 59: 'TST3C45'});
    return cells;
  });
  const csv = [logisticsHeaders, ...rows].map(row => row.map(v => '"' + String(v).replaceAll('"', '""') + '"').join(';')).join('\r\n');
  const uploaded = await page.request.post('/api/ssa/imports/preview', {headers: csrf, multipart: {
    mode: 'incremental', referenceAt: new Date(Date.now() - 60000).toISOString(),
    file: {name: 'saidas-sinteticas.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)},
  }});
  expect(uploaded.ok(), await uploaded.text()).toBe(true);
  const batch = await uploaded.json();
  await expect.poll(async () => (await (await page.request.get('/api/ssa/imports/' + batch.id)).json()).status).toBe('PREVIEW');
  expect((await page.request.post('/api/ssa/imports/' + batch.id + '/publish', {headers: csrf, data: {}})).ok()).toBe(true);
  await page.goto('/operacional/transferencias');
  await page.getByRole('link', {name: 'Saindo de SSA', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Transferências saindo de SSA'})).toBeVisible();
  const table = page.getByRole('region', {name: 'Viagens saindo de SSA', exact: true});
  await expect(table).toContainText('SAIDA-TESTE');
  await expect(table).not.toContainText('ENTRADA-TESTE');
  await expect(table).toContainText('FEC');
  await expect(table).toContainText('TST2B34');
  await expect(table).toContainText('TST3C45');
  await expect(table).toContainText('Motorista de teste');
  await page.getByLabel('Destino da viagem').selectOption('FEC');
  await expect(table.getByRole('button', {name: 'Ver 2 documentos da viagem SAIDA-TESTE'})).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Destino da viagem')).toHaveValue('FEC');
  await page.setViewportSize({width: 390, height: 844});
  await table.getByRole('button', {name: 'Ver 2 documentos da viagem SAIDA-TESTE'}).click();
  const dialog = page.getByRole('dialog', {name: 'Documentos da viagem SAIDA-TESTE'});
  await expect(dialog).toContainText('OUT-00001');
  await expect(dialog).toContainText('OUT-00002');
  await expect(dialog).not.toContainText('IN-00001');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await dialog.getByRole('button', {name: 'Fechar janela'}).click();
  await expect(dialog).not.toBeVisible();
  const search = page.getByLabel('Buscar viagem, carreta ou motorista');
  await search.click();
  await expect(search).toBeFocused();
  await search.pressSequentially('SEM-RESULTADO', {delay: 35});
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('SEM-RESULTADO');
  await expect(page.getByText('Nenhuma viagem de saída encontrada com os filtros selecionados.')).toBeVisible();
  await page.getByRole('link', {name: 'Limpar filtros', exact: true}).click();
  await expect(table).toContainText('SAIDA-TESTE');
  await test.info().attach('saidas-ssa-celular', {body: await page.screenshot({fullPage: true}), contentType: 'image/png'});
  await page.setViewportSize({width: 1440, height: 1000});
  await test.info().attach('saidas-ssa-desktop', {body: await page.screenshot({fullPage: true}), contentType: 'image/png'});
  await page.getByRole('link', {name: 'Chegando a SSA', exact: true}).click();
  await expect(page.getByRole('heading', {name: 'Mercadorias em transferência', exact: true})).toBeVisible();
  await page.getByRole('button', {name: 'Por etapa', exact: true}).click();
  await expect(page.getByRole('button', {name: 'Abrir viagem ENTRADA-TESTE', exact: true}).first()).toBeVisible();
});
