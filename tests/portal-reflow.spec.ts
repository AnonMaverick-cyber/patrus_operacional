import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const operationalRoutes = [
  'dashboard', 'torre', 'transferencias', 'nao-embarcados', 'auditorias',
  'armazem', 'documentos', 'prioridades', 'tratamentos', 'agendamentos',
  'ocorrencias', 'distribuicao', 'calamo', 'produtividade', 'relatorios',
  'historico', 'resumo', 'apisul', 'integracoes', 'saude', 'importacoes',
  'configuracoes', 'tv',
].map(route => '/operacional/' + route);

async function login(page: Page) {
  const account = JSON.parse(readFileSync(join(process.env.PATRUS_TEST_ROOT!, 'account.json'), 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();
}

async function outsideViewport(page: Page, selector: string) {
  return page.locator(selector).evaluateAll(elements => elements.flatMap(element => {
    const bounds = element.getBoundingClientRect();
    const width = document.documentElement.clientWidth;
    if (!bounds.width || !bounds.height || (bounds.left >= -1 && bounds.right <= width + 1)) return [];
    for (let parent = element.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
      if (/^(auto|scroll)$/.test(getComputedStyle(parent).overflowX)) return [];
    }
    return [{
      element: element.tagName + '.' + [...element.classList].join('.'),
      text: element.textContent?.trim().slice(0, 45),
      left: Math.round(bounds.left),
      right: Math.round(bounds.right),
    }];
  }));
}

async function expectReflow(page: Page, width: number, selector: string) {
  const viewport = { width, height: Math.round(width * 768 / 1366) };
  await page.setViewportSize(viewport);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const description = page.url() + ' a ' + width + ' px';
  expect.soft(await outsideViewport(page, selector), description).toEqual([]);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect.soft(overflow, description).toBeLessThanOrEqual(1);
}

test('portal reorganiza as rotas conforme a largura disponível durante o zoom', async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  for (const route of [...operationalRoutes, '/users', '/branches', '/settings', '/audit', '/notifications', '/search']) {
    await page.evaluate(path => {
      history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, route);
    await expect(page.locator('#portal-main .route-loading')).toHaveCount(0);
    await expect(page.locator('#portal-main').locator('h1, h2').first()).toBeVisible();
    await expect(page.locator('#portal-main .skeleton-group')).toHaveCount(0);
    // Browser zoom reduces the layout viewport in CSS pixels.
    for (const width of [1366, 1092, 910, 721, 683, 390, 320, 280]) {
      await expectReflow(page, width, '#portal-main :is(h1,h2,h3,button,input,select,textarea,form,.panel,table), .app-footer > span, .shell-header :is(button,summary,.shell-clock)');
    }
  }
});

test('navegação, ferramentas e diálogos continuam acessíveis com zoom alto', async ({ page }) => {
  await login(page);
  await page.setViewportSize({ width: 910, height: 512 });
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  const menu = page.getByRole('dialog', { name: 'Menu principal' });
  await expect(menu.getByRole('navigation')).toBeVisible();
  await page.setViewportSize({ width: 1366, height: 768 });
  await expect(menu).toHaveCount(0);
  await page.setViewportSize({ width: 280, height: 180 });
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await expect(menu).toBeVisible();
  const menuLinks = menu.getByRole('navigation').getByRole('link');
  await menuLinks.last().scrollIntoViewIfNeeded();
  await expect(menuLinks.last()).toBeInViewport();
  await menu.getByRole('button', { name: 'Fechar navegação' }).click();
  await page.getByLabel('Mais ferramentas do portal').click();
  expect(await outsideViewport(page, '.ops-shell-tools > div, .ops-shell-tools button, .ops-shell-tools select')).toEqual([]);
  await page.getByLabel('Mais ferramentas do portal').click();
  await page.getByRole('button', { name: 'Buscar no portal' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  expect(await outsideViewport(page, '.modal, .modal-head button, .modal-body input')).toEqual([]);
  await dialog.locator('input').first().fill('Viagem');
  await expect(dialog.locator('input').first()).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('login cabe em telas estreitas, com campos e ações acessíveis', async ({ page }) => {
  await page.goto('/');
  for (const width of [1366, 910, 683, 390, 320, 280]) {
    await expectReflow(page, width, '.patrus-access :is(h1,h2,input,button)');
    const submit = page.getByRole('button', { name: 'Entrar no portal' });
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport();
  }
});
