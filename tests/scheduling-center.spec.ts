import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { headers as logisticsHeaders } from '../apps/api/src/ssa/import-reader';
import { readFileSync } from 'node:fs';

test.beforeEach(async ({page}) => {
  const account = JSON.parse(readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Entrar no portal'}).click();
  await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
});

test('central abre a fila e consulta as áreas da filial',async ({page})=>{
  const initial=page.waitForResponse(r=>{
    const url=new URL(r.url());
    return url.pathname==='/api/ssa/scheduling-queue' && url.searchParams.get('preset')==='dinamica';
  });
  await page.goto('/operacional/agendamento');
  expect((await initial).ok()).toBe(true);
  await expect(page).toHaveURL(/\/agendamento\/documentos\?preset=dinamica$/);
  await expect(page.getByRole('heading',{name:'Documentos e tratativas'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Dinâmica principal',exact:true})).toHaveAttribute('aria-pressed','true');
  for (const [preset,label] of [['dinamica-des','Dinâmica DES'],['dinamica-2','Dinâmica (2)']]) {
    const response=page.waitForResponse(r=>{
      const url=new URL(r.url());
      return url.pathname==='/api/ssa/scheduling-queue' && url.searchParams.get('preset')===preset;
    });
    const button=page.getByRole('button',{name:label,exact:true});
    await button.click();
    expect((await response).ok()).toBe(true);
    await expect(button).toHaveAttribute('aria-pressed','true');
  }
  const nav=page.getByRole('navigation',{name:'Central de agendamentos',exact:true});
  await expect(nav).toBeVisible();
  await expect(nav.getByRole('link',{name:'Calendário'})).toHaveCount(0);
  for (const [label,path] of [
    ['Visão geral','scheduling-reports'],['Clientes agendados','scheduling-clients'],
    ['Usuários da origem','scheduling-rules'],['Histórico','scheduling-audit'],
  ]) {
    const response=page.waitForResponse(r=>r.url().includes('/api/ssa/'+path) && r.request().method()==='GET');
    await nav.getByRole('link',{name:label,exact:true}).click();
    expect((await response).ok()).toBe(true);
    await expect(nav.getByRole('link',{name:label,exact:true})).toHaveAttribute('aria-current','page');
  }
  await nav.getByRole('link',{name:'Importações',exact:true}).click();
  await expect(page.getByRole('link',{name:'Importações',exact:true}).and(nav.locator('[aria-current=page]'))).toBeVisible();
});

test('rotas antigas não expõem o calendário nem o cadastro de agendamento',async ({page})=>{
  await page.goto('/operacional/agendamentos?view=list');
  await expect(page.getByRole('link',{name:'Voltar ao dashboard operacional'})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Central de agendamentos'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Novo agendamento'})).toHaveCount(0);

  await page.goto('/operacional/agendamento/calendario');
  await expect(page.getByText('Área de agendamento indisponível para este acesso.',{exact:true})).toBeVisible();
  await expect(page.getByLabel('Calendário operacional')).toHaveCount(0);
  await page.getByRole('navigation',{name:'Central de agendamentos'}).getByRole('link',{name:'Documentos e tratativas'}).click();
  await expect(page.getByRole('heading',{name:'Documentos e tratativas'})).toBeVisible();
});

test('Qualidade preserva o cliente na correção cadastral e registra a revisão após reimportar',async ({page})=>{
  const {csrf}=await (await page.request.get('/api/account')).json();
  const documentNumber='QUAL-'+randomUUID().slice(0,8);
  const originalTax='04252011000110',correctedTax='12ABC34501DE35';
  const clientName='Cliente '+documentNumber;
  const headers={'x-csrf-token':csrf};
  const create=await page.request.post('/api/ssa/scheduling-clients',{headers,data:{cnpj_normalized:originalTax,legal_name:clientName}});
  expect(create.ok(),await create.text()).toBe(true);
  const client=await create.json();
  async function publish(tax:string){
    const cells=Array(65).fill('');
    Object.assign(cells,{2:'SSA',4:documentNumber,5:'1',6:'RPS',13:clientName,14:tax,20:'SSA',29:'Em Transferência',30:'SSA',34:'1'});
    const csv=[logisticsHeaders,cells].map(row=>row.join(';')).join('\r\n');
    const uploaded=await page.request.post('/api/ssa/imports/upload',{headers,multipart:{
      mode:'incremental',referenceAt:new Date().toISOString(),
      file:{name:documentNumber+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}
    }});
    expect(uploaded.ok(),await uploaded.text()).toBe(true);
    const batch=await uploaded.json();
    await expect.poll(async()=>(await (await page.request.get('/api/ssa/imports/'+batch.id)).json()).status).toBe('PUBLISHED');
  }
  async function linked(){
    const response=await page.request.get('/api/ssa/scheduling-queue',{params:{q:documentNumber,programmed:'all'}});
    expect(response.ok()).toBe(true);
    const {items}=await response.json();
    expect(items).toHaveLength(1);
    return items[0];
  }
  await publish(originalTax);
  const first=await linked();
  expect(first.customerId).toBe(client.id);
  const corrected=await page.request.patch('/api/ssa/scheduling-clients/'+client.id,{headers,
    data:{cnpj_normalized:correctedTax,legal_name:clientName+' corrigido',version:client.version}});
  expect(corrected.ok(),await corrected.text()).toBe(true);
  expect(await linked()).toMatchObject({id:first.id,customerId:client.id,customerName:clientName+' corrigido'});
  await publish('11222333000181');
  expect(await linked()).toMatchObject({id:first.id,customerId:client.id,cnpj:'11222333000181'});
  await page.goto('/operacional/agendamento/qualidade');
  await page.getByLabel('Tipo de inconsistência').selectOption('CLIENT_CONFLICT');
  const issue=page.getByRole('row').filter({hasText:documentNumber});
  await issue.getByRole('button',{name:'Revisar'}).click();
  const dialog=page.getByRole('dialog',{name:'Revisar divergência'});
  await dialog.getByLabel('Justificativa').fill('Conferido com o cadastro da filial.');
  await dialog.getByRole('button',{name:'Confirmar revisão'}).click();
  await expect(issue).toHaveCount(0);
  await page.getByLabel('Status de revisão').selectOption('reviewed');
  await expect(issue).toContainText('Conferido com o cadastro da filial.');
  expect(await linked()).toMatchObject({id:first.id,customerId:client.id});
});
