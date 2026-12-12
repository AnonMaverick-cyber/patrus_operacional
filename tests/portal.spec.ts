import {inspectDialog} from './dialog-review';
import { test, expect } from './dialog-review';
import type {Locator,Page} from '@playwright/test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import * as XLS from '@e965/xlsx';
import { headers as logisticsHeaders } from '../apps/api/src/ssa/import-reader';
const stamp = Date.now().toString(36).toUpperCase();

async function expectAlignedColumns(table:Locator){
 const misaligned=await table.evaluate((element:HTMLTableElement)=>{
  const headers=Array.from(element.tHead!.rows).at(-1)!.cells;
  const cells=element.querySelector<HTMLTableRowElement>('tbody tr:not(.tower-group-row, .tower-group-subtotal)')!.cells;
  const totals=Array.from(element.tFoot?.rows??[]);
  return Array.from(headers).flatMap((header,index)=>{
   const alignment=header.classList.contains('numeric')?'end':'start';
   const headerStyle=getComputedStyle(header);
   const sort=header.querySelector('.op-sort');
   const column=[cells[index],...totals.map(row=>row.cells[index])];
   const matches=column.every(cell=>{
    const style=getComputedStyle(cell);
    return style.textAlign===alignment&&style.paddingInlineStart===headerStyle.paddingInlineStart&&
      style.paddingInlineEnd===headerStyle.paddingInlineEnd;
   });
   return matches&&headerStyle.textAlign===alignment&&(!sort||getComputedStyle(sort).textAlign===alignment)
    ? [] : [header.textContent?.trim()];
  });
 });
 expect(misaligned).toEqual([]);
}

for(const scenario of [
 {day:'2027-12-31',first:'Sexta-feira',firstDate:'31/12',next:'Sábado',nextDate:'01/01',nextIso:'2028-01-01',mondayBucket:'D+3'},
 {day:'2028-01-01',first:'Sábado',firstDate:'01/01',next:'Domingo',nextDate:'02/01',nextIso:'2028-01-02',mondayBucket:'D+2'},
]){
test(scenario.first+' mostra vencimentos de segunda no painel e no resumo da torre',async({page})=>{
 const {day,first,firstDate,next,nextDate,nextIso,mondayBucket}=scenario;
 await page.route('**/api/ssa/dashboard',async route=>{
  const response=await route.fetch(),data=await response.json();
  data.day=day;
  data.charts.find((chart:any)=>chart.title==='Documentos por prazo').rows=[
   {label:mondayBucket==='D+2'?'D+3':'D+2',value:81},{label:mondayBucket,value:13},
  ];
  await route.fulfill({response,json:data});
 });
 await page.route('**/api/ssa/dashboard/trips?**',async route=>{
  const response=await route.fetch(),data=await response.json();
  data.tableItems=[{trip:'SEXTA-SSA',priority:'P2',status:'Em transferência',statusKey:'transfer',volumes:99,docs:99,
   byDate:{[day]:{docs:5},[nextIso]:{docs:2},'2028-01-03':{docs:13}}}];
  await route.fulfill({response,json:data});
 });
 await page.goto('/operacional/dashboard');
 const planning=page.getByRole('region',{name:'Planejamento de prazos'});
 for(const [label,date] of [[first,day],[next,nextIso],['Segunda-feira','2028-01-03']]){
  await expect(planning.getByRole('link',{name:new RegExp(label)})).toHaveAttribute('href','/operacional/documentos?filter=open&dueDate='+date);
 }
 const monday=planning.getByRole('link',{name:/Segunda-feira/});
 await expect(monday).toContainText('13');
 const lookup=page.getByRole('region',{name:'Viagens da operação'});

 await expect(lookup.locator('tbody .ops-date-column').nth(0).getByRole('button')).toContainText('5');
 await expect(lookup.locator('tbody .ops-date-column').nth(1).getByRole('button')).toContainText('2');
 await expect(lookup.locator('tbody .ops-date-column').nth(2).getByRole('button')).toContainText('13');
 await page.setViewportSize({width:390,height:844});
 const tripMonday=lookup.locator('.ops-mobile-trip').getByRole('button',{name:/^13.*Ver documentos/});
 await expect(async()=>{
  await tripMonday.scrollIntoViewIfNeeded();
  await expect(tripMonday).toBeInViewport();
 }).toPass({timeout:10000});
 const dateResponse=page.waitForResponse(r=>r.url().includes('/api/ssa/documents?')&&r.url().includes('dueDate=2028-01-03'));
 await tripMonday.click();
 expect((await dateResponse).ok()).toBe(true);
 const dateDialog=page.getByRole('dialog');
 await expect(dateDialog).toBeVisible();
 await dateDialog.getByRole('button',{name:'Fechar janela'}).click();
 await monday.scrollIntoViewIfNeeded();
 await expect(monday).toBeInViewport();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await monday.click();
 await expect(page.getByText(/Vencimento em 03\/01\/2028/)).toBeVisible();
 await page.setViewportSize({width:1440,height:1000});
 await page.route('**/api/ssa/trips?*',async route=>{
  const response=await route.fetch(),data=await response.json();
  const dates=Array.from({length:8},(_,i)=>({key:new Date(Date.parse(day)+i*86400000).toISOString().slice(0,10)}));
  await route.fulfill({response,json:{...data,day,window:{...data.window,from:day,to:dates[7].key,dates}}});
 });
 await page.goto('/operacional/torre');
 await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 const summary=page.getByRole('tabpanel',{name:'Resumo'});
 for(const label of [first+' '+firstDate,next+' '+nextDate,'Segunda-feira 03/01']){
  await expect(summary.getByRole('columnheader',{name:new RegExp(label)}).first()).toBeVisible();
 }
});

}

