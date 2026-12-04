import { test, expect } from '@playwright/test';
import fs from 'node:fs';

const accountPath = process.env.PATRUS_TEST_ROOT + '/account.json';
const sizes = [
  [320, 568], [360, 800], [390, 844], [430, 932], [768, 1024], [1024, 768],
  [1280, 720], [1366, 768], [1920, 1080], [2560, 1440], [3440, 1440], [3840, 2160],
] as const;

test('Torre SSA se adapta aos tamanhos homologados e salva capturas', async ({ page }) => {
  fs.mkdirSync('.local/responsive', { recursive: true });
  const account = JSON.parse(fs.readFileSync(accountPath, 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();

  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto('/operacional/torre');
    await expect(page.locator('main h1')).toContainText('Torre de Controle');
    if(width===390){
      const more=page.getByRole('button',{name:'Mais ações'});
      await more.click();
      await expect(page.getByRole('button',{name:'Personalizar visualização'})).toBeVisible();
      await more.click();
      const relationLink=page.getByRole('link',{name:'Ir para a relação de viagens'});
      await relationLink.click();
      await expect(page.getByRole('region',{name:'Relação operacional de viagens'})).toBeFocused();
      await expect(page.getByText('Indicadores e análises',{exact:true})).toBeVisible();
    }
    const dimensions = await page.evaluate(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
      mainClient: document.querySelector('main')?.clientWidth || 0,
      mainScroll: document.querySelector('main')?.scrollWidth || 0,
    }));
    expect(dimensions.document, `documento excedeu ${width}x${height}: ${JSON.stringify(dimensions)}`).toBeLessThanOrEqual(width);
    expect(dimensions.body, `body excedeu ${width}x${height}: ${JSON.stringify(dimensions)}`).toBeLessThanOrEqual(width);
    expect(dimensions.mainScroll, `conteúdo principal excedeu ${width}x${height}: ${JSON.stringify(dimensions)}`).toBeLessThanOrEqual(dimensions.mainClient);
    await page.screenshot({ path: `.local/responsive/torre-${width}x${height}.png` });
  }

  await page.getByLabel('Horizonte de prazos').selectOption('next3');
  await expect(page).toHaveURL(/deadlinePreset=next3/);
  await page.getByLabel('Horizonte de prazos').selectOption('all');
  await expect(page).toHaveURL(/deadlinePreset=all/);

  const routes = [
    'paletes', 'apisul', 'dispatches', 'returns', 'transfers', 'pending', 'history', 'jacks',
    'drivers', 'vehicles', 'branches', 'reports', 'imports', 'users', 'settings', 'audit',
    'notifications', 'activities', 'maintenance', 'stock', 'balances', 'discrepancies',
    'operacional/dashboard', 'operacional/torre', 'operacional/descargas', 'operacional/docas',
    'operacional/armazem', 'operacional/documentos', 'operacional/prioridades',
    'operacional/tratamentos', 'operacional/agendamentos', 'operacional/ocorrencias',
    'operacional/relatorios', 'operacional/historico', 'operacional/importacoes',
    'operacional/configuracoes',
  ];
  for (const [width, height] of [[390, 844], [1366, 768]] as const) {
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.evaluate(path => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate')); }, `/${route}`);
      await expect(page.locator('main h1')).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow, `overflow horizontal em /${route} a ${width}px`).toBeLessThanOrEqual(0);
    }
  }

  for (const width of [320, 768, 1366]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [route, selector] of [
      ['produtividade', '.workspace-heatmap'], ['agendamentos', '.appointment-controls'],
      ['documentos', '.document-workspace'], ['importacoes', '.import-history'],
    ]) {
      await page.goto('/operacional/' + route);
      const section = page.locator(selector);
      await expect(section).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth), route).toBeLessThanOrEqual(width);
      if (route === 'produtividade') await expect(section.locator('strong')).toHaveCount(24);
      if (width !== 768) await section.screenshot({ path: '.local/responsive/' + route + '-' + width + '.png' });
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();
  await page.screenshot({ path: '.local/responsive/dashboard-390x844.png' });
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.screenshot({ path: '.local/responsive/dashboard-1366x768.png' });
});

test('login e solicitação de acesso cabem em retrato e paisagem', async ({ page }) => {
  await page.goto('/');
  for (const [width, height] of [[320,568],[844,390],[1076,1788],[1440,900]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Solicitar acesso' }).click();
    await expect(page.getByLabel('Matrícula')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: 'Voltar ao login' }).click();
    await expect(page.getByLabel('Usuário ou e-mail corporativo')).toBeVisible();
    if (height > width) {
      const header = await page.locator('.login-story').boundingBox();
      const card = await page.locator('.login-form').boundingBox();
      expect(card!.y).toBeLessThanOrEqual(header!.y + header!.height);
      expect((await page.locator('.login-panel').boundingBox())!.width).toBe(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});
