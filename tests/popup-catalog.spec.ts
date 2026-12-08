import {test,expect,inspectDialog} from './dialog-review';
import fs from 'node:fs';
for(const [route,button] of [
 ['/branches','Cadastrar filial'],['/users','Cadastrar usuário'],
 ['/operacional/apisul','Registrar posição'],
 ['/operacional/agendamentos','Novo agendamento'],['/operacional/produtividade','Configurar metas'],
 ['/operacional/torre','Filtros avançados'],['/operacional/torre','Colunas de datas'],
])test('pop-up preenchido: '+button,async({page})=>{
 const account=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT+'/account.json','utf8'));
 await page.goto('/');await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);await page.getByLabel('Senha',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Entrar no portal'}).click();await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
 await page.goto(route);
 if(route==='/operacional/torre'){
  await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
  if(button==='Colunas de datas') await page.getByRole('button',{name:'Tabela',exact:true}).click();
 }
 await page.getByRole('button',{name:button,exact:true}).click();
 const dialog=page.getByRole('dialog');await expect(dialog).toBeVisible();
 for(const input of await dialog.locator('input:not([type]),input[type=text],textarea').all())if(await input.isVisible()&&await input.isEditable())await input.fill('Conferência sintética da operação · '+ 'Informação detalhada para validar a organização. '.repeat(3));
 await inspectDialog(page,dialog,button.replaceAll(' ','-'));
 await page.keyboard.press('Escape');
 if(await dialog.getByRole('button',{name:'Descartar alterações'}).isVisible())await dialog.getByRole('button',{name:'Descartar alterações'}).click();
 await expect(dialog).toBeHidden();
});