test('Aplicar colunas mostra sete dias e respeita as opções de fim de semana',async({page})=>{
 await page.goto('/operacional/torre');
 await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 const open=page.getByRole('button',{name:'Colunas de datas',exact:true});
 const dialog=page.getByRole('dialog',{name:'Colunas de datas'});
 await open.click();
 await dialog.getByLabel('Datas exibidas').selectOption('next7');
 await dialog.getByLabel('Agrupar datas').selectOption('day');
 await dialog.getByLabel('Ocultar datas sem documentos').uncheck();
 await dialog.getByLabel('Exibir fins de semana').check();
 await dialog.getByRole('button',{name:'Aplicar colunas'}).click();
 const prazos=page.getByRole('tabpanel',{name:'Prazos'});
 const headers=prazos.locator('thead th').filter({hasText:/\d{2}\/\d{2}/});
 await expect(headers).toHaveCount(7);
 await open.click();
 await expect(dialog.getByLabel('Datas exibidas')).toHaveValue('next7');
 await dialog.getByLabel('Exibir fins de semana').uncheck();
 await dialog.getByLabel('Exibir sem prazo').uncheck();
 await dialog.getByRole('button',{name:'Aplicar colunas'}).click();
 await expect(headers).toHaveCount(5);
 await expect(prazos.getByRole('columnheader',{name:/Sem prazo/})).toHaveCount(0);
});
async function openReferenceTrips(page:Page, stamp:string, occurrence?:string){
 const account=await(await page.request.get('/api/account')).json(),csrf={'x-csrf-token':account.csrf};
 const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const rows=['Em Transferência','Aguardando Descarregamento'].map((status,i)=>{const cells=Array(65).fill('');Object.assign(cells,{2:'SSA',4:'REL-'+stamp+i,5:'1',6:'RPS',20:'SSA',23:tomorrow,29:status,30:'SSA',34:7+i,53:'REL-'+stamp+'-'+i,54:'TST1A23',55:'Motorista teste',57:'FEC - SSA'});if(i===0&&occurrence)cells[37]=occurrence;return cells;});
 const csv=[logisticsHeaders,...rows].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const uploaded=await page.request.post('/api/ssa/imports/preview',{headers:csrf,multipart:{mode:'incremental',referenceAt:new Date().toISOString(),file:{name:'relacao.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});expect(uploaded.ok()).toBe(true);const batch=await uploaded.json();
 await expect.poll(async()=>{const status=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();return ['PREVIEW','FAILED'].includes(status.status)?status.status:'PROCESSING';}).toMatch(/PREVIEW|FAILED/);const importState=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();expect(importState.status,JSON.stringify(importState)).toBe('PREVIEW');expect((await page.request.post('/api/ssa/imports/'+batch.id+'/publish',{headers:csrf,data:{}})).ok()).toBe(true);
 await page.goto('/operacional/torre?q=REL-'+stamp);
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await expect(page.getByRole('row',{name:'Total desta página'})).toHaveCount(0);
 return tomorrow;
}
test('relação operacional: datas, totais, personalização salva, painel e exportação',async({page})=>{
 const tomorrow=await openReferenceTrips(page,stamp);
 const matrix=page.getByRole('tabpanel',{name:'Resumo'});
 await page.getByRole('button',{name:'Painel operacional',exact:true}).click();
 const urgent=page.locator('.tower-due-panel');
 await urgent.getByRole('button',{name:/^(Vencem amanhã|(?:Sábado|Domingo) \d{2}\/\d{2}) 2$/}).click();
 const urgentDrawer=page.getByRole('dialog',{name:/^(Vencem amanhã|(?:Sábado|Domingo))/});
 await expect(urgentDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true})).toBeVisible();
 await urgentDrawer.getByRole('button',{name:'Fechar janela'}).click();
 await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
 const tintedRows=matrix.locator('tr.op-tinted-row');
 await expect(tintedRows).toHaveCount(2);
 await expectAlignedColumns(matrix.locator('table'));
 const fills=await tintedRows.evaluateAll(rows=>rows.map(row=>Array.from(row.querySelectorAll('td'),cell=>getComputedStyle(cell).backgroundColor)));
 expect(new Set(fills[0]).size).toBe(1);
 expect(new Set(fills[1]).size).toBe(1);
 expect(fills[0][0]).not.toBe(fills[1][0]);
 await page.getByRole('tab',{name:'Resumo'}).focus();
 await page.keyboard.press('ArrowRight');
 const deadlines=page.getByRole('tabpanel',{name:'Prazos'});
 await expect(deadlines.locator('th.deadline-tomorrow')).toBeVisible();
 await expect(deadlines.getByRole('columnheader',{name:/^Motorista/})).toHaveCount(0);
 await page.getByRole('tab',{name:'Rastreamento'}).click();
 await expect(page.getByRole('columnheader',{name:/^Localização/})).toBeVisible();
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await expect(page).toHaveURL(new RegExp('q=REL-'+stamp));
 await expect(page.getByRole('button',{name:/Mostrar linhas da página|Limitar altura/})).toHaveCount(0);
 await expect(page.getByRole('region',{name:'Tabela operacional'})).toHaveCSS('max-height','none');
 const viewport=page.getByRole('region',{name:'Tabela operacional'});
 expect(await viewport.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(1);
 await page.getByRole('tab',{name:'Resumo'}).click();
 await page.getByLabel('Agrupamento',{exact:true}).selectOption('status');
 const transferGroup=page.getByRole('button',{name:/^Em transferência 1 viagens/});
 await expect(transferGroup).toHaveAttribute('aria-expanded','true');
 await transferGroup.click();
 await expect(transferGroup).toHaveAttribute('aria-expanded','false');
 await page.getByLabel('Agrupamento',{exact:true}).selectOption('none');
 await page.getByRole('button',{name:/^Filtros avançados/}).click();
 const advanced=page.getByRole('form',{name:'Filtros avançados'});
 await expect(page.getByRole('dialog',{name:'Filtros avançados'})).toHaveCount(0);
 await advanced.getByRole('button',{name:'Documentos e prazos',exact:true}).click();
 await advanced.getByLabel('Vencimento inicial').fill(tomorrow);
 await advanced.getByRole('button',{name:'Aplicar filtros'}).click();
 await expect(page).toHaveURL(/dueFrom=/);
 await page.getByRole('button',{name:/^Filtros avançados/}).click();
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await page.getByRole('button',{name:'Remover Vencimento a partir de'}).click();
 await page.getByRole('button',{name:'Mais ações'}).click();
 await page.getByLabel('Modo da torre').selectOption('analytical');
 await page.getByRole('button',{name:'Painel operacional',exact:true}).click();
 const chartToggle=page.getByRole('button',{name:/Distribuição de vencimentos/});
 if(await chartToggle.getAttribute('aria-expanded')==='false')await chartToggle.click();
 const plot=page.getByRole('region',{name:'Gráfico de documentos por vencimento'});
 await plot.getByRole('button',{name:/^(?:Amanhã|Sábado|Domingo) .* 2 documentos$/}).click();
 const docsDrawer=page.getByRole('dialog',{name:/^(Amanhã|Sábado|Domingo)/});
 await expect(docsDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true})).toBeVisible();
 await docsDrawer.getByRole('button',{name:'Fechar janela'}).click();
 await page.getByRole('button',{name:'Consulta de viagens',exact:true}).click();
 await page.getByRole('button',{name:'Personalizar visualização',exact:true}).click();
 let panel=page.getByRole('dialog',{name:'Personalizar visualização'});
 await panel.getByRole('button',{name:'Colunas',exact:true}).click();
 await panel.getByRole('checkbox',{name:'Motorista',exact:true}).uncheck();
 await panel.getByRole('button',{name:'Cancelar',exact:true}).click();
 await expect(page.getByRole('columnheader',{name:/^Motorista/})).toBeVisible();
 await page.getByRole('button',{name:'Personalizar visualização',exact:true}).click();
 await panel.getByRole('button',{name:'Colunas',exact:true}).click();
 await panel.getByRole('checkbox',{name:'Motorista',exact:true}).uncheck();
 await panel.getByRole('button',{name:'Aplicar alterações'}).click();
 await expect(panel).not.toBeVisible();
 await expect(page.getByRole('columnheader',{name:/^Motorista/})).toHaveCount(0);
 await page.locator('.tower-header').getByRole('button',{name:'Consultas salvas',exact:true}).click();
 await page.getByRole('dialog',{name:'Consultas salvas'}).getByRole('button',{name:'Duplicar',exact:true}).click();
 panel=page.getByRole('dialog',{name:'Duplicar visualização'});
 await panel.getByLabel('Nome da visualização').fill('Minha relação '+stamp);
 await panel.getByLabel('Usar como visualização padrão').check();
 await panel.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect(panel).not.toBeVisible();
 await page.reload();
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 await expect(page.getByRole('columnheader',{name:/^Total Geral/})).toBeVisible();
 await expect(page.getByRole('columnheader',{name:/^Motorista/})).toHaveCount(0);
 await page.getByRole('button',{name:'REL-'+stamp+'-0',exact:true}).click();await expect(page.getByRole('dialog',{name:'Viagem REL-'+stamp+'-0'})).toBeVisible();await page.getByRole('button',{name:'Fechar janela',exact:true}).click();
 await page.getByRole('button',{name:'Mais ações'}).click();
 await page.getByRole('button',{name:'Exportar',exact:true}).click();
 const download=page.waitForEvent('download');
 await page.getByRole('button',{name:'Excel (.xlsx)',exact:true}).click();
 expect((await download).suggestedFilename()).toContain('.xlsx');
 await page.locator('.tower-header').getByRole('button',{name:'Usar tema escuro'}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await expect(tintedRows.first().locator('td').first()).not.toHaveCSS('background-color',fills[0][0]);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('tab',{name:'Documentos'}).click();
 const mobileRecords=page.getByRole('tabpanel',{name:'Documentos'}).locator('.op-mobile-record.op-tinted-row');
 await expect(mobileRecords.first()).toBeVisible();
 await expect(mobileRecords.first().getByText('RPS',{exact:true})).not.toBeVisible();
 await mobileRecords.first().getByText('Detalhes da viagem',{exact:true}).click();
 await expect(mobileRecords.first().getByText('RPS',{exact:true})).toBeVisible();
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('tab',{name:'Resumo'}).click();
 await page.locator('.tower-header').getByRole('button',{name:'Usar tema claro'}).click();
 await page.screenshot({path:'.local/torre-relacao-operacional.png',fullPage:true});
});
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window.crypto, 'randomUUID', { value: undefined, configurable: true });
  });
  const account = JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json', 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();
});
test('navega em todos os módulos sem erros de aplicação e funciona no celular', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const route of [
    'branches', 'users', 'settings', 'audit', 'notifications',
    'operacional/apisul', 'operacional/transferencias', 'operacional/nao-embarcados',
    'operacional/dashboard', 'operacional/torre',
    'operacional/armazem', 'operacional/documentos',
    'operacional/prioridades', 'operacional/tratamentos', 'operacional/agendamento', 'operacional/ocorrencias',
    'operacional/relatorios', 'operacional/historico', 'operacional/importacoes',
    'operacional/configuracoes',
  ]) {
    // Exercise client navigation without reloading session/catalog queries on
    // every route. Direct entry is covered by the other browser workflows.
    await page.evaluate(path=>{window.history.pushState({},'',path);window.dispatchEvent(new PopStateEvent('popstate'));},`/${route}`);
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('main')).not.toContainText('Não foi possível concluir a operação.');
  }
  expect(errors).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Dashboard operacional' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('link',{name:'Dashboard',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
  await page.screenshot({ path: '.local/mobile.png', fullPage: true });
});
test('dashboard destaca gráficos no topo e calcula proporções sem perder os demais status', async ({page}) => {
  await page.route('**/api/ssa/dashboard',async route=>{
    const response=await route.fetch(),data=await response.json();
    const labels=['Aguardando distribuição','Distribuído','Em trânsito','Em transferência','Pendente','Aguardando descarga','Em conferência'];
    const docs=[400,250,150,100,50,30,20],volumes=[800,600,450,400,200,100,50];
    data.charts.find((chart:any)=>chart.title==='Volumes por status').rows=labels.map((label,index)=>({
      label,documents:docs[index],volumes:volumes[index],path:'/operacional/armazem?status='+encodeURIComponent(label),
    }));
    data.charts.find((chart:any)=>chart.title==='Mercadorias por filial atual').rows=[
      {label:'Salvador - SSA',value:700,path:'/operacional/armazem?branch=SSA'},
      {label:'São Paulo - SAO',value:150,path:'/operacional/armazem?branch=SAO'},
      {label:'Feira de Santana - FEC',value:70,path:'/operacional/armazem?branch=FEC'},
      {label:'Campinas - CPQ',value:20},{label:'Viana - VIX',value:10},
      {label:null,value:50},
    ];
    data.charts.find((chart:any)=>chart.title==='Documentos por prazo').rows=[{label:'Sem prazo',value:1000}];
    for(const metric of data.metrics){
      if(metric.key==='open'||metric.key==='noDeadline')metric.value=1000;
      if(metric.key==='volumes')metric.value=2600;
    }
    await route.fulfill({response,json:data});
  });
  await page.goto('/operacional/dashboard');
  const status=page.locator('.ops-status'),location=page.locator('.ops-location');
  const summary=page.getByRole('region',{name:'Documentos por localização Benner'});
  await expect(summary.locator('strong')).toHaveText(['700','250']);
  await expect(summary.locator('small')).toHaveText(['70%','25%']);
  await expect(page.getByRole('region',{name:'Planejamento de prazos'}).getByRole('link',{name:/Documentos em aberto.*1\.000/})).toBeVisible();
  await expect(status.locator('.benner-ring strong')).toHaveText('1.000');
  const distribution=status.getByRole('img',{name:/Distribuição dos .*documentos por status/});
  await expect(distribution).toHaveAttribute('aria-label',/Em conferência: 20 \(2%\)/);
  await expect(location.getByRole('img',{name:/Distribuição da localização/})).toHaveAttribute('aria-label',/Em SSA: 700 \(70%\).*São Paulo - SAO: 150 \(15%\).*Filial não informada: 50 \(5%\)/);
  const more=location.getByRole('button',{name:'Ver mais 1',exact:true});
  await more.click();
  await expect(location.getByRole('link',{name:/Filial não informada 50/})).toBeVisible();
  await location.getByRole('button',{name:'Mostrar menos'}).click();
  await expect(location.getByRole('link',{name:/Filial não informada 50/})).toHaveCount(0);
  await more.click();
  await expect(location.locator('.location-chart-number')).toHaveText('70%');
  await expect(location.getByRole('link',{name:/Filial não informada 50/})).toHaveAttribute('href',/currentBranches=/);
  await expect(status.locator('.ops-status-legend')).toHaveCount(0);
  await status.getByRole('button',{name:'Volumes',exact:true}).click();
  await expect(status.locator('.benner-ring strong')).toHaveText('2.600');
  await expect(status.getByRole('img',{name:/Distribuição dos .*volumes/})).toHaveAttribute('aria-label',/Em conferência: 50/);
  await status.getByRole('button',{name:'Documentos',exact:true}).click();
  fs.mkdirSync('.local/responsive',{recursive:true});
  for(const width of [1440,768,390,320]){
    await page.setViewportSize({width,height:1000});
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    const summary=(await page.getByRole('region',{name:'Planejamento de prazos'}).boundingBox())!;
    const charts=(await page.locator('.ops-analytics-grid').boundingBox())!;
    if (width > 720) {
      const left = (await status.boundingBox())!, right = (await location.boundingBox())!;
      expect(Math.abs(left.y - right.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(left.height - right.height)).toBeLessThanOrEqual(1);
      expect(Math.abs(left.width - right.width)).toBeLessThanOrEqual(1);
    }
    const trips=(await page.locator('.ops-main-grid').boundingBox())!;
    expect(charts.y).toBeGreaterThanOrEqual(summary.y+summary.height);
    expect(charts.y+charts.height).toBeLessThanOrEqual(trips.y);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    if(width===1440||width===390)await location.screenshot({path:'.local/responsive/localizacao-benner-'+width+'.png'});
    if(width===1440||width===390)await page.screenshot({path:'.local/responsive/dashboard-graficos-topo-'+width+'.png'});
  }
});

test('dashboard filtra viagens por placa e prioridade e alterna unidades com movimento reduzido', async ({page}) => {
  const stages=[{key:'waiting',label:'Aguardando descarregamento',color:'#CA8A04',count:1},{key:'transfer',label:'Em transferência',color:'#2563EB',count:1}];
  await page.route('**/api/ssa/dashboard',async route=>{
    const response=await route.fetch(),data=await response.json();
    data.charts.find((item:any)=>item.title==='Volumes por status').rows=[
      {label:'Em trânsito',documents:3,volumes:11,path:'/operacional/documentos'},
      {label:'Distribuído',documents:2,volumes:13,path:'/operacional/documentos'},
    ];
    await route.fulfill({response,json:data});
  });
  await page.route('**/api/ssa/dashboard/trips?**', async route=>{
    const rows=[
      {trip:'SSA-123',statusKey:'waiting',priority:'P1',line:'FEC → SSA',trailer1:'ABC1D23',trailer2:'DEF4G56',criticalDocs:14,occurrenceDocs:2,byDate:{[new Date().toISOString().slice(0,10)]:{docs:4}}},
      {trip:'SSA-456',statusKey:'transfer',priority:'P3',line:'SAO → SSA',trailer:'GHI7J89',byDate:{}},
    ];
    const board={statusOptions:stages,statusSummary:stages,counts:{all:2,critical:1,waiting:1,transfer:1},tableItems:rows,items:rows};
    await route.fulfill({json:board});
  });
  await page.goto('/operacional/dashboard');
  const status=page.locator('.ops-status');
  await expect(status.locator('.benner-ring strong')).toHaveText('5');
  await status.getByRole('button',{name:'Volumes',exact:true}).click();
  await expect(status.locator('.benner-ring strong')).toHaveText('24');
  await expect(status.locator('.benner-share').first()).toContainText('Distribuído');
  await expect(page.getByRole('img',{name:/Viagens por etapa/})).toBeVisible();
  const board=page.getByRole('region',{name:'Viagens da operação'});
  const situation=board.locator('.ops-trip-status-filter summary');
  fs.mkdirSync('.local/responsive',{recursive:true});
  for(const width of [1440,390,320]){
    await page.setViewportSize({width,height:900});
    await expect(board.getByText('ABC1D23',{exact:true})).toBeVisible();
    await expect(board.getByText('DEF4G56',{exact:true})).toBeVisible();
    const search=board.getByRole('searchbox',{name:'Buscar viagem'});
    await search.fill('def-4g56');
    await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toBeVisible();
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toHaveCount(0);
    await expect(board.getByRole('status')).toHaveText('1 de 2 viagens');
    if(width===1440){
      for(const label of ['Prioritários 14','Com ocorrência 2']){
        const signal=board.getByRole('button',{name:label,exact:true});
        const text=(await signal.locator('span').boundingBox())!;
        const count=(await signal.locator('b').boundingBox())!;
        expect(text.x+text.width).toBeLessThanOrEqual(count.x);
        expect(count.y).toBeLessThan(text.y+text.height);
      }
    }else{
      await expect(board.locator('.ops-trip-state')).toHaveText('Aguardando descarregamento');
      const searchArea=(await search.locator('..').boundingBox())!;
      const situationBox=(await situation.boundingBox())!;
      expect(situationBox.x+situationBox.width).toBeLessThanOrEqual(searchArea.x+searchArea.width+1);
      if(width===320){
        const columns=await board.locator('.ops-mobile-dates > div').evaluateAll(cells=>new Set(cells.map(cell=>cell.getBoundingClientRect().x)).size);
        expect(columns).toBe(2);
      }
    }
    await board.getByRole('button',{name:/Críticas/}).click();
    await board.getByRole('button',{name:'Limpar busca',exact:true}).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue('');
    await expect(board.getByRole('button',{name:/Críticas/})).toHaveAttribute('aria-pressed','true');
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toHaveCount(0);
    await board.getByRole('button',{name:/^Críticas/}).click();
    await situation.click();
    await board.getByRole('checkbox',{name:'Em transferência',exact:true}).check();
    await situation.click();
    await expect(board.getByRole('status')).toHaveText('1 de 2 viagens');
    await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toHaveCount(0);
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toBeVisible();
    await situation.click();
    await board.getByRole('button',{name:'Mostrar todas as situações',exact:true}).click();
    await situation.click();
    await expect(board.getByRole('status')).toHaveText('2 de 2 viagens');
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.screenshot({path:'.local/responsive/dashboard-redesign-validation-'+width+'.png',fullPage:true});
  }
  const priorities=(await page.getByRole('region',{name:'Prioridades de hoje'}).boundingBox())!;
  const trips=(await page.locator('.ops-trips').boundingBox())!;
  expect(priorities.y).toBeGreaterThanOrEqual(trips.y+trips.height);
  await situation.click();
  await board.getByRole('checkbox',{name:'Em transferência',exact:true}).check();
  await situation.click();
  await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toHaveCount(0);
  await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toBeVisible();
  const search=board.getByRole('searchbox',{name:'Buscar viagem'});
  await search.fill('ghi 7j89');
  await expect(board.getByRole('status')).toHaveText('1 de 2 viagens');
  await situation.click();
  await board.getByRole('button',{name:'Mostrar todas as situações',exact:true}).click();
  await situation.click();
  await expect(search).toHaveValue('ghi 7j89');
  await search.fill('INEXISTENTE');
  await expect(board.getByText('Nenhuma viagem corresponde à busca e aos filtros.')).toBeVisible();
  await board.getByRole('button',{name:'Limpar busca e filtros'}).click();
  await expect(search).toBeFocused();
  await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toBeVisible();
  await board.getByRole('button',{name:'Ver detalhes da viagem SSA-123'}).click();
  await expect(board.locator('.ops-trip-details')).toContainText('ABC1D23 / DEF4G56');
  await expect(page.locator('.ops-metric-copy strong').first()).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(page.locator('.ops-metric-copy strong').first()).toHaveCSS('animation-name','ops-number-in');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.ops-ranking .benner-ring').first()).toHaveCSS('animation-name','none');
});

test('dashboard mantém os filtros por etapa e as cores dos blocos sem os resumos',async({page})=>{
 const day='2026-12-08';
 const states=[
   {key:'transfer',label:'Em transferência',color:'#2563EB',count:1},
   {key:'unloading',label:'Em descarregamento',color:'#EA580C',count:1},
   {key:'distribution',label:'Distribuído',color:'#16A34A',count:1},
 ];
 const rows=states.map((stage,index)=>({trip:['EM-TRANSFERENCIA','EM-DESCARGA','DIST-FEC'][index],
   statusKey:stage.key,status:stage.label,line:'FEC -> SSA',priority:'P2',docs:25,volumes:1200,byDate:{[day]:{docs:25,volumes:950}}}));
 await page.route('**/api/ssa/dashboard',async route=>{
   const response=await route.fetch();
   await route.fulfill({response,json:{...await response.json(),day}});
 });
 await page.route('**/api/ssa/dashboard/trips?*',route=>route.fulfill({json:{items:rows,statusSummary:states,statusOptions:states,counts:{all:3},
   unloadingSources:{bennerTrips:['EM-DESCARGA'],portalTrips:[]}}}));
 await page.goto('/operacional/dashboard');
 const board=page.getByRole('region',{name:'Viagens da operação'});
 const towerLink=page.getByRole('link',{name:'Distribuído 1',exact:true});
 await expect(towerLink).toBeVisible();
 await expect(board.getByRole('region',{name:'Programação FEC para SSA'})).toHaveCount(0);
 await expect(page.getByLabel('Fontes do descarregamento')).toHaveCount(0);
 const towerQuery=new URL((await towerLink.getAttribute('href'))!,'http://localhost').searchParams;
 expect(Object.fromEntries(towerQuery)).toMatchObject({statuses:'distribution',includeDistributed:'true',distributedOrigin:'FEC',importScope:'latest'});
 await board.getByRole('button',{name:'Modo blocos',exact:true}).click();
 const list=board.getByRole('list',{name:'Blocos de viagens'});
 const headers=list.locator('.ops-block-header');
 await expect(headers).toHaveCount(3);
 for(const [index,background] of ['rgb(37, 99, 235)','rgb(0, 134, 75)','rgb(124, 58, 237)'].entries()){
   await expect(headers.nth(index)).toHaveCSS('background-color',background);
 }
 await page.setViewportSize({width:320,height:780});
 const situation=board.locator('.ops-trip-status-filter summary');
 await situation.click();
 await board.getByRole('checkbox',{name:'Distribuído',exact:true}).check();
 const unloading=board.getByRole('checkbox',{name:'Em descarregamento',exact:true});
 await unloading.check();
 await expect(situation).toHaveText('2 situações selecionadas');
 await expect(headers).toHaveCount(2);
 await expect(list.getByRole('link',{name:'EM-TRANSFERENCIA',exact:true})).toHaveCount(0);
 await unloading.uncheck();
 await page.keyboard.press('Escape');
 await expect(situation).toBeFocused();
 await expect(headers).toHaveCount(1);
 await expect(headers.first()).toContainText('Aguardando início da transferência');
 await expect(list.getByRole('button',{name:/Ver 25 documentos da viagem.*950 volumes/})).toBeVisible();
 await expect(page.getByLabel('Status do prazo original')).toHaveCount(0);
 await expect(page.getByText('Base Benner · Última importação',{exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 const [request]=await Promise.all([
   page.waitForRequest(req=>new URL(req.url()).searchParams.get('status')==='Distribuído'),
   list.getByRole('button',{name:/Ver 25 documentos da viagem/}).click(),
 ]);
 const params=new URL(request.url()).searchParams;
 expect(params.get('dueDate')).toBe(day);
 expect(Object.fromEntries(new URLSearchParams(params.get('tripQuery')!))).toMatchObject({
   trip:'DIST-FEC',statuses:'distribution',distributedOrigin:'FEC',includeDistributed:'true',importScope:'latest',
 });
 await page.getByRole('dialog',{name:'Documentos em aberto'}).getByRole('button',{name:'Fechar janela'}).click();
 await board.getByRole('button',{name:/^Todas/}).click();
 await expect(headers).toHaveCount(3);
});

test('Torre filtra distribuídos da FEC e exibe documentos e volumes por dia da consulta e da viagem',async({page})=>{
 await page.route('**/api/ssa/trips?*',async route=>{
   const query=new URL(route.request().url()).searchParams;
   if(query.get('distributedOrigin')!=='FEC'||query.get('statuses')!=='distribution')return route.continue();
   const response=await route.fetch(),data=await response.json(),[first,second]=data.window.dates.map((date:{key:string})=>date.key);
   const row={trip:'DIST-FEC-1',statusKey:'distribution',status:'Distribuído',line:'FEC → SSA',docs:2,volumes:30,
     byDate:{[first]:{docs:2,volumes:30}}};
   await route.fulfill({response,json:{...data,total:2,items:[row],totals:{...data.totals,docs:5,volumes:49,byDate:{
     [first]:{docs:4,volumes:41},[second]:{docs:1,volumes:8},
   }}}});
 });
 await page.goto('/operacional/torre?pageSize=1');
 const planning=page.getByRole('region',{name:'Programação FEC para SSA'});
 const filter=planning.getByRole('button',{name:'Somente distribuídos da FEC'});
 await expect(filter).toHaveAttribute('aria-pressed','false');
 const scoped=page.waitForRequest(request=>{
   const params=new URL(request.url()).searchParams;
   return request.url().includes('/api/ssa/trips?')&&params.get('distributedOrigin')==='FEC'&&params.get('statuses')==='distribution';
 });
 await filter.click();
 expect(new URL((await scoped).url()).searchParams.get('includeDistributed')).toBe('true');
 const totals=planning.getByRole('table',{name:'Distribuídos da FEC por vencimento'});
 await expect(totals.getByRole('row').nth(1).getByRole('cell')).toHaveText(['4','41']);
 await expect(totals.getByRole('row').nth(2).getByRole('cell')).toHaveText(['1','8']);
 const summary=planning.getByText('Documentos e volumes por vencimento',{exact:true});
 await summary.click();
 await expect(totals).toBeHidden();
 await summary.click();
 await page.setViewportSize({width:320,height:800});
 const trip=page.getByRole('article',{name:'Ficha da viagem DIST-FEC-1'});
 await trip.getByText('Vencimentos da viagem',{exact:true}).click();
 const tripTotals=trip.getByRole('table',{name:'Distribuídos por vencimento da viagem DIST-FEC-1'});
 await expect(tripTotals.getByRole('row').nth(1).getByRole('cell')).toHaveText(['2','30']);
 const documentRequest=page.waitForRequest(request=>request.url().includes('/api/ssa/documents?')&&new URL(request.url()).searchParams.has('sliceDates'));
 await tripTotals.getByRole('button',{name:/2 documentos com vencimento/}).click();
 const requestParams=new URL((await documentRequest).url()).searchParams;
 expect(requestParams.get('status')).toBe('Distribuído');
 expect(Object.fromEntries(new URLSearchParams(requestParams.get('tripQuery')!))).toMatchObject({trip:'DIST-FEC-1',distributedOrigin:'FEC',statuses:'distribution'});
 await page.getByRole('dialog').getByRole('button',{name:'Fechar janela'}).click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 await filter.click();
 await expect(filter).toHaveAttribute('aria-pressed','false');
 await expect(totals).toHaveCount(0);
});

test('Abrir rastreamento destaca o link e abre a tela da Apisul', async ({page}) => {
  await page.setViewportSize({width:1366,height:768});
  await page.goto('/operacional/dashboard');
  const link=page.getByRole('link',{name:'Abrir rastreamento',exact:true});
  const background=await link.evaluate(el=>getComputedStyle(el).backgroundColor);
  await link.hover();
  await expect(link).not.toHaveCSS('background-color',background);
  await link.click();
  await expect(page).toHaveURL(/\/operacional\/apisul$/);
  await expect(page.getByRole('heading',{name:'Rastreamento Apisul',exact:true})).toBeVisible();
  await expect(page.getByPlaceholder('Viagem, localização ou placa')).toBeVisible();
});

test('dashboard resume rastreamento e preserva detalhes, placas, mapa e paginação', async ({page}) => {
  const location='Rua Haeckel Ben-Hur Salvador, Contagem/MG/Brasil, via marginal sentido norte';
  const rows=Array.from({length:4},(_,index)=>({
    id:'gps-'+index,trip:'TRIP-'+index,tractor:'ABC1D2'+index,origin:'São Paulo - SAO',destination:'Salvador - SSA',
    location,driver:'Maria da Silva',trailer:'BRA9E99',trailer2:'SEG1A23',nextStop:'Feira de Santana',
    distanceKm:1375,distanceScope:'destination',eta:'2026-12-02T19:39:00Z',etaScope:'destination',
    observedAt:'2026-12-02T14:13:00Z',latitude:-19.93,longitude:-44.05,alerts:['Previsão alterada'],
  }));
  await page.route(/\/api\/ssa\/tracking(?:\?page=2)?$/,async route=>{
    const second=new URL(route.request().url()).searchParams.get('page')==='2';
    await route.fulfill({json:{rows:second?[{...rows[0],trip:'TRIP-OUTRA',tractor:'DEF4G56'}]:rows,hasMore:!second}});
  });
  await page.goto('/operacional/dashboard');
  const tracking=page.locator('.ops-tracking'),list=tracking.getByRole('list',{name:'Viagens rastreadas'});
  await expect(list.getByRole('listitem')).toHaveCount(4);
  const last=list.getByRole('listitem').last();
  await expect(last.getByText('BRA9E99',{exact:true})).toBeVisible();
  await expect(last.getByText('SEG1A23',{exact:true})).toBeVisible();
  await expect(last.getByText('Maria da Silva')).not.toBeVisible();
  await last.locator('summary').click();
  for(const text of [location,'TRIP-3','Maria da Silva','Salvador - SSA','1.375 km','16:39','11:13','Previsão alterada']){
    await expect(last.getByText(text,{exact:false}).first()).toBeVisible();
  }
  await tracking.getByRole('button',{name:'Ver mapa das posições'}).click();
  await expect(tracking.getByLabel('Veículo com GPS')).toBeVisible();
  await tracking.getByRole('button',{name:'Próximas viagens'}).click();
  await list.locator('summary').click();
  await expect(list.getByRole('link',{name:'Abrir detalhes de DEF4G56'})).toBeVisible();
  await tracking.getByRole('button',{name:'Viagens anteriores'}).click();
  await expect(list.getByRole('listitem')).toHaveCount(4);
  for(const width of [320,390,768,1280,1440,1920]){
    await page.setViewportSize({width,height:900});
    for(const entry of await list.locator('summary').all()){
      const [route,timing]=await Promise.all([
        entry.locator('.ops-tracked-route').boundingBox(),
        entry.locator('.ops-tracked-timing').boundingBox(),
      ]);
      expect(timing!.y).toBeGreaterThanOrEqual(route!.y+route!.height);
    }
    const tripsBox=(await page.locator('.ops-main-grid > .ops-trips').boundingBox())!;
    const trackingBox=(await tracking.boundingBox())!;
    if(width>=1440){
      expect(trackingBox.x).toBeGreaterThanOrEqual(tripsBox.x+tripsBox.width);
      expect(Math.abs(trackingBox.y-tripsBox.y)).toBeLessThanOrEqual(1);
    }else if(width<=390){
      expect(trackingBox.y).toBeGreaterThanOrEqual(tripsBox.y+tripsBox.height);
    }
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(page.getByRole('heading',{name:'Dashboard operacional',exact:true})).toBeVisible();
  }
  await page.setViewportSize({width:390,height:900});
  const shortcuts=page.getByRole('navigation',{name:'Seções do dashboard'});
  for(const [name,target] of [['Viagens','#dashboard-viagens'],['Rastreamento','#dashboard-rastreamento'],['Prioridades','#dashboard-prioridades']]){
    await shortcuts.getByRole('link',{name,exact:true}).click();
    await expect(page.locator(target)).toBeFocused();
    await expect(page.locator(target)).toBeInViewport();
  }
  await expect(page.getByRole('region',{name:'Documentos por localização Benner'}).getByRole('link')).toHaveCount(2);
});

test('login é responsivo e não existe cadastro público', async ({ page }) => {
  await page
    .getByRole('button', { name: 'Usuário', exact: false })
    .last()
    .click()
    .catch(() => {});
  await page.context().clearCookies();
  await page.goto('/');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole('button', { name: 'Entrar no portal' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Criar conta' })).toHaveCount(0);
  await page.screenshot({ path: '.local/login-mobile.png', fullPage: true });
});

test('torre SSA: importa, publica e consulta prazo real pela interface',async({page})=>{
 const identifier='DOC-'+stamp;
 const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const cells=Array(65).fill('');
 Object.assign(cells,{2:'Feira de Santana - FEC',4:identifier,5:'01',6:'RPS',20:'Salvador - SSA',23:day,29:'Em Transferência',30:'Feira de Santana - FEC',34:7,53:'E2E-'+stamp,57:'FEC - SSA'});
 const csv=[logisticsHeaders,cells].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 await page.goto('/operacional/importacoes');
 await page.getByLabel('Selecione a planilha').setInputFiles({name:identifier+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
 await expect(page.getByText(/Base atualizada:/)).toBeVisible({timeout:15000});
 await expect(page.getByRole('button',{name:'Recuperar versão anterior'})).toBeVisible();
 await page.goto('/operacional/documentos?q='+identifier+'&volumesMin=8');
 await expect(page.getByText('Nenhum registro encontrado.',{exact:true})).toBeVisible();
 await page.goto('/operacional/documentos?q='+identifier+'&volumesMin=7&volumesMax=7');
 await page.getByLabel('Ordenar documentos').selectOption('volumes');
 await page.getByRole('button',{name:'Ver todas as colunas'}).click();
 await expect(page.getByRole('columnheader',{name:'Base do veículo 2'})).toBeVisible();
 await page.getByRole('link',{name:identifier,exact:true}).click();
 await page.getByRole('navigation',{name:'Detalhes do documento'}).getByRole('button',{name:'Prazos',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Prazo calculado: Vence amanhã'})).toBeVisible();
 await expect(page.getByText('Origem: Atual', {exact:false})).toBeVisible();
 await page.getByRole('navigation',{name:'Detalhes do documento'}).getByRole('button',{name:'Histórico',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Eventos operacionais registrados'})).toBeVisible();
 await page.screenshot({path:'.local/ssa-document-history.png',fullPage:true});
 await page.goto('/operacional/torre?q=E2E-'+stamp);
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 const tripRow=page.getByRole('row').filter({hasText:'E2E-'+stamp});
 await expect(tripRow).toBeVisible();
 await tripRow.locator('td.deadline-tomorrow').getByRole('button').click();
 let drawer=page.getByRole('dialog',{name:new RegExp('^Viagem E2E-'+stamp+' · (Amanhã|Sábado|Domingo)')});
 await expect(drawer.getByRole('link',{name:identifier,exact:true})).toBeVisible();
 await inspectDialog(page,drawer,'documentos-da-viagem');
 await drawer.getByRole('checkbox',{name:'Selecionar esta página',exact:true}).check();
 await drawer.getByLabel('Justificativa').fill('Conferência coletiva dos documentos para homologação local');
 await drawer.getByRole('button',{name:'Registrar tratamento em meu nome'}).click();
 const card=drawer.getByRole('listitem').filter({has:page.getByRole('link',{name:identifier,exact:true})});
 await expect(card.getByText('Em análise',{exact:true})).toBeVisible();
 await drawer.getByRole('button',{name:'Ver em tabela',exact:true}).click();
 await expect(drawer.getByRole('row').filter({has:page.getByRole('link',{name:identifier,exact:true})})
   .getByRole('cell',{name:'Em análise',exact:true})).toBeVisible();
 await drawer.getByRole('button',{name:'Fechar janela',exact:true}).click();
 await page.getByRole('button',{name:'Mais ações',exact:true}).click();
 await page.getByRole('button',{name:'Personalizar visualiza\u00e7\u00e3o',exact:true}).click();
 const configDialog=page.getByRole('dialog',{name:'Personalizar visualiza\u00e7\u00e3o',exact:true});
 await configDialog.getByRole('button',{name:'Colunas',exact:true}).click();
 await configDialog.getByRole('checkbox',{name:'Motorista',exact:true}).uncheck();
 await configDialog.getByRole('button',{name:'Salvar visualização',exact:true}).click();
 await expect(configDialog).toBeHidden();
 const account=await (await page.request.get('/api/account')).json();
 expect(account.user.preferences.tower.views.some((view:any)=>view.settings.hidden.includes('driver'))).toBe(true);
 await page.keyboard.press('Control+k');
 const searchDialog=page.getByRole('dialog',{name:'Busca global'});
 await searchDialog.getByLabel('Pesquisar no portal').fill(identifier);
 await expect(searchDialog.getByRole('link').filter({hasText:identifier}).first()).toBeVisible();
 await searchDialog.getByRole('button',{name:'Fechar janela',exact:true}).click();
 await page.goto('/operacional/viagens/E2E-'+stamp);
 await expect(page.getByRole('heading',{name:'Viagem E2E-'+stamp,exact:true})).toBeVisible();
 await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name:'Documentos',exact:true}).click();
 await expect(page.getByRole('link',{name:identifier,exact:true})).toBeVisible();
 await page.getByLabel('Mais ferramentas do portal').click();
 await page.getByRole('button',{name:'Usar tema escuro',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.screenshot({path:'.local/control-tower-dark.png',fullPage:true});
 await page.getByRole('button',{name:'Usar tema claro',exact:true}).click();
 await page.goto('/operacional/relatorios');
 await page.getByRole('combobox',{name:'Relatório',exact:true}).selectOption('completed');
 const exportLink=page.getByRole('link',{name:'Baixar XLSX',exact:true});
 await expect(exportLink).toHaveAttribute('href',/\/api\/ssa\/reports\/completed\?/);
 const exported=await page.request.get((await exportLink.getAttribute('href'))!);
 expect(exported.ok()).toBeTruthy();
 expect(exported.headers()['content-type']).toContain('spreadsheetml');
});

test('torre SSA: responsável, evidência privada, pesquisa do documento na central e retrato preservado',async({page})=>{
 const account=await (await page.request.get('/api/account')).json(),headers={'x-csrf-token':account.csrf};
 const identifier='COMPLETION-'+randomUUID().slice(0,8),invoice='9'+Date.now(),cells=Array(65).fill('');
 Object.assign(cells,{2:'Salvador - SSA',4:identifier,5:'01',6:'RPS',20:'Salvador - SSA',29:'Em Transferência',30:'Feira de Santana - FEC',34:10,35:invoice,37:'Entrega Programada',60:'Agendar 26/11/2026 09:30'});
 const csv=[logisticsHeaders,cells].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const post=async(path:string,data:any)=>{const r=await page.request.post('/api'+path,{data,headers:{...headers,'Idempotency-Key':randomUUID()}});expect(r.ok(),await r.text()).toBeTruthy();return r.json();};
 const upload=await page.request.post('/api/ssa/imports/preview',{headers,multipart:{mode:'incremental',referenceAt:new Date().toISOString(),file:{name:identifier+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});
 expect(upload.ok(),await upload.text()).toBeTruthy();const batch=await upload.json();
 await expect.poll(async()=>{const b=await (await page.request.get('/api/ssa/imports/'+batch.id)).json();return b.status;},{timeout:15000}).toBe('PREVIEW');
 await post('/ssa/imports/'+batch.id+'/publish',{});
 const {items}=await (await page.request.get('/api/ssa/documents?q='+identifier)).json(),id=items[0].id;
 await page.goto('/operacional/documentos/'+id);
 const tabs=page.getByRole('navigation',{name:'Detalhes do documento'});
 await tabs.getByRole('button',{name:'Tratamentos',exact:true}).click();
 await page.getByLabel('Providência',{exact:true}).fill('Providência real registrada no ensaio');
 await page.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect(page.getByRole('cell',{name:'Providência real registrada no ensaio',exact:true})).toBeVisible();
 await tabs.getByRole('button',{name:'Anexos',exact:true}).click();
 await page.getByLabel('Anexar PDF, PNG ou JPEG').setInputFiles({name:'evidencia.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7\nEvidência exclusiva de teste')});
 await page.getByRole('button',{name:'Salvar evidência'}).click();
 const evidence=page.getByRole('link',{name:'evidencia.pdf',exact:true});await expect(evidence).toBeVisible();
 const download=await page.request.get((await evidence.getAttribute('href'))!);expect(download.ok()).toBeTruthy();expect((await download.body()).subarray(0,5).toString()).toBe('%PDF-');
 await page.goto('/operacional/agendamento');
 await expect(page).toHaveURL(/\/documentos\?preset=dinamica$/);
 const search=page.getByLabel('Buscar documento, NF, CNPJ, cliente, usuário, viagem ou local');
 const submit=page.getByRole('button',{name:'Buscar',exact:true});
 await search.fill(invoice);
 const restricted=page.waitForResponse(r=>{
   const url=new URL(r.url());
   return url.pathname==='/api/ssa/scheduling-queue' && url.searchParams.get('q')===invoice && url.searchParams.get('preset')==='dinamica';
 });
 await submit.click();
 const restrictedResult=await restricted;
 expect(restrictedResult.ok()).toBe(true);
 expect((await restrictedResult.json()).total).toBe(0);
 await expect(page.getByText('Nenhum registro encontrado.',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Base completa',exact:true}).click();
 await expect(page.getByRole('combobox',{name:'Controle de agendamento',exact:true})).toHaveValue('');
 await expect(page.getByLabel('Entrega programada')).toHaveValue('all');
 await search.fill(invoice);
 const response=page.waitForResponse(r=>{
   const url=new URL(r.url());
   return url.pathname==='/api/ssa/scheduling-queue' && url.searchParams.get('q')===invoice && !url.searchParams.has('control') && !url.searchParams.has('preset');
 });
 await submit.click();
 const result=await response;
 expect(result.ok()).toBe(true);
 expect((await result.json()).items.map((doc:{id:string})=>doc.id)).toEqual([id]);
 await page.getByRole('button',{name:'RPS '+identifier,exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'RPS '+identifier});
 await expect(dialog.getByRole('link',{name:'Ficha do documento'})).toHaveAttribute('href','/operacional/documentos/'+id);
 await dialog.getByRole('link',{name:'Ficha do documento'}).click();
 await expect(page.getByRole('heading',{name:'Documento '+identifier,exact:true})).toBeVisible();
 await page.goto('/operacional/historico');await page.getByRole('button',{name:'Preservar retrato de agora'}).click();
 await expect(page.getByRole('cell',{name:identifier,exact:true})).toBeVisible();
 await page.goto('/operacional/configuracoes');
 await page.getByLabel('Escalonar pendência após (min)').fill('15');
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Política de notificações operacionais',exact:true})});
 await panel.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect.poll(async()=>(await (await page.request.get('/api/ssa/settings/alerts')).json()).escalationMinutes).toBe(15);
});


test('quadro auditado e TV: trata documento, aplica duração e alterna sete painéis',async({page})=>{
 const identifier='BOARD-'+stamp;
 const account=await (await page.request.get('/api/account')).json(),headers={'x-csrf-token':account.csrf};
 const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const cells=Array(65).fill('');Object.assign(cells,{2:'SSA',4:identifier,5:'1',6:'RPS',20:'SSA',23:tomorrow,29:'Aguardando Descarregamento',30:'SSA',34:9,53:identifier});
 const csv=[logisticsHeaders,cells].map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const upload=await page.request.post('/api/ssa/imports/preview',{headers,multipart:{mode:'incremental',referenceAt:new Date().toISOString(),file:{name:identifier+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});
 expect(upload.ok(),await upload.text()).toBeTruthy();const batch=await upload.json();
 await expect.poll(async()=>((await(await page.request.get('/api/ssa/imports/'+batch.id)).json()).status),{timeout:15000}).toBe('PREVIEW');
 expect((await page.request.post('/api/ssa/imports/'+batch.id+'/publish',{headers,data:{}})).ok()).toBeTruthy();
 await page.goto('/operacional/tratamentos?q='+identifier);
 const untreated=page.getByRole('region',{name:'Não tratado',exact:true});
 await expect(untreated.getByRole('link',{name:'RPS '+identifier,exact:true})).toBeVisible();
 await untreated.getByRole('button',{name:'Registrar tratamento',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Tratar documento '+identifier,exact:true});
 await dialog.getByLabel('Etapa do tratamento').selectOption('analysis');
 await dialog.getByLabel('Providência e justificativa').fill('Conferir documento prioritário com a equipe do turno');
 await inspectDialog(page,dialog,'tratamento-prioridade');
 await dialog.getByLabel('Próxima ação').fill('Validar descarga e encaminhar para conferência');
 await dialog.getByRole('button',{name:'Confirmar tratamento',exact:true}).click();
 await expect(dialog).not.toBeVisible();
 await expect(page.getByRole('region',{name:'Em análise',exact:true}).getByRole('link',{name:'RPS '+identifier,exact:true})).toBeVisible();
 await expect(untreated.getByRole('link',{name:'RPS '+identifier,exact:true})).toHaveCount(0);
 await page.screenshot({path:'.local/quadro-tratamentos.png',fullPage:true});
 await page.goto('/operacional/configuracoes');
 const duration=page.getByLabel('Duração de cada tela da TV (s)',{exact:true});
 await duration.fill('20');
 await page.locator('form').filter({has:duration}).getByRole('button',{name:'Salvar',exact:true}).click();
 await expect.poll(async()=>(await(await page.request.get('/api/ssa/tv')).json()).seconds).toBe(20);
 await page.goto('/operacional/tv');
 const nav=page.getByRole('navigation',{name:'Painéis de TV'});
 await expect(nav.getByRole('button')).toHaveCount(7);
 await expect(page.getByText('20 segundos por tela',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();
 await expect(page.getByText('Rotação pausada',{exact:true})).toBeVisible();
 await nav.getByRole('button',{name:'Produtividade de hoje',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Produtividade de hoje',exact:true})).toBeVisible();
 await page.screenshot({path:'.local/painel-tv.png',fullPage:true});
});

test('armazém regional cruza filiais e abre os documentos da célula no celular',async({page})=>{
  const identifier='ARM-'+stamp;
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const rows=['Unidade Norte','Unidade Sul','Unidade Oeste'].map((branch,i)=>{
    const cells=Array(65).fill('');
    Object.assign(cells,{2:'Feira de Santana - FEC',4:identifier+i,5:'01',6:'RPS',18:i===2?'Camaçari':'Salvador',20:'Salvador - SSA',23:day,29:'Pendente',30:branch,34:1,52:'Recorte regional E2E'});
    return cells;
  });
  const csv=[logisticsHeaders,...rows].map(row=>row.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
  await page.goto('/operacional/importacoes');
  await page.getByLabel('Selecione a planilha').setInputFiles({name:identifier+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
  await expect(page.getByText(/Base atualizada:/)).toBeVisible({timeout:20000});
  await page.setViewportSize({width:390,height:844});
  await page.goto('/operacional/armazem');
  await page.getByRole('combobox',{name:'Região de atendimento',exact:true}).selectOption('Recorte regional E2E');
  await page.getByLabel('Cidade de destino',{exact:true}).fill('Salvador');
  await page.getByRole('button',{name:'Aplicar cidade de destino'}).click();
  await expect(page.getByText(/^2 documentos no recorte ·/)).toBeVisible();
  await page.getByText('Período de vencimento',{exact:true}).click();
  await page.getByLabel('Vencimento de',{exact:true}).fill(day);
  await page.getByLabel('Vencimento até',{exact:true}).fill(day);
  await page.getByRole('button',{name:'Selecionar filiais'}).click();
  await page.getByLabel('Pesquisar filial').fill('unidade');
  await page.getByRole('checkbox',{name:'Unidade Norte'}).check();
  await page.getByRole('checkbox',{name:'Unidade Sul'}).check();
  const matrix=page.getByRole('region',{name:'Matriz de vencimentos por filial'});
  await expect(matrix.locator('tbody tr')).toHaveCount(2);
  const north=matrix.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Unidade Norte',exact:true})});
  await north.locator('a[href*="warehouseDeadline=d0"]').click();
  await expect(page.getByRole('link',{name:identifier+'0',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:identifier+'1',exact:true})).toHaveCount(0);
  const exportUrl=await page.getByRole('link',{name:'Excel filtrado'}).getAttribute('href');
  expect(exportUrl).toContain('warehouseDeadline=d0');
  expect(exportUrl).toContain('city=Salvador');
  expect(exportUrl).toContain('dueFrom='+day);
  const report=await page.request.get(exportUrl!);
  expect(report.ok()).toBe(true);
  const XLS=await import('@e965/xlsx');
  const book=XLS.read(await report.body(),{type:'buffer'});
  const csvExport=book.SheetNames.map(name=>XLS.utils.sheet_to_csv(book.Sheets[name])).join('\n');
  expect(csvExport).toContain(identifier+'0');
  expect(csvExport).not.toContain(identifier+'1');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test('dashboard compacto exibe todas as posições e mantém acesso a cada viagem',async({page},info)=>{
 const day='2026-11-28';
 await page.route('**/api/ssa/dashboard',async route=>{
   const response=await route.fetch(),data=await response.json();
   data.day=day;
   data.charts.find((chart:any)=>chart.title==='Volumes por status').rows=Array.from({length:5},(_,i)=>({
     label:'Status '+i, documents:10-i, volumes:5+i, path:'/operacional/documentos?status='+i,
   }));
   data.charts.find((chart:any)=>chart.title==='Mercadorias por filial atual').rows=
     ['Salvador - SSA','São Paulo - SPO','Unidade Sul','Unidade Norte','Vitória - VIX',null].map((label,i)=>({
       label,value:10-i,path:'/operacional/armazem?filter=open&branch='+encodeURIComponent(label||''),
     }));
   await route.fulfill({response,json:data});
 });
 await page.route("**/api/ssa/dashboard/trips?**",async route=>{
   const tableItems=Array.from({length:19},(_,i)=>({
     trip:'2026/4794'+String(i).padStart(2,'0')+'-11',priority:i===0?'P1':'P2',line:i===1?'CPQ → SSA':'FEC → SSA',status:'Em transferência',statusKey:'transfer',volumes:i===0?1219:9,docs:3,byDate:{[day]:{docs:3}},
     ...(i<2?{trailer1:'TST1A23',distanceScope:'destination',distanceKm:120+i*200}:{}),
     ...(i===0?{criticalDocs:1,trailer2:'TST2B34'}:i===1?{occurrenceDocs:2,byDate:{[day]:{docs:1},'2026-11-29':{docs:2}}}:{}),
   }));
   const transfer={key:'transfer',label:'Em transferência',color:'#2563EB',count:19};
   await route.fulfill({json:{tableItems,statusOptions:[transfer],statusSummary:[transfer],counts:{all:19,transfer:19}}});
 });
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/operacional/dashboard');
 const board=page.getByRole('region',{name:'Viagens da operação'}),panel=page.locator('.ops-trips');
 const table=board.getByRole('table');
 await expect(table.locator('tbody tr')).toHaveCount(19);
 const charts=page.locator('.ops-analytics-grid');
 const locations=charts.locator('.ops-location');
 await expect(locations.locator('.branch-directory')).toHaveCount(0);
 const ranking=charts.locator('.benner-share').first();
 await expect(ranking).toContainText('Status 0');
 await charts.getByRole('button',{name:'Volumes',exact:true}).click();
 await expect(ranking).toContainText('Status 4');
 await expect(page.locator('.portal-brand-wordmark:visible').first()).toBeVisible();
 await page.screenshot({path:info.outputPath('dashboard-desktop.png')});
 await panel.screenshot({path:info.outputPath('viagens-desktop.png')});
 await expect(board.getByRole('status')).toHaveText('19 de 19 viagens');
 await expect(table.locator('tbody .ops-row-sum').first()).toHaveText('3');
 await expect(table.locator('tfoot .ops-row-sum')).toHaveText(['57','57']);
 await expect(table.locator('tfoot .ops-date-column')).toHaveText(['55','2','0']);
 await board.getByRole('button',{name:'Modo blocos'}).click();
 await expect(board.locator('.ops-mobile-sum')).toContainText('57 documentos');
 const blocks=board.getByRole('list',{name:'Blocos de viagens'});
 await expect(blocks.getByRole('listitem')).toHaveCount(19);
 const firstBlock=blocks.getByRole('listitem').first();
 await expect(firstBlock).toHaveCSS('animation-name','none');
 await expect(firstBlock.getByRole('link',{name:'2026/479400-11',exact:true})).toHaveAttribute('href',/viagens\/2026%2F479400-11$/);
 await expect(firstBlock.getByText('120 km',{exact:true})).toBeVisible();
 const priority=firstBlock.getByRole('button',{name:'Prioritários 1',exact:true});
 await expect(priority).toHaveCount(1);
 const [priorityRequest]=await Promise.all([
   page.waitForRequest(request=>new URL(request.url()).searchParams.get('measureFilter')==='critical'),
   priority.click(),
 ]);
 const priorityScope=new URLSearchParams(new URL(priorityRequest.url()).searchParams.get('tripQuery')!);
 expect(priorityScope.get('trip')).toBe('2026/479400-11');
 expect(priorityScope.get('importScope')).toBe('latest');
 const prioritiesDialog=page.getByRole('dialog',{name:/Documentos prioritários/});
 await prioritiesDialog.getByRole('button',{name:'Fechar janela'}).click();
 await expect(priority).toBeFocused();
 await expect(firstBlock.getByRole('button',{name:/Ver \d+ documentos da viagem/})).toHaveCount(1);
 await firstBlock.getByRole('button',{name:/Ver detalhes/}).click();
 await expect(firstBlock.getByRole('button',{name:/Recolher detalhes/})).toHaveAttribute('aria-expanded','true');
 await expect(firstBlock.getByText('TST1A23 / TST2B34',{exact:true})).toBeVisible();
 await firstBlock.getByRole('button',{name:/Recolher detalhes/}).click();
 await expect(firstBlock.getByText('TST1A23 / TST2B34',{exact:true})).toHaveCount(0);
 const documentsRequest=page.waitForRequest(request=>request.url().includes('/api/ssa/documents?')&&request.url().includes('dueDate='+day));
 await firstBlock.getByRole('button',{name:/Ver 3 documentos da viagem/}).click();
 expect(new URL((await documentsRequest).url()).searchParams.get('trip')).toBe('2026/479400-11');
 await expect(page.getByRole('dialog',{name:'Documentos em aberto'})).toBeVisible();
 await page.getByRole('button',{name:'Fechar janela'}).click();
 const tripSearch=board.getByRole('searchbox',{name:'Buscar viagem'});
 await tripSearch.fill('TST1A23');
 await expect(blocks.getByRole('listitem')).toHaveCount(2);
 const secondBlock=blocks.getByRole('listitem').nth(1);
 const desktopFirst=(await firstBlock.boundingBox())!;
 const desktopSecond=(await secondBlock.boundingBox())!;
 expect(desktopSecond.x).toBeGreaterThanOrEqual(desktopFirst.x+desktopFirst.width);
 expect(desktopSecond.y).toBeCloseTo(desktopFirst.y,0);
 await tripSearch.blur();
 await panel.screenshot({path:info.outputPath('blocos-desktop.png')});
 await page.emulateMedia({reducedMotion:'no-preference'});
 await expect(firstBlock).toHaveCSS('animation-name','ops-block-arrive');
 await firstBlock.hover();
 await expect(firstBlock).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, -2)');
 await page.emulateMedia({reducedMotion:'reduce'});
 await page.setViewportSize({width:390,height:844});
 await expect(blocks.getByRole('listitem')).toHaveCount(2);
 await expect(firstBlock.getByText('Segunda-feira',{exact:true})).toBeVisible();
 const mobileFirst=(await firstBlock.boundingBox())!;
 const mobileSecond=(await secondBlock.boundingBox())!;
 expect(mobileSecond.x).toBeCloseTo(mobileFirst.x,0);
 expect(mobileSecond.y).toBeGreaterThanOrEqual(mobileFirst.y+mobileFirst.height);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 await blocks.screenshot({path:info.outputPath('blocos-mobile.png'),style:'.shell-header, .skip-link { visibility: hidden !important; }'});
 await secondBlock.getByRole('button',{name:/Ver detalhes/}).click();
 await expect(secondBlock.getByRole('link',{name:'Abrir viagem completa'})).toBeVisible();
 await secondBlock.getByRole('button',{name:/Recolher detalhes/}).click();
 await secondBlock.getByRole('button',{name:/Ver 2 documentos da viagem/}).click();
 await expect(page.getByRole('dialog',{name:'Documentos em aberto'})).toContainText('29/11/2026');
 await page.getByRole('button',{name:'Fechar janela'}).click();
 await page.setViewportSize({width:320,height:760});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 const volumes=firstBlock.getByText('1.219',{exact:true});
 expect(await volumes.evaluate(value=>{const text=document.createRange();text.selectNodeContents(value);return new Set(Array.from(text.getClientRects()).map(rect=>rect.y)).size;})).toBe(1);
 const lastDate=firstBlock.locator('.ops-block-date').last();
 const firstDate=firstBlock.locator('.ops-block-date').first();
 expect((await lastDate.boundingBox())!.width).toBeGreaterThan((await firstDate.boundingBox())!.width);
 await board.getByRole('button',{name:'Modo cartões',exact:true}).click();
 await expect(board.getByRole('list',{name:'Cartões de viagens'}).getByRole('listitem')).toHaveCount(2);
 await board.getByRole('button',{name:'Modo blocos',exact:true}).click();
 await expect(blocks.getByRole('listitem')).toHaveCount(2);
 await page.setViewportSize({width:1440,height:900});
 await tripSearch.fill('');
 await board.getByRole('button',{name:'Modo tabela'}).click();
 await board.getByRole('searchbox').fill('479418');
 await expect(table.locator('tfoot .ops-row-sum')).toHaveText(['3','3']);
 await expect(table.locator('tbody tr')).toHaveCount(1);
 await board.getByRole('button',{name:/Ver detalhes/}).click();
 await expect(board.getByText('Carretas',{exact:true})).toBeVisible();
 await board.getByRole('button',{name:/Recolher detalhes/}).click();
 await board.getByRole('searchbox').fill('');
 await page.setViewportSize({width:390,height:844});
 await expect(board.locator('.ops-mobile-trip')).toHaveCount(19);
 await expect(board.locator('.ops-mobile-sum')).toContainText('57 documentos');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 const position=()=>tripSearch.evaluate(el=>{const r=el.getBoundingClientRect();return [r.left+scrollX,r.top+scrollY,r.width];});
 for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   await tripSearch.scrollIntoViewIfNeeded();
   const initial=await position();
   for(const [name,total] of [[/^Críticas \d/,1],[/^Todas \d/,19]] as const){
     await board.getByRole('button',{name}).click();
     await expect(board.getByRole('status')).toHaveText(total+' de 19 viagens');
     expect(await position()).toEqual(initial);
   }
 }
 await page.setViewportSize({width:390,height:844});
 await panel.screenshot({path:info.outputPath('viagens-celular.png')});
});

test('importação do Resumo de Entregas confirma a publicação da planilha',async({page})=>{
 const identifier='AVISO-'+stamp;
 const cells=Array(65).fill('');
 Object.assign(cells,{2:'Feira de Santana - FEC',4:identifier,5:'01',6:'RPS',20:'Salvador - SSA',
   29:'Em Transferência',30:'Feira de Santana - FEC',34:7,53:'VIAGEM-'+identifier,57:'FEC - SSA'});
 const csv=[logisticsHeaders,cells].map(row=>row.map(value=>'"'+String(value).replaceAll('"','""')+'"').join(';')).join('\r\n');
 await page.goto('/operacional/importacoes');
 await page.getByLabel('Selecione a planilha').setInputFiles({
   name:identifier+'.csv',mimeType:'text/csv',buffer:Buffer.from(csv),
 });
 const notice=page.getByRole('status').filter({hasText:'Banco de dados atualizado.'});
 await expect(notice).toBeVisible({timeout:15000});
 await expect(page.getByText(/Base atualizada:/)).toBeVisible();
 await page.goto('/operacional/documentos?q='+identifier);
 await expect(page.getByRole('link',{name:identifier,exact:true})).toBeVisible();
});

test('importação do dashboard continua com indicador ao fechar o diálogo',async({page})=>{
 await page.goto('/operacional/dashboard');
 await page.getByRole('button',{name:'Importar planilha',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Importar planilha'});
 await page.route('**/api/ssa/imports/upload',route=>route.fulfill({json:{id:'teste-modal'}}));
 let batchStatus='PROCESSING';
 await page.route('**/api/ssa/imports/teste-modal',route=>route.fulfill({json:{id:'teste-modal',filename:'consulta.csv',status:batchStatus,stats:{}}}));
 await dialog.getByLabel('Selecione a planilha').setInputFiles({name:'consulta.csv',mimeType:'text/csv',buffer:Buffer.from('Documento,Volumes\n123,4')});
 await expect(dialog).toHaveCount(0);
 const indicator=page.getByRole('button',{name:/Ver detalhes da importação/});
 await expect(indicator).toContainText('Validando arquivo');
 const notice=page.getByRole('status').filter({hasText:'Banco de dados atualizado.'});
 await expect(notice).toHaveCount(0);
 await indicator.click();
 await expect(dialog.getByRole('heading',{name:'consulta.csv'})).toBeVisible();
 await expect(dialog.getByLabel('Processamento em andamento')).toBeVisible();
 await expect(page).toHaveURL(/operacional\/dashboard$/);
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 batchStatus='PUBLISHED';
 await expect(indicator).toContainText('Base atualizada');
 await expect(notice).toHaveCount(1);
});

test('importação avisa após publicar e recarregar os dados em outra tela',async({page})=>{
 await page.goto('/operacional/dashboard');
 await page.getByRole('button',{name:'Importar planilha',exact:true}).click();
 await page.route('**/api/ssa/imports/upload',route=>route.fulfill({json:{id:'teste-apos-navegar'}}));
 let batchStatus='PROCESSING';
 await page.route('**/api/ssa/imports/teste-apos-navegar',route=>route.fulfill({
   json:{id:'teste-apos-navegar',filename:'consulta.csv',status:batchStatus,stats:{}},
 }));
 await page.getByRole('dialog',{name:'Importar planilha'}).getByLabel('Selecione a planilha').setInputFiles({
   name:'consulta.csv',mimeType:'text/csv',buffer:Buffer.from('Documento,Volumes\n123,4'),
 });
 await expect(page.getByRole('button',{name:/Ver detalhes da importação/})).toContainText('Validando arquivo');
 await Promise.all([
   page.waitForResponse(response=>new URL(response.url()).pathname==='/api/ssa/trips'&&response.ok()),
   page.locator('.ops-heading').getByRole('link',{name:'Abrir torre'}).click(),
 ]);
 await expect(page).toHaveURL(/\/operacional\/torre/);
 let releaseRefresh!: () => void;
 let refreshRequested = false;
 const waitForRefresh = new Promise<void>(resolve=>{releaseRefresh=resolve;});
 await page.route(/\/api\/ssa\/trips\?/,async route=>{
   refreshRequested = true;
   await waitForRefresh;
   await route.continue();
 });
 const notice=page.getByRole('status').filter({hasText:'Banco de dados atualizado.'});
 try {
   batchStatus='PUBLISHED';
   await expect.poll(()=>refreshRequested).toBe(true);
   await expect(notice).toHaveCount(0);
 } finally {
   releaseRefresh();
 }
 await expect(notice).toHaveCount(1);
});

test('importações de Não Embarcados e lojas avisam somente após confirmação',async({page})=>{
 const upload = (sheet:string, cells:unknown[][]) => {
   const book=XLS.utils.book_new();
   XLS.utils.book_append_sheet(book,XLS.utils.aoa_to_sheet(cells),sheet);
   return {name:'aviso.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
     buffer:XLS.write(book,{type:'buffer',bookType:'xlsx'})};
 };
 const notice=page.getByRole('status').filter({hasText:'Banco de dados atualizado.'});
 await page.goto('/operacional/nao-embarcados');
 await page.getByRole('button',{name:'Importar planilha',exact:true}).click();
 await page.getByText('Importar Não Embarcados',{exact:true}).click();
 const headers='Filial Origem|Filial Atual|Status Documento|Número|Serie|Tipo Documento|Data Emissão|Volumes|Peso|Valor Frete|Valor Total|Filial Destino|Municipio Destino|UF Destino|Remetente|Destinatário|Previsão Entrega|Dias Atraso|TPD|Última Ocorrência|Data Baixa Ocorrência|Ultima Transferencia|Rota|Rota Etiqueta|Notas Fiscais|Data de Movimentação|Tomador Serviço'.split('|');
 const document=['ORIG','SSA','Aguardando Transferência','00001','01','RPS',45001,2,0.25,1,10,'DEST',null,null,
   'Remetente de teste','Destinatário de teste',null,0,1,'Mercadoria Embarcada',null,null,null,null,null,45003,'Cliente de teste'];
 const footer:unknown[]=[];
 footer[2]='1';footer[7]=2;footer[8]=0.25;footer[9]=1;footer[10]=10;footer[17]=0;
 await page.getByLabel('Arquivo Benner de Não Embarcados').setInputFiles(upload('Consulta',[headers,document,footer]));
 const publish=page.getByRole('button',{name:'Publicar e substituir'});
 await expect(publish).toBeEnabled();
 await expect(notice).toHaveCount(0);
 await publish.click();
 await expect(notice).toBeVisible();

 await page.goto('/operacional/calamo');
 await page.getByLabel('Cadastro de lojas (XLSX) ou Cli Agendados (XLSM)').setInputFiles(upload('CNPJ BOTICA',[
   ['CNPJ','OCC','Código SAP','Código da loja','Nome da loja'],
   ['12345678000195','Agendado','123','1','Loja Teste do Aviso'],
 ]));
 await page.getByRole('button',{name:'Conferir arquivo'}).click();
 const confirm=page.getByRole('button',{name:'Confirmar importação'});
 await expect(confirm).toBeEnabled();
 await expect(notice).toHaveCount(0);
 await confirm.click();
 await expect(notice).toBeVisible();
 await expect(page.getByRole('row').filter({hasText:'Loja Teste do Aviso'})).toBeVisible();
});

test('consultas operacionais filtram por vencimento e o quadro permite focar uma etapa',async({page})=>{
 for(const route of ['ocorrencias','prioridades','documentos']){
  await page.goto('/operacional/'+route);
  await page.getByLabel('Vencimento em',{exact:true}).fill('2026-11-30');
  await expect(page).toHaveURL(/dueDate=2026-11-30/);
  await expect(page.getByText(/Vencimento em 30\/11\/2026/)).toBeVisible();
  await page.getByRole('link',{name:'Limpar seleção'}).click();
  await expect(page.getByLabel('Vencimento em',{exact:true})).toHaveValue('');
 }
 await page.goto('/operacional/tratamentos');
 await page.getByLabel('Etapa exibida').selectOption('analysis');
 await expect(page.locator('.priority-board-column')).toHaveCount(1);
 await expect(page.locator('.priority-board-column h2')).toHaveText('Em análise');
 await page.getByLabel('Etapa exibida').selectOption('');
 await expect(page.locator('.priority-board-column')).toHaveCount(6);
});

test('sair do portal encerra a sessao e retorna ao login', async ({ page }) => {
  await page.goto('/operacional/dashboard');
  await page.locator('.profile-button').click();
  await page.getByRole('button', { name: 'Sair do portal' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
  expect((await page.request.get('/api/account')).status()).toBe(401);
  await page.goto('/operacional/dashboard');
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
});

test('permite repetir a saida depois de uma falha no servidor', async ({ page }) => {
  await page.route('**/api/auth/logout', route => route.fulfill({
    status: 503, json: { message: 'Servidor indisponivel' },
  }), { times: 1 });
  await page.locator('.profile-button').click();
  const sair = page.getByRole('button', { name: 'Sair do portal' });
  await sair.click();
  await expect(page.getByText('Servidor indisponivel')).toBeVisible();
  await sair.click();
  await expect(page.getByRole('heading', { name: 'Acesse sua conta' })).toBeVisible();
});
test('painel sinaliza carregamento e atualização manual e concentra ações no celular', async ({page}) => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let fail = false;
  await page.route('**/api/ssa/dashboard/trips?**', async route => {
    await gate;
    if (fail) await route.fulfill({status:503,json:{message:'Consulta indisponível'}});
    else await route.continue();
  });
  await page.goto('/operacional/dashboard');
  const loading = page.locator('.ops-trips .skeleton-group[data-variant=table]');
  try { await expect(loading).toBeVisible(); } finally { release(); }
  await expect(loading).toHaveCount(0);
  const refresh = page.locator('.ops-heading-actions').getByRole('button',{name:'Atualizar'});
  await expect(page.locator('.toast-stack .toast')).toHaveCount(0);
  await refresh.click();
  await expect(page.locator('.toast-stack')).toContainText('Painel atualizado.');
  fail = true;
  await refresh.click();
  await expect(page.locator('.toast-stack').getByRole('alert')).toContainText('Falha ao atualizar');
  await page.setViewportSize({width:390,height:844});
  const more = page.getByLabel('Mais ações do dashboard');
  await more.click();
  await expect(page.locator('.ops-more').getByRole('link',{name:'Relatórios operacionais'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.locator('.ops-more')).not.toHaveAttribute('open','');
});

test('dashboard revela as seções na rolagem e destaca os atalhos com o mouse', async ({page}) => {
  await page.setViewportSize({width:1280,height:600});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/operacional/dashboard');
  const deadlines=page.locator('.ops-deadlines');
  await expect(deadlines).toBeAttached();
  await expect(deadlines).not.toHaveClass(/ops-revealed/);
  await deadlines.scrollIntoViewIfNeeded();
  await expect(deadlines).toHaveClass(/ops-revealed/);
  await expect(deadlines).toHaveCSS('animation-name','ops-section-entry');
  const shortcut=page.locator('.benner-summary a').first();
  await shortcut.hover();
  await expect(shortcut).not.toHaveCSS('box-shadow','none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(deadlines).toHaveCSS('animation-name','none');
});
test('detalhes de viagem com rota codificada se adaptam ao computador e ao celular', async ({page})=>{
 const trip='2026/479545-11';
 await page.route(/\/api\/ssa\/trips\/2026%2F479545-11\?/i,route=>route.fulfill({json:{
   trip:{status:'Em descarregamento',line:'FEC → SSA',priority:'P0',docs:26,volumes:1191,
     buckets:{overdue:{docs:1},d1:{docs:1}},reasons:['1 documento(s) vencidos','1 documento(s) vencem amanhã','Ocorrência crítica']},
   documents:{items:[{id:'DOC-01',number:'CTE-TESTE-01',type:'CT-e',invoice:'90001',
     customer:'DESTINATÁRIO DE TESTE COM RAZÃO SOCIAL LONGA LTDA',volumes:121,physical:'Presença física sem confirmação'}],
     total:26,pageSize:30},
   events:[],appointments:[],tracking:[],treatments:[],sources:{Documentos:'Benner'},
 }}));
 await page.route(url=>url.pathname==='/api/ssa/documents'&&url.searchParams.has('bucket'),route=>{
   const params=new URL(route.request().url()).searchParams;
   const tripScope=new URLSearchParams(params.get('tripQuery')??'');
   const bucket=params.get('bucket');
   expect(tripScope.get('trip')).toBe(trip);
   expect(tripScope.get('includeDistributed')).toBe('true');
   expect(params.get('filter')).toBe('open');
   const number=bucket==='overdue'?'VENCIDO-01':'AMANHA-01';
   return route.fulfill({json:{items:[{id:number,number,type:'RPS',trip,bucket,due:'2026-12-08',priority:'P0'}],total:1,pageSize:40}});
 });
 await page.goto('/operacional/viagens/'+encodeURIComponent(trip));
 await expect(page.getByRole('heading',{name:'Viagem '+trip})).toBeVisible();
 for(const width of [1440,390,320]){
   await page.setViewportSize({width,height:900});
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   const section=page.getByRole('combobox',{name:'Detalhes da viagem'});
   for(const tab of ['Documentos','Descarga','Histórico','Visão geral']){
     if(width===1440)await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name:tab,exact:true}).click();
     else await section.selectOption(tab);
     await expect(page.locator('.trip-content > h2')).toHaveText(tab);
   }
   await expect(page.locator('.trip-metrics dd').first()).toHaveText('26');
   await expect(page.getByText('Fontes das informações')).toHaveCount(0);
   const criteria=page.getByRole('region',{name:'Critérios de prioridade'});
   const overdue=criteria.getByRole('button',{name:/Vencidos/});
   const tomorrow=criteria.getByRole('button',{name:/Vencem amanhã/});
   await expect(criteria.getByRole('button',{name:/Vencem hoje/})).toBeDisabled();
   await expect(criteria.getByText('Ocorrência crítica')).toBeVisible();
   await overdue.click();
   const late=page.getByRole('region',{name:'Documentos · Vencidos'});
   await expect(overdue).toHaveAttribute('aria-pressed','true');
   await expect(late).toBeFocused();
   await expect(late.getByRole('link',{name:'VENCIDO-01'})).toBeVisible();
   expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
   await tomorrow.click();
   const upcoming=page.getByRole('region',{name:'Documentos · Vencem amanhã'});
   await expect(upcoming.getByRole('link',{name:'AMANHA-01'})).toBeVisible();
   await expect(upcoming.getByRole('link',{name:'VENCIDO-01'})).toHaveCount(0);
   await upcoming.getByRole('button',{name:'Limpar critério'}).click();
   await expect(upcoming).toHaveCount(0);
   await expect(tomorrow).toBeFocused();
   const search=page.getByRole('search',{name:'Pesquisar documentos da viagem'});
   await search.getByRole('searchbox').fill('NF '+width);
   const requested=page.waitForRequest(req=>req.url().includes('/api/ssa/trips/')&&new URL(req.url()).searchParams.get('q')==='NF '+width);
   await search.getByRole('button',{name:'Pesquisar'}).click();
   await requested;
   await expect(page.locator('.trip-content > h2')).toHaveText('Documentos');
   if(width===1440){
     for(const name of ['Documentos','Prazos','Ocorrências','Volumes']){
       await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name,exact:true}).click();
       const table=page.locator('.trip-content .op-table-scroll table');
       await expect(table.locator('tbody tr').first()).toBeVisible();
       await expectAlignedColumns(table);
     }
     const headers=page.locator('.trip-content .op-table-scroll thead');
     const recipient=await headers.getByRole('columnheader',{name:/^Destinatário/}).boundingBox();
     const volumes=await headers.getByRole('columnheader',{name:/^Volumes/}).boundingBox();
     expect(recipient!.width).toBeGreaterThan(2*volumes!.width);
     const totals=page.getByRole('row',{name:'Total desta página',exact:true}).getByRole('cell');
     await expect(totals.nth(0)).toBeEmpty();
     await expect(totals.nth(1)).toHaveText('Total desta página');
     await expect(totals.nth(3)).toHaveText('121');
   }else await section.selectOption('Volumes');
   await expect(page.getByText('Volumes nos documentos encontrados')).toBeVisible();
   if(width===1440)await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name:'Visão geral',exact:true}).click();
   else await section.selectOption('Visão geral');
   if(width!==320)await page.locator('.trip-view').screenshot({path:'.local/responsive/viagem-detalhes-'+width+'.png'});
 }
});

test('viagem imprime todos ou a seleção de várias páginas em ordem de NF',async({page})=>{
 const rows=[31,22,13].map(invoice=>({id:'doc-'+invoice,number:String(invoice),invoice:String(invoice),type:'CT-e'}));
 await page.route('**/api/ssa/trips/TESTE-IMPRESSAO?**',route=>{
   const second=new URL(route.request().url()).searchParams.get('page')==='2';
   return route.fulfill({json:{trip:{trip:'TESTE-IMPRESSAO'},documents:{items:second?rows.slice(2):rows.slice(0,2),total:3,pageSize:2}}});
 });
 await page.route('**/api/ssa/documents?**',async route=>{
   expect(new URL(route.request().url()).searchParams.get('trip')).toBe('TESTE-IMPRESSAO');
   await route.fulfill({json:{items:rows,total:3}});
 });
 await page.goto('/operacional/viagens/TESTE-IMPRESSAO?tab=Documentos');
 await page.getByRole('checkbox',{name:'Selecionar 31',exact:true}).check();
 await page.getByRole('button',{name:'Próxima',exact:true}).click();
 await page.getByRole('checkbox',{name:'Selecionar esta página'}).check();
 await page.evaluate(()=>{
   const open=window.open.bind(window);
   window.open=(...args)=>{const preview=open(...args);if(preview)preview.print=()=>{};return preview;};
 });
 for(const [label,invoices] of [['Imprimir selecionados (2)',['13','31']],['Imprimir todos',['13','22','31']]] as const){
   const [preview]=await Promise.all([page.waitForEvent('popup'),page.getByRole('button',{name:label,exact:true}).click()]);
   await expect(preview.locator('tbody tr td:nth-child(2)')).toHaveText([...invoices]);
   await preview.close();
 }
});

test('aba Agendamentos consulta as placas e mantém a indicação visível no celular',async({page})=>{
 const trip='2026/AGENDA-1';
 const planned={id:'agenda-01',number:'RPS-01',type:'RPS',trailer1:'TST2B34',trailer2:'TST3C45',
  appointmentNote:'Entrega Programada - 12/12 às 9h',invoice:'90031',customer:'Destinatário teste',volumes:3};
 await page.route(/\/api\/ssa\/trips\/2026%2FAGENDA-1\?/i,route=>{
  const query=new URL(route.request().url()).searchParams;
  const items=query.get('documentFilter')==='appointment'&&!query.has('q')?[planned]:[];
  return route.fulfill({json:{
   trip:{trip,trailer1:'TST2B34',trailer2:'TST3C45'},
   documents:{items,total:items.length,pageSize:40},events:[],tracking:[],treatments:[],
  }});
 });
 await page.goto('/operacional/viagens/'+encodeURIComponent(trip));
 const tabs=page.getByRole('navigation',{name:'Detalhes da viagem'});
 await tabs.getByRole('button',{name:'Agendamentos',exact:true}).click();
 const table=page.getByRole('region',{name:'Tabela operacional'});
 await expect(table.getByRole('link',{name:'RPS-01'})).toHaveAttribute('href','/operacional/documentos/agenda-01');
 await expectAlignedColumns(table.locator('table'));
 for(const detail of ['90031','Destinatário teste','TST2B34 / TST3C45','Carreta da carga não identificada',planned.appointmentNote]){
  await expect(table.getByText(detail,{exact:true})).toBeVisible();
 }
 await page.setViewportSize({width:320,height:740});
 await expect(page.getByRole('combobox',{name:'Detalhes da viagem'})).toHaveValue('Agendamentos');
 await expect(page.locator('.op-mobile-record').getByText(planned.appointmentNote,{exact:true})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
 const trailerRequest=page.waitForRequest(req=>new URL(req.url()).searchParams.get('trailer')==='TST3C45');
 await page.getByRole('combobox',{name:'Filtrar por carreta'}).selectOption('TST3C45');
 expect(new URL((await trailerRequest).url()).searchParams.get('documentFilter')).toBe('appointment');
 await page.getByRole('searchbox').fill('sem resultados');
 await page.getByRole('button',{name:'Pesquisar'}).click();
 await expect(page.getByText('Nenhum agendamento encontrado para os filtros aplicados.')).toBeVisible();
 await expect(page.getByRole('combobox',{name:'Filtrar por carreta'})).toHaveValue('TST3C45');
});

test('revisa uma solicitação por matrícula e atualiza a fila após aprovação', async ({ page }) => {
  const registration = randomUUID().slice(0,8);
  const email = registration + '@patrus.com.br';
  const result = await page.request.post('/api/auth/request-access', { data: {
    name: 'Pessoa em revisão', email, registration, branchCode: 'SSA',
    position: 'Conferente', department: 'Operação', password: 'Cadastro!' + registration + '1',
  } });
  expect(result.ok()).toBeTruthy();
  await page.goto('/users');
  await page.getByRole('button', { name: 'Ver solicitações' }).click();
  await expect(page.getByRole('button', { name: 'Ver todos os usuários' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Buscar registros').fill(registration);
  await page.getByRole('button', { name: 'Revisar solicitação' }).click();
  const dialog = page.getByRole('dialog', { name: 'Revisar solicitação de acesso' });
  await expect(dialog.getByLabel('E-mail corporativo')).toHaveValue(email);
  await dialog.getByRole('button', { name: 'Aprovar cadastro' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Revisar solicitação' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Ver todos os usuários' }).click();
  await expect(page.getByText(email, {exact:true}).first()).toBeVisible();
});

test('ordena as transferências por km e mantém as sem distância antes das descargas',async({page})=>{
  const rows=[
    ['Descarga','unloading',0,'destination'],
    ['Sem distância','transfer',null,'destination'],
    ['Longe','transfer',500,'destination'],
    ['Próxima parada','transfer',1,'next_stop'],
    ['Perto','transfer',23,'destination'],
    ['Chegando','transfer',0,'destination'],
  ].map(([trip,statusKey,distanceKm,distanceScope])=>({trip,statusKey,distanceKm,distanceScope,priority:'P2',docs:1,byDate:{}}));
  await page.route('**/api/ssa/dashboard/trips?**',route=>route.fulfill({json:{tableItems:rows,counts:{all:6}}}));
  await page.goto('/operacional/dashboard');
  const panel=page.locator('.ops-trips');
  const expected=['Chegando','Perto','Longe','Próxima parada','Sem distância','Descarga'];
  await expect(panel.locator('tbody th a')).toHaveText(expected);
  await page.setViewportSize({width:390,height:844});
  await expect(panel.locator('.ops-mobile-trip-heading strong')).toHaveText(expected);
});

test('gestão de paletes retirada do menu, das páginas e da API',async({page})=>{
 await expect(page.getByRole('navigation',{name:'Menu principal'})).not.toContainText('Gestão de Paletes');
 for(const path of ['/paletes','/stock','/viagens/retornos','/jacks']){
   await page.goto(path);
   await expect(page.getByRole('heading',{name:'Página não encontrada'})).toBeVisible();
 }
 for(const path of ['/stock','/list/transfers','/ssa/trip-pallets','/reports/catalog']){
   expect((await page.request.get('/api'+path)).status()).toBe(404);
 }
 await page.goto('/users');
 await expect(page.getByRole('heading',{name:'Solicitações de acesso'})).toBeVisible();
 await page.goto('/operacional/torre');
 await expect(page.locator('main h1')).toContainText('Torre');
});

test('documentos da torre e do dashboard voltam à lista pelo mouse e teclado',async({page})=>{
 const stamp=randomUUID().slice(0,8);
 await openReferenceTrips(page,stamp);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Voltar à carteira',exact:true}).click();
 const picker=page.getByRole('combobox',{name:'Selecionar viagem'});
 const navigation=page.getByRole('group',{name:'Navegação entre as viagens desta página'});
 const previousTrip=navigation.getByRole('button',{name:'Viagem anterior'});
 const nextTrip=navigation.getByRole('button',{name:'Próxima viagem'});
 const firstTrip=await picker.inputValue();
 await expect(previousTrip).toBeDisabled();
 await nextTrip.click();
 await expect(navigation).toContainText('Viagem 2 de 2');
 await expect(nextTrip).toBeDisabled();
 await expect(picker).not.toHaveValue(firstTrip);
 await previousTrip.click();
 await expect(picker).toHaveValue(firstTrip);
 await expect(page.getByRole('heading',{name:'Viagem '+firstTrip,exact:true})).toBeVisible();
 const pager=page.getByRole('navigation',{name:'Páginas de viagens'});
 await expect(pager).toHaveCount(0);
 await page.goto('/operacional/torre?q=REL-'+stamp+'&pageSize=1');
 const relation=page.getByRole('region',{name:'Relação operacional de viagens'});
 await expect(pager).toContainText('Página 1 de 2');
 const firstPageTrip=await picker.inputValue();
 await pager.getByRole('button',{name:'Próxima',exact:true}).click();
 await expect(pager).toContainText('Página 2 de 2');
 await expect(picker).not.toHaveValue(firstPageTrip);
 await expect(relation).toBeFocused();
 await pager.getByRole('button',{name:'Anterior',exact:true}).click();
 await expect(picker).toHaveValue(firstPageTrip);
 await page.goto('/operacional/torre?q=REL-'+stamp+'&pageSize=8&type=RPS');
 await expect(pager).toHaveCount(0);
 await expect(page.getByRole('status').filter({hasText:'2 viagens encontradas'})).toBeVisible();
 const filteredTower=page.url();
 await page.getByRole('article',{name:/^Ficha da viagem/}).getByRole('button',{name:'1 documentos',exact:true}).click();
 const singleDrawer=page.getByRole('dialog');
 const singleDocument=singleDrawer.getByRole('link',{name:new RegExp('^REL-'+stamp+'[01]$')});
 await singleDocument.click();
 const singleNavigation=singleDrawer.getByRole('navigation',{name:'Navegação entre documentos'});
 await expect(singleNavigation.getByRole('status')).toHaveText('1 de 1');
 for (const name of ['Documento anterior','Próximo documento']) {
  const button=singleNavigation.getByRole('button',{name});
  await expect(button).toBeVisible();
  await expect(button).toBeDisabled();
 }
 await singleDrawer.getByRole('button',{name:'Voltar à lista'}).click();
 await expect(singleDocument).toBeFocused();
 await expect(singleDrawer.getByText('1 documento',{exact:true})).toBeVisible();
 await singleDrawer.getByRole('button',{name:'Fechar janela'}).click();
 await expect(page).toHaveURL(filteredTower);
 await expect(page.getByRole('button',{name:'Remover Tipo: RPS',exact:true})).toBeVisible();
 await page.setViewportSize({width:1440,height:1000});
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 await page.getByRole('button',{name:'Painel operacional',exact:true}).click();
 const urgent=page.locator('.tower-due-panel');
 await urgent.getByRole('button',{name:/^(Vencem amanhã|(?:Sábado|Domingo) \d{2}\/\d{2}) 2$/}).click();
 const urgentDrawer=page.getByRole('dialog',{name:/^(Vencem amanhã|(?:Sábado|Domingo))/});
 await expect(urgentDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true})).toBeVisible();
 const docLink=urgentDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true});
 const checkbox=urgentDrawer.getByRole('checkbox',{name:'Selecionar REL-'+stamp+'0',exact:true});
 await docLink.click();
 const towerDocumentDialog=page.getByRole('dialog');
 const towerDocumentNavigation=towerDocumentDialog.getByRole('navigation',{name:'Navegação entre documentos'});
 const documentNext=towerDocumentNavigation.getByRole('button',{name:'Próximo documento'});
 const documentPrevious=towerDocumentNavigation.getByRole('button',{name:'Documento anterior'});
 const direction=await documentNext.isEnabled()?documentNext:documentPrevious;
 await direction.click();
 await expect(towerDocumentDialog).toHaveAccessibleName('RPS REL-'+stamp+'1');
 await towerDocumentDialog.getByRole('button',{name:'Voltar à lista'}).click();
 await expect(docLink).toBeFocused();
 await checkbox.check();
 for(const method of ['mouse','keyboard']){
   await docLink.focus();
   const position=await docLink.evaluate(el=>el.closest('.modal-body')!.scrollTop);
   if(method==='mouse')await docLink.click();else await docLink.press('Enter');
   const back=page.getByRole('button',{name:'Voltar à lista'});
   await expect(back).toBeFocused();
   await expect(page.getByRole('heading',{name:'Identificação',exact:true})).toBeVisible();
   await expect(page.getByText('Recibo Provisório de Serviços',{exact:true})).toBeVisible();
   if(method==='mouse')await back.click();else await back.press('Enter');
   await expect(docLink).toBeFocused();
   await expect(checkbox).toBeChecked();
   expect(await docLink.evaluate(el=>el.closest('.modal-body')!.scrollTop)).toBe(position);
 }
 await urgentDrawer.getByRole('button',{name:'Fechar janela'}).click();
 await page.setViewportSize({width:390,height:844});
 await page.goto('/operacional/dashboard');
 // Long synthetic pages exercise the scroll container and pagination on a phone.
 await page.route('**/api/ssa/documents?**',async route=>{
   const pageNumber=Number(new URL(route.request().url()).searchParams.get('page'));
   const items=Array.from({length:12},(_,i)=>({id:'DEMO-'+pageNumber+'-'+i,number:'DEMO-'+pageNumber+'-'+i,type:'RPS',status:'Em transferência',city:'Salvador',volumes:1,appointmentNote:i===0?'Aguardando Agendamento':i===2?'Entrega Programada':null}));
   await route.fulfill({json:{items,total:24,pageSize:12}});
 });
 await page.route('**/api/ssa/documents/DEMO-*',route=>route.fulfill({json:{fields:[{column:'U',label:'Filial de entrega',value:'SSA'}]}}));
 const documentResponse=(response: {url:()=>string},number:string)=>{
   const url=new URL(response.url());
   return url.pathname==='/api/ssa/documents'&&url.searchParams.get('page')===number;
 };
 const [originalResponse]=await Promise.all([
   page.waitForResponse(response=>documentResponse(response,'1')),
   page.getByRole('button',{name:/Ver documentos$/}).first().click(),
 ]);
 const modal=page.getByRole('dialog');
 // Capture the printable document without sending the test to a physical printer.
 const cargo=modal.locator('.document-dialog-cargo');
 await expect(cargo.first()).toContainText('Agendamento: sim · Aguardando Agendamento');
 await expect(cargo.nth(1)).not.toContainText(/agendamento/i);
 await page.evaluate(()=>{
   const open=window.open.bind(window);
   window.open=(...args)=>{const preview=open(...args); if(preview)preview.print=()=>{};return preview;};
 });
 const [printList]=await Promise.all([page.waitForEvent('popup'),modal.getByRole('button',{name:'Imprimir lista'}).click()]);
 await expect(printList.locator('tbody tr')).toHaveCount(24);
 await expect(printList.getByText('Agendamento',{exact:true})).toHaveCount(2);
 await expect(printList.getByText('Entrega programada',{exact:true})).toHaveCount(2);
 await expect(printList.locator('tbody tr').last()).toContainText('DEMO-2-11');
 await printList.close();
 const [printOne]=await Promise.all([page.waitForEvent('popup'),modal.getByRole('button',{name:'Imprimir documento',exact:true}).first().click()]);
 await expect(printOne.locator('dl dd')).toHaveCount(7);
 await expect(printOne.getByText('Agendamento',{exact:true})).toBeVisible();
 await expect(printOne.getByText('NF',{exact:true})).toBeVisible();
 await printOne.close();
 await modal.getByRole('button',{name:'Próxima'}).click();
 const trigger=modal.getByRole('button',{name:'Ver detalhes de RPS DEMO-2-8',exact:true});
 await trigger.scrollIntoViewIfNeeded();
 const offset=()=>trigger.evaluate(el=>{
   let node:HTMLElement|null=el;let top=0;
   while(node){top+=node.scrollTop;node=node.parentElement;}
   return top;
 });
 const previous=await offset();
 expect(previous).toBeGreaterThan(0);
 await trigger.click();
 await expect(modal.getByRole('heading',{name:'Identificação'})).toBeVisible();
 await modal.getByRole('button',{name:'Voltar à lista'}).press('Enter');
 await expect(trigger).toBeFocused();
 expect(await offset()).toBe(previous);
 await expect(modal.getByText('24 registros · Página 2 de 2')).toBeVisible();
 const firstOnPageTwo=modal.getByRole('button',{name:'Ver detalhes de RPS DEMO-2-0',exact:true});
 await firstOnPageTwo.click();
 const documentNavigation=modal.getByRole('navigation',{name:'Navegação entre documentos'});
 await expect(documentNavigation.getByRole('status')).toHaveText('13 de 24');
 const [previousResponse]=await Promise.all([
   page.waitForResponse(response=>documentResponse(response,'1')),
   documentNavigation.getByRole('button',{name:'Documento anterior',exact:true}).click(),
 ]);
 const filterQuery=(url:string)=>{
   const params=new URL(url).searchParams;params.delete('page');params.sort();return params.toString();
 };
 expect(filterQuery(previousResponse.url())).toBe(filterQuery(originalResponse.url()));
 await expect(modal).toHaveAccessibleName('RPS DEMO-1-11');
 await expect(documentNavigation.getByRole('status')).toHaveText('12 de 24');
 await documentNavigation.getByRole('button',{name:'Próximo documento',exact:true}).click();
 await expect(modal).toHaveAccessibleName('RPS DEMO-2-0');
 await expect(documentNavigation.getByRole('status')).toHaveText('13 de 24');
 await modal.getByRole('button',{name:'Voltar à lista'}).click();
 await expect(firstOnPageTwo).toBeFocused();
 await expect(modal.getByText('24 registros · Página 2 de 2')).toBeVisible();
});

test('menu lateral distingue o módulo e a página em desktop e celular', async ({page})=>{
 await page.goto('/operacional/nao-embarcados');
 const nav=page.getByRole('navigation',{name:'Menu principal'});
 const current=nav.locator('a[aria-current="page"]');
 await expect(current).toHaveCount(1);
 await expect(current).toHaveText('Tratamento de Não Embarcados');
 const width=(await page.locator('#portal-sidebar').boundingBox())?.width;
 await page.locator('#portal-sidebar').screenshot({path:'.local/menu-patrus-desktop.png'});
 await nav.getByRole('link',{name:'Visão geral',exact:true}).click();
 await expect(current).toHaveCount(1);
 await expect(current).toHaveText('Visão geral');
 expect((await page.locator('#portal-sidebar').boundingBox())?.width).toEqual(width);
 await page.setViewportSize({width:390,height:844});
 await page.getByRole('button',{name:'Abrir menu'}).click();
 await expect(current).toBeInViewport();
 await page.getByRole('dialog',{name:'Menu principal'}).screenshot({path:'.local/menu-patrus-celular.png'});
 await page.keyboard.press('Escape');
 await expect(page.getByRole('button',{name:'Abrir menu'})).toBeFocused();
});

test('sinais da viagem abrem os documentos prioritários e com ocorrência',async({page})=>{
 const token=randomUUID().slice(0,8),trip='REL-'+token+'-0',doc='REL-'+token+'0';
 await openReferenceTrips(page,token,'Conferência registrada');
 const actor=await (await page.request.get('/api/account')).json();
 await page.reload();
 await page.getByRole('button',{name:'Tabela',exact:true}).click();
 const row=page.getByRole('tabpanel',{name:'Resumo'}).getByRole('row').filter({has:page.getByRole('button',{name:trip,exact:true})});
 for(const label of ['Prioritários','Com ocorrência']){
   await row.getByRole('button',{name:label+' 1',exact:true}).click();
   const dialog=page.getByRole('dialog');
   if(label==='Prioritários'){
     const item=dialog.getByRole('listitem').filter({has:page.getByRole('link',{name:doc,exact:true})});
     await expect(item).toContainText('Entrega prevista para amanhã');
     await expect(item.getByText('Prazo de entrega',{exact:true})).toBeVisible();
     for(const width of [1440,900]){
       await page.setViewportSize({width,height:1000});
       const tableToggle=dialog.getByRole('button',{name:'Ver em tabela',exact:true});
       await tableToggle.scrollIntoViewIfNeeded();
       const cardsPosition=(await tableToggle.boundingBox())!;
       await tableToggle.click();
       await expect(dialog.getByRole('columnheader',{name:'Prazo e motivo'})).toBeVisible();
       const cardsToggle=dialog.getByRole('button',{name:'Ver em cartões',exact:true});
       const tablePosition=(await cardsToggle.boundingBox())!;
       expect(tablePosition.x).toBeCloseTo(cardsPosition.x,0);
       expect(tablePosition.y).toBeCloseTo(cardsPosition.y,0);
       await cardsToggle.click();
       await expect(tableToggle).toBeFocused();
     }
     await page.setViewportSize({width:1440,height:1000});
     await item.getByRole('button',{name:'Abrir tratativa'}).click();
     await dialog.getByLabel('Etapa do tratamento').selectOption('awaiting_client');
     await dialog.getByLabel('Providência e justificativa').fill('Aguardando confirmação do cliente de teste.');
     await dialog.getByRole('textbox',{name:'Próxima ação',exact:true}).fill('Confirmar a janela com o cliente');
     await dialog.getByRole('button',{name:'Confirmar tratamento'}).click();
     await expect(item).toContainText('Aguardando cliente');
   }
   await dialog.getByRole('link',{name:doc,exact:true}).click();
   await expect(dialog.locator('.document-detail').getByText('Conferência registrada',{exact:true})).toBeVisible();
   await dialog.getByRole('button',{name:'Voltar à lista'}).click();
   await dialog.getByRole('button',{name:'Fechar janela'}).click();
 }
 await page.goto('/operacional/dashboard');
 const boardRow=page.getByRole('row').filter({has:page.getByRole('link',{name:trip,exact:true})});
 await boardRow.getByRole('button',{name:'Prioritários 1',exact:true}).click();
 const priorityDialog=page.getByRole('dialog');
 const card=priorityDialog.getByRole('listitem').filter({has:page.getByRole('link',{name:doc,exact:true})});
 for(const width of [390,320]){
   await page.setViewportSize({width,height:844});
   await expect(card).toBeVisible();
   await expect(priorityDialog.getByRole('table')).toHaveCount(0);
   expect(await priorityDialog.locator('.modal-body').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
 }
 await card.getByRole('checkbox',{name:'Selecionar '+doc,exact:true}).check();
 await expect(priorityDialog.getByRole('button',{name:'Tratar seleção (1)'})).toBeVisible();
 await card.getByRole('checkbox',{name:'Selecionar '+doc,exact:true}).uncheck();
 await expect(card.getByText('Aguardando cliente',{exact:true})).toBeVisible();
 await card.getByText('Mais informações',{exact:true}).click();
 await expect(card.getByText('Confirmar a janela com o cliente',{exact:true})).toBeVisible();
 await expect(card.getByText(actor.user.name,{exact:true})).toBeVisible();
 await priorityDialog.getByRole('button',{name:'Continuar tratativa'}).click();
 await expect(priorityDialog.getByLabel('Etapa do tratamento')).toHaveValue('awaiting_client');
 await expect(priorityDialog.getByRole('textbox',{name:'Próxima ação',exact:true})).toHaveValue('Confirmar a janela com o cliente');
 await priorityDialog.getByLabel('Providência e justificativa').fill('Cliente confirmou a janela.');
 await priorityDialog.getByRole('textbox',{name:'Próxima ação',exact:true}).fill('Conferir entrega');
 await priorityDialog.getByRole('button',{name:'Confirmar tratamento'}).click();
 await expect(card.getByText('Conferir entrega',{exact:true})).toBeVisible();
 await priorityDialog.getByRole('button',{name:'Fechar janela'}).click();
 await page.setViewportSize({width:1440,height:1000});
});
