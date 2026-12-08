import {test,expect} from '@playwright/test';
import fs from 'node:fs';

test('menu móvel, foco de modal, alteração não salva, tema e conexão',async({page,context})=>{

 const credentials=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json','utf8'));
 await page.setViewportSize({width:390,height:844});
 await page.goto('/');
 await page.getByRole('button',{name:'Entrar no portal'}).click();
 const login=page.getByLabel('Usuário ou e-mail corporativo');
 await expect(login).toHaveAttribute('aria-invalid','true');
 await expect(login).toBeFocused();
 await login.fill(credentials.username);
 await page.getByLabel('Senha',{exact:true}).fill(credentials.password);
 await page.getByRole('button',{name:'Entrar no portal'}).click();
 const openMenu=page.getByRole('button',{name:'Abrir menu'});
 await expect(openMenu).toBeVisible();
 await expect(page.locator('#portal-sidebar')).toHaveAttribute('inert','');
 await openMenu.click();
 const menu=page.getByRole('dialog',{name:'Menu principal'});
 await expect(menu).toBeVisible();
 const closeMenu=menu.getByRole('button',{name:'Fechar navegação'});
 await expect(closeMenu).toBeFocused();
 await page.keyboard.press('Shift+Tab');
 await expect(closeMenu).not.toBeFocused();
 await page.keyboard.press('Tab');
 await expect(closeMenu).toBeFocused();
 await page.keyboard.press('Escape');
 await expect(menu).toHaveCount(0);
 await expect(openMenu).toBeFocused();

 await page.goto('/branches');
 const create=page.getByRole('button',{name:'Cadastrar filial'});
 await create.click();
 const dialog=page.getByRole('dialog');
 await dialog.getByLabel('Nome',{exact:true}).fill('Rascunho descartado');
 await page.keyboard.press('Escape');
 await expect(dialog.getByRole('button',{name:'Continuar editando'})).toBeFocused();
 await dialog.getByRole('button',{name:'Descartar alterações'}).click();
 await expect(dialog).toHaveCount(0);
 await expect(create).toBeFocused();

 await expect(page.locator('html')).toHaveAttribute('data-theme','light');
 await page.getByLabel('Mais ferramentas do portal').click();
 await page.getByRole('button',{name:'Usar tema escuro'}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await expect.poll(async()=>(await (await page.request.get('/api/account')).json()).user.preferences.theme).toBe('dark');
 await page.reload();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await context.setOffline(true);
 await expect(page.getByRole('status').getByText(/Sem conexão/)).toBeVisible();
 await context.setOffline(false);
 await expect(page.getByText(/Sem conexão. As informações/)).toHaveCount(0);
 await page.getByLabel('Mais ferramentas do portal').click();
 await page.getByRole('button',{name:'Usar tema claro'}).click();
});
