import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

test('central usa as consultas reais, preserva o calendário e abre as áreas da filial', async ({page}) => {
  const account = JSON.parse(readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Entrar no portal'}).click();
  await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
  await page.goto('/operacional/agendamento');
  await expect(page).toHaveURL(/\/agendamento\/documentos$/);
  await expect(page.getByRole('heading',{name:'Documentos e tratativas'})).toBeVisible();
  await page.goto('/operacional/agendamentos?view=list');
  const nav=page.getByRole('navigation',{name:'Central de agendamentos',exact:true});
  await expect(nav).toBeVisible();
  await expect(page.getByRole('heading',{name:'Central de agendamentos'})).toBeVisible();
  for (const [label,path] of [
    ['Visão geral','scheduling-reports'],['Documentos e tratativas','scheduling-queue'],['Clientes agendados','scheduling-clients'],
    ['Usuários da origem','scheduling-rules'],['Histórico','scheduling-audit'],
  ]) {
    const response=page.waitForResponse(r=>r.url().includes('/api/ssa/'+path) && r.request().method()==='GET');
    await nav.getByRole('link',{name:label,exact:true}).click();
    expect((await response).ok()).toBe(true);
    await expect(nav.getByRole('link',{name:label,exact:true})).toHaveAttribute('aria-current','page');
  }
  await nav.getByRole('link',{name:'Importações',exact:true}).click();
  await expect(page.getByRole('link',{name:'Importações',exact:true}).and(nav.locator('[aria-current=page]'))).toBeVisible();
  await nav.getByRole('link',{name:'Calendário'}).click();
  await expect(page.getByLabel('Calendário operacional')).toBeVisible();
});
