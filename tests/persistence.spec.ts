import {expect,test} from '@playwright/test';
import fs from 'node:fs';
import {headers} from '../apps/api/src/ssa/import-reader';

test('central de importações, busca global e saúde usam a base publicada',async({page})=>{

 const account=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json','utf8'));
 await page.goto('/');
 await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
 await page.getByPlaceholder('Digite sua senha',{exact:true}).fill(account.password);
 await page.getByRole('button',{name:'Entrar no portal'}).click();
 await expect(page.getByRole('heading',{name:'Central de Inteligência Operacional'})).toBeVisible();
 const user=await(await page.request.get('/api/account')).json();
 const number='CENTRAL-'+Date.now().toString(36);
 const cells=Array(65).fill('');
 Object.assign(cells,{2:'SSA',4:number,5:'1',6:'RPS',20:'SSA',29:'Em Transferência',30:'SSA',34:8,53:number,54:'TST1A23',57:'FEC - SSA'});
 const csv=[headers,cells].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const upload=(name:string)=>page.request.post('/api/ssa/imports/upload',{
  headers:{'x-csrf-token':user.csrf},multipart:{
   mode:'incremental',referenceAt:new Date(Date.now()-300000).toISOString(),file:{name,mimeType:'text/csv',buffer:Buffer.from(csv)},
  },
 });
 const received=await upload('primeiro.csv');
 expect(received.ok()).toBe(true);
 const batch=await received.json();
 await expect.poll(async()=>(await(await page.request.get('/api/ssa/imports/'+batch.id)).json()).status).toBe('PUBLISHED');
 const repeat=await upload('renomeado.csv');
 expect(await repeat.json()).toMatchObject({duplicate:true,id:batch.id,status:'PUBLISHED'});
 await page.keyboard.press('Control+k');
 const search=page.getByRole('dialog',{name:'Busca global'});
 await search.getByLabel('Pesquisar no portal').fill(number);
 await expect(search.getByRole('link',{name:'RPS '+number,exact:true})).toBeVisible();
 await search.getByRole('link',{name:'RPS '+number,exact:true}).click();
 await expect(page.getByRole('heading',{name:'Documento '+number,exact:true})).toBeVisible();
 await page.goto('/operacional/saude');
 await expect(page.getByRole('heading',{name:'Saúde do Sistema',exact:true})).toBeVisible();
 await expect(page.getByText('Documentos únicos',{exact:true})).toBeVisible();
 await page.goto('/operacional/importacoes');
 await expect(page.getByRole('heading',{name:'Última base publicada'})).toBeVisible();
 await page.setViewportSize({width:390,height:844});
 await expect(page.getByRole('heading',{name:'Histórico de importações'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await page.getByRole('textbox',{name:'Buscar arquivo ou usuário'}).fill('primeiro.csv');
 await page.getByRole('combobox',{name:'Filtrar por estado'}).selectOption('published');
 await page.getByRole('button',{name:'primeiro.csv',exact:true}).click();
 await page.getByText('Dados de auditoria',{exact:true}).click();
 await expect(page.getByText('SHA-256',{exact:true})).toBeVisible();
 const invalidCsv=csv.replace('Em Transferência','');
 await page.locator('.import-drop').evaluate((zone,contents)=>{
   const transfer=new DataTransfer();
   transfer.items.add(new File([contents],'corrigir.csv',{type:'text/csv'}));
   zone.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:transfer}));
 },invalidCsv);
 await expect(page.getByRole('heading',{name:'O que corrigir na planilha'})).toBeVisible();
 await expect(page.locator('.import-issues tbody tr').first()).toContainText('2');
 await expect(page.getByRole('link',{name:'Baixar relatório completo em CSV'})).toBeVisible();
});
