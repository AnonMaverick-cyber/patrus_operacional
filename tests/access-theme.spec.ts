import {test,expect} from '@playwright/test';
for(const colorScheme of ['light','dark'] as const){
  for(const [width,height] of [[390,844],[1440,900]]){
    test('login vermelho e branco '+colorScheme+' '+width,async({page},testInfo)=>{
      await page.emulateMedia({colorScheme});
      await page.setViewportSize({width,height});
      await page.goto('/');
      await expect(page.getByRole('heading',{name:'Acesse sua conta'})).toBeVisible();
      await expect(page.locator('.access-card')).toHaveCSS('background-color','rgb(255, 255, 255)');
      await expect(page.locator('.access-card h1')).toHaveCSS('color','rgb(168, 0, 42)');
      await expect(page.getByLabel('Senha',{exact:true})).toHaveCSS('background-color','rgb(255, 255, 255)');
      await expect(page.locator('.access-intro')).toHaveCSS('color','rgb(95, 95, 95)');
      expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
      await page.screenshot({path:testInfo.outputPath('login.png'),fullPage:true});
      await page.getByRole('button',{name:'Solicitar acesso',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Solicitar acesso'})).toBeVisible();
      await expect(page.locator('.access-card')).toHaveCSS('background-color','rgb(255, 255, 255)');
    });
  }
}
