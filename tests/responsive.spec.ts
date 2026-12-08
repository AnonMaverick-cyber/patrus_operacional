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
    await expect(page.getByRole('heading',{level:1,name:'Torre de controle'})).toBeVisible();
    if(width===390){
      const more=page.getByRole('button',{name:'Mais ações'});
      await more.click();
      await expect(page.getByRole('button',{name:'Personalizar visualização'})).toBeVisible();
      await more.click();
      await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
      const relationLink=page.getByRole('link',{name:'Ir para a relação de viagens'});
      await relationLink.click();
      const results=page.getByRole('region',{name:'Relação operacional de viagens'});
      await expect(results).toBeFocused();
      const search=page.getByRole('search',{name:'Buscar na Torre'});
      await expect(search.getByRole('button',{name:'Buscar',exact:true})).toBeVisible();
      await search.getByRole('searchbox').fill('TESTE-SEM-RESULTADO');
      await search.getByRole('button',{name:'Buscar',exact:true}).click();
      await expect(page).toHaveURL(/q=TESTE-SEM-RESULTADO/);
      await page.getByRole('button',{name:'Limpar filtros'}).click();
      await page.goto('/operacional/torre?dueDate=2026-11-30&filter=waiting');
      const advancedButton=page.getByRole('button',{name:/^Filtros avançados/});
      await advancedButton.click();
      const advanced=page.getByRole('form',{name:'Filtros avançados'});
      await advanced.getByRole('button',{name:'Situação',exact:true}).click();
      await expect(advanced.getByRole('checkbox',{name:'Aguardando descarregamento',exact:true})).toBeChecked();
      await advanced.getByRole('button',{name:'Viagem e rota',exact:true}).click();
      await advanced.getByLabel('Motorista',{exact:true}).fill('TESTE-SEM-RESULTADO');
      await advanced.getByRole('button',{name:'Documentos e prazos',exact:true}).click();
      await advanced.getByLabel('Vencimento inicial').fill('2026-11-29');
      await advanced.getByLabel('Vencimento inicial').fill('');
      await advanced.getByRole('button',{name:'Rastreamento',exact:true}).click();
      await advanced.getByLabel('Distância mínima (km)').fill('10');
      await advanced.getByLabel('Distância máxima (km)').fill('9');
      await expect(advanced.getByRole('alert')).toContainText('A distância mínima');
      await expect(advanced.getByRole('button',{name:'Aplicar filtros'})).toBeDisabled();
      await advanced.getByLabel('Distância máxima (km)').fill('');
      await expect(page).not.toHaveURL(/driver=|kmMin=/);
      await advanced.getByRole('button',{name:'Aplicar filtros'}).click();
      await expect(page).toHaveURL(/driver=TESTE-SEM-RESULTADO.*kmMin=10/);
      await expect(page).toHaveURL(/dueDate=2026-11-30/);
      await expect(advanced).toBeVisible();
      await expect(page.getByRole('dialog',{name:'Filtros avançados'})).toHaveCount(0);
      await expect.poll(()=>advanced.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
      await advancedButton.click();
      await page.getByRole('button',{name:'Limpar filtros'}).click();
      await results.getByRole('button',{name:'Tabela',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Relação de viagens'})).toBeVisible();
      await results.getByRole('button',{name:'Voltar à carteira',exact:true}).click();
      const sort=await results.getByLabel('Ordenar viagens').boundingBox();
      const tableButton=await results.getByRole('button',{name:'Tabela',exact:true}).boundingBox();
      expect(sort?.width ?? 0).toBeGreaterThan(200);
      expect(tableButton?.y ?? 0).toBeGreaterThanOrEqual((sort?.y ?? 0)+(sort?.height ?? 0));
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

  await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
  await expect(page.getByRole('region',{name:'Situação das viagens',exact:true})).toBeVisible();
  await expect(page.getByLabel('Horizonte de prazos')).toBeVisible();
  await expect(page.getByLabel('Contar por')).toBeVisible();
  await expect(page.getByLabel('Referência dos prazos')).toBeVisible();
  await page.getByLabel('Horizonte de prazos').selectOption('next3');
  await expect(page).toHaveURL(/deadlinePreset=next3/);
  await page.getByLabel('Horizonte de prazos').selectOption('all');
  await expect(page).toHaveURL(/deadlinePreset=all/);

  const routes = [
    'branches', 'users', 'settings', 'audit', 'notifications',
    'operacional/apisul', 'operacional/transferencias', 'operacional/nao-embarcados',
    'operacional/dashboard', 'operacional/torre',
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
  for (const [width, height] of [[320,568],[360,800],[390,844],[768,1024],[844,390],[1024,768],[1076,1788],[1366,768],[1440,900],[1920,1080]]) {
    await page.setViewportSize({ width, height });
    await page.getByRole('button', { name: 'Solicitar acesso' }).click();
    await expect(page.getByLabel('Matrícula')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button', { name: 'Voltar ao login' }).click();
    await expect(page.getByLabel('Usuário ou e-mail corporativo')).toBeVisible();
    const frame = await page.locator('.access-frame').boundingBox();
    expect(frame!.x).toBe(0);
    expect(frame!.width).toBe(width);
    if (width >= 1024 && width > height) {
      expect(frame!.y).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
      const story = await page.locator('.access-story').boundingBox();
      const card = await page.locator('.access-card').boundingBox();
      expect(card!.x).toBeGreaterThanOrEqual(story!.x + story!.width);
    }
    if (width === 390 || width === 1920) {
      await page.screenshot({ path: `.local/responsive/login-${width}x${height}.png` });
    }
    if (height > width) {
      const header = await page.locator('.access-story').boundingBox();
      const card = await page.locator('.access-card').boundingBox();
      expect(card!.y).toBeLessThanOrEqual(header!.y + header!.height);
      expect((await page.locator('.access-panel').boundingBox())!.width).toBe(width);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('credenciais, teclado, feedback de conexão e recuperação', async ({ page }) => {
  await page.goto('/');
  const user = page.getByLabel('Usuário ou e-mail corporativo');
  const password = page.getByLabel('Senha', { exact: true });
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(user).toBeFocused();
  await expect(page.getByText('Informe sua senha.')).toBeVisible();
  await user.fill('usuario.inexistente');
  await user.press('Tab');
  await expect(password).toBeFocused();
  await password.fill('Invalida!12345');
  await page.getByRole('button', { name: 'Mostrar senha' }).click();
  await expect(password).toHaveAttribute('type','text');
  await page.getByRole('button', { name: 'Ocultar senha' }).click();
  await expect(password).toHaveAttribute('type','password');
  const invalid = page.waitForResponse(r => r.url().endsWith('/api/auth/login'));
  await password.press('Enter');
  expect((await invalid).status()).toBe(401);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/auth/login', async route => { await gate; await route.abort(); });
  await password.press('Enter');
  await expect(page.getByRole('button',{name:'Entrando...'})).toBeDisabled();
  release();
  await expect(page.getByText('Não foi possível conectar ao servidor. Tente novamente.')).toBeVisible();
  await page.unroute('**/api/auth/login');
  await page.getByRole('button',{name:'Esqueci minha senha'}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('E-mail corporativo').fill('inexistente@patrus.com.br');
  const recovery = page.waitForResponse(r => r.url().endsWith('/api/auth/recover'));
  await dialog.getByRole('button',{name:'Solicitar recuperação'}).click();
  expect((await recovery).ok()).toBeTruthy();
  await expect(dialog).toHaveCount(0);
  const account = JSON.parse(fs.readFileSync(accountPath,'utf8'));
  await user.fill(account.username);
  await password.fill(account.password);
  await password.press('Enter');
  await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
});
