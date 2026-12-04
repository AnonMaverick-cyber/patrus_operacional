import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { headers as logisticsHeaders } from '../apps/api/src/ssa/import-reader';
const stamp = Date.now().toString(36).toUpperCase();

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

 await expect(lookup.getByRole('link',{name:first+' '+firstDate+' · viagem SEXTA-SSA'})).toHaveText('5 docs.');
 await expect(lookup.getByRole('link',{name:next+' '+nextDate+' · viagem SEXTA-SSA'})).toHaveText('2 docs.');
 await expect(lookup.getByRole('link',{name:'Segunda-feira 03/01 · viagem SEXTA-SSA'})).toHaveText('13 docs.');
 await page.setViewportSize({width:390,height:844});
 const tripMonday=lookup.getByRole('link',{name:'Segunda-feira 03/01 · viagem SEXTA-SSA'});
 await expect(async()=>{
  await tripMonday.scrollIntoViewIfNeeded();
  await expect(tripMonday).toBeInViewport();
 }).toPass({timeout:10000});
 await expect(tripMonday).toHaveAttribute('href','/operacional/documentos?trip=SEXTA-SSA&filter=open&dueDate=2028-01-03&importScope=latest');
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
 const summary=page.getByRole('tabpanel',{name:'Resumo'});
 for(const label of [first+' '+firstDate,next+' '+nextDate,'Segunda-feira 03/01']){
  await expect(summary.getByRole('columnheader',{name:new RegExp(label)}).first()).toBeVisible();
 }
});

}

test('Aplicar colunas mostra sete dias e respeita as opções de fim de semana',async({page})=>{
 await page.goto('/operacional/torre');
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
test('relação operacional: datas, totais, personalização salva, painel e exportação',async({page})=>{
 const account=await(await page.request.get('/api/account')).json(),csrf={'x-csrf-token':account.csrf};
 const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const rows=['Em Transferência','Aguardando Descarregamento'].map((status,i)=>{const cells=Array(65).fill('');Object.assign(cells,{2:'SSA',4:'REL-'+stamp+i,5:'1',6:'RPS',20:'SSA',23:tomorrow,29:status,30:'SSA',34:7+i,53:'REL-'+stamp+'-'+i,54:'TST1A23',55:'Motorista teste',57:'FEC - SSA'});return cells;});
 const csv=[logisticsHeaders,...rows].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const uploaded=await page.request.post('/api/ssa/imports/preview',{headers:csrf,multipart:{mode:'incremental',referenceAt:new Date(Date.now()-60000).toISOString(),file:{name:'relacao.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});expect(uploaded.ok()).toBe(true);const batch=await uploaded.json();
 await expect.poll(async()=>{const status=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();return ['PREVIEW','FAILED'].includes(status.status)?status.status:'PROCESSING';}).toMatch(/PREVIEW|FAILED/);const importState=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();expect(importState.status,JSON.stringify(importState)).toBe('PREVIEW');expect((await page.request.post('/api/ssa/imports/'+batch.id+'/publish',{headers:csrf,data:{}})).ok()).toBe(true);
 await page.goto('/operacional/torre?q=REL-'+stamp);
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await expect(page.getByRole('row',{name:'Total desta página'})).toHaveCount(0);
 const matrix=page.getByRole('tabpanel',{name:'Resumo'});
 const urgent=page.getByRole('region',{name:'Documentos por urgência'});
 await urgent.getByRole('button',{name:/^(Vencem amanhã|Sábado \d{2}\/\d{2}) · 2 documentos$/}).click();
 const urgentDrawer=page.getByRole('dialog',{name:/^(Vencem amanhã|Sábado)/});
 await expect(urgentDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true})).toBeVisible();
 await urgentDrawer.getByRole('button',{name:'Fechar janela'}).click();
 const tintedRows=matrix.locator('tr.op-tinted-row');
 await expect(tintedRows).toHaveCount(2);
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
 const advanced=page.getByRole('dialog',{name:'Filtros avançados'});
 await advanced.getByLabel('Vencimento inicial').fill(tomorrow);
 await advanced.getByRole('button',{name:'Aplicar intervalo'}).click();
 await expect(page).toHaveURL(/dueFrom=/);
 await advanced.getByRole('button',{name:'Concluir'}).click();
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await page.getByRole('button',{name:'Remover Vencimento a partir de'}).click();
 await page.getByText('Análise dos prazos',{exact:true}).click();
 const plot=page.getByRole('region',{name:'Gráfico de documentos por vencimento'});
 await plot.getByRole('button',{name:/^Amanhã .* 2 documentos$/}).click();
 const docsDrawer=page.getByRole('dialog',{name:/^Amanhã/});
 await expect(docsDrawer.getByRole('link',{name:'REL-'+stamp+'0',exact:true})).toBeVisible();
 await docsDrawer.getByRole('button',{name:'Fechar janela'}).click();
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
 await expect(page.getByRole('columnheader',{name:/^Total Geral/})).toBeVisible();
 await expect(page.getByRole('columnheader',{name:/^Motorista/})).toHaveCount(0);
 await page.getByRole('button',{name:'REL-'+stamp+'-0',exact:true}).click();await expect(page.getByRole('dialog',{name:'Viagem REL-'+stamp+'-0'})).toBeVisible();await page.getByRole('button',{name:'Fechar janela',exact:true}).click();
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
 await page.goto('/operacional/docas');await page.getByRole('button',{name:'Cadastrar doca',exact:true}).click();let dockDialog=page.getByRole('dialog',{name:'Cadastrar doca'});await dockDialog.getByLabel('Nome ou número').fill('Doca '+stamp);await dockDialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dockDialog).not.toBeVisible();
 await page.getByRole('button',{name:'Doca '+stamp+' · Reservar',exact:true}).click();dockDialog=page.getByRole('dialog',{name:'Reservar Doca '+stamp});await dockDialog.getByLabel('Número da viagem').fill('REL-'+stamp+'-0');await dockDialog.getByLabel('Justificativa da reserva').fill('Mercadoria prioritária para o próximo turno');await dockDialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dockDialog).not.toBeVisible();
 await expect(page.getByRole('button',{name:'Doca '+stamp+' · Reservada: REL-'+stamp+'-0',exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Doca '+stamp+' · Reservada: REL-'+stamp+'-0',exact:true}).click();dockDialog=page.getByRole('dialog',{name:'Cancelar reserva de Doca '+stamp});await dockDialog.getByLabel('Justificativa do cancelamento').fill('Reserva cancelada após conferência');await dockDialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dockDialog).not.toBeVisible();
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
test('estoque físico: saída, retorno parcial e conferência dos saldos', async ({ page }) => {
  const account=await (await page.request.get('/api/account')).json();
  const headers={'x-csrf-token':account.csrf};
  const post=async(path:string,data:any)=>{
    const response=await page.request.post('/api'+path,{data,headers:{...headers,'Idempotency-Key':randomUUID()}});
    expect(response.ok(),await response.text()).toBeTruthy();
    return response.json();
  };
  const token=randomUUID().slice(0,8);
  const type=await post('/catalog/pallet-types',{code:'P'+token,name:'Palete E2E '+token,active:true});
  const driver=await post('/catalog/drivers',{name:'Motorista estoque '+token,active:true});
  const plate='E2E'+String(Date.now()%10000).padStart(4,'0');
  const vehicle=await post('/catalog/vehicles',{plate:plate.replace('E2E','TST'),active:true});
  const adjustment=await post('/adjustments',{kind:'INITIAL',palletTypeId:type.id,quantity:100,reason:'Saldo inicial exclusivo do teste de navegador'});
  await post('/adjustments/'+adjustment.id+'/approve',{approve:true});
  await page.goto('/dispatches');
  await page.getByRole('button',{name:'Nova saída',exact:true}).click();
  let dialog=page.getByRole('dialog');
  await dialog.getByLabel('Motorista',{exact:true}).fill(driver.name);
  await dialog.getByRole('option',{name:driver.name,exact:false}).click();
  await dialog.getByLabel('Veículo',{exact:true}).fill(vehicle.plate);
  await dialog.getByRole('option',{name:vehicle.plate,exact:false}).click();
  await dialog.getByLabel('Tipo de palete',{exact:true}).selectOption(type.id);
  await dialog.getByLabel('Quantidade',{exact:true}).fill('50');
  await dialog.getByLabel('Número da viagem').fill('ESTOQUE-'+token);
  await dialog.getByRole('button',{name:'Confirmar saída',exact:true}).click();
  await dialog.getByRole('button',{name:'Concluir',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('row').filter({hasText:driver.name})).toContainText('50');
  await page.setViewportSize({width:390,height:844});
  const record=page.locator('.mobile-record').filter({hasText:driver.name});
  await expect(record).toContainText('pendentes');
  await record.getByRole('checkbox').check();
  await expect(page.locator('.selected-count')).toContainText('1');
  await record.locator('summary').click();
  await record.getByRole('button',{name:'Ver detalhes',exact:true}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button',{name:'Fechar janela'}).click();
  await expect(record.getByRole('button',{name:'Ver detalhes',exact:true})).toBeFocused();
  await page.getByRole('combobox',{name:'Gestão de Paletes',exact:true}).selectOption('/returns');
  await expect(page).toHaveURL(/\/returns$/);
  await page.setViewportSize({width:1440,height:1000});
  await page.goto('/returns');
  await page.getByRole('button',{name:'Registrar devolução',exact:true}).click();
  dialog=page.getByRole('dialog');
  await dialog.getByLabel('Motorista',{exact:true}).selectOption(driver.id);
  await dialog.getByLabel('Tipo de palete',{exact:true}).selectOption(type.id);
  await dialog.getByLabel('Quantidade em boas condições').fill('30');
  await dialog.getByRole('button',{name:'Confirmar devolução',exact:true}).click();
  await expect(dialog).toBeHidden();
  const obs=await (await page.request.get('/api/obligations?kind=DRIVER&open=true')).json();
  expect(obs.find((r:any)=>r.counterpartyId===driver.id&&r.palletTypeId===type.id).pending).toBe(20);
  await page.goto('/stock');
  await expect(page.getByRole('row').filter({hasText:type.name}).filter({hasText:'Disponível'})).toContainText('80');
  const report=await page.request.get('/api/reports/export?report=stock&format=xlsx');
  expect(report.ok()).toBeTruthy();
});

test('viagem mista: devoluções parciais e quitação', async ({ page }) => {
  await page.goto('/drivers');
  await page.getByRole('button', { name: 'Cadastrar motorista' }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nome completo').fill(`Motorista ${stamp}`);
  await dialog.getByRole('button', { name: 'Salvar cadastro' }).click();
  await expect(dialog).toBeHidden();
  await page.goto('/viagens/mistas');
  await page.getByRole('button', { name: 'Nova viagem mista' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Número da viagem').fill('MISTA-' + stamp);
  await dialog.getByLabel('Motorista', { exact: true }).fill(`Motorista ${stamp}`);
  await dialog.getByRole('option', { name: `Motorista ${stamp}` }).click();
  await dialog.getByLabel('Quantidade total de paletes').fill('50');
  await dialog.getByRole('button', { name: 'Registrar viagem', exact: true }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: 'MISTA-' + stamp });
  await expect(row).toContainText('Aguardando retorno');
  for (const [quantity, status] of [['35', 'Devolução parcial'], ['15', 'Regularizado']]) {
    await row.getByRole('button', { name: 'Registrar retorno', exact: true }).click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel('Quantidade devolvida').fill(quantity);
    await dialog.getByRole('button', { name: 'Registrar retorno', exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(row).toContainText(status);
  }
  await row.getByRole('button', { name: 'Histórico', exact: true }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('cell',{name:'35',exact:true})).toBeVisible();
  await expect(dialog.getByRole('cell',{name:'15',exact:true})).toBeVisible();
  await page.goto('/viagens');
  await expect(page.getByRole('heading', { name: 'Gestão de paletes', exact: true })).toBeVisible();
  await page.screenshot({ path: '.local/dashboard-desktop.png', fullPage: true });
  const response = await page.request.get('/api/reports/export?report=drivers&format=pdf');
  expect(response.status()).toBe(200);
  expect((await response.body()).subarray(0, 4).toString()).toBe('%PDF');
});

test('navega em todos os módulos sem erros de aplicação e funciona no celular', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const route of [
    'paletes', 'apisul', 'dispatches', 'returns', 'transfers', 'pending', 'history',
    'jacks', 'drivers', 'vehicles', 'branches', 'reports', 'imports', 'users',
    'settings', 'audit', 'notifications', 'activities', 'maintenance',
    'stock','stock-actions','liability-adjustments','pallet-types','balances','discrepancies','compensations','collections','pending-hub',
    'viagens','viagens/mistas','viagens/retornos','viagens/transferencias','viagens/historico','viagens/motoristas',
    'operacional/dashboard', 'operacional/torre', 'operacional/descargas',
    'operacional/docas', 'operacional/armazem', 'operacional/documentos',
    'operacional/prioridades', 'operacional/tratamentos', 'operacional/agendamentos', 'operacional/ocorrencias',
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
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('link',{name:'Gestão de Paletes'}).click();
  await page.getByRole('combobox',{name:'Gestão de Paletes',exact:true}).selectOption('/viagens');
  await expect(page.getByRole('heading', { name: 'Gestão de paletes',exact:true })).toBeVisible();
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
  const summary=page.getByRole('region',{name:'Consulta de documentos Benner'});
  await expect(summary.locator('strong')).toHaveText(['1.000','700','250']);
  await expect(summary.locator('small')).toHaveText(['70%','25%']);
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
      {trip:'SSA-123',statusKey:'waiting',priority:'P1',line:'FEC → SSA',trailer1:'ABC1D23',trailer2:'DEF4G56',byDate:{[new Date().toISOString().slice(0,10)]:{docs:4}}},
      {trip:'SSA-456',statusKey:'transfer',priority:'P3',line:'SAO → SSA',trailer1:'GHI7J89',byDate:{}},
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
  fs.mkdirSync('.local/responsive',{recursive:true});
  for(const width of [1440,390]){
    await page.setViewportSize({width,height:900});
    await expect(board.getByText('ABC1D23',{exact:true})).toBeVisible();
    await expect(board.getByText('DEF4G56',{exact:true})).toBeVisible();
    const search=board.getByRole('searchbox',{name:'Buscar viagem'});
    await search.fill('DEF4G56');
    await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toBeVisible();
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toHaveCount(0);
    await search.fill('');
    await board.getByRole('button',{name:/Críticas/}).click();
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toHaveCount(0);
    await board.getByRole('button',{name:/Todas/}).click();
    await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toBeVisible();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    await page.screenshot({path:'.local/responsive/dashboard-redesign-validation-'+width+'.png',fullPage:true});
  }
  const priorities=(await page.getByRole('region',{name:'Prioridades de hoje'}).boundingBox())!;
  const trips=(await page.locator('.ops-trips').boundingBox())!;
  expect(priorities.y).toBeLessThan(trips.y);
  await board.getByRole('button',{name:'Filtros',exact:true}).click();
  await board.getByLabel('Filtrar etapa da viagem').selectOption('transfer');
  await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toHaveCount(0);
  await expect(board.getByRole('link',{name:'SSA-456',exact:true})).toBeVisible();
  await board.getByRole('searchbox',{name:'Buscar viagem'}).fill('INEXISTENTE');
  await expect(board.getByText('Nenhuma viagem corresponde à busca.')).toBeVisible();
  await board.getByRole('button',{name:'Limpar busca e filtros'}).click();
  await expect(board.getByRole('link',{name:'SSA-123',exact:true})).toBeVisible();
  await board.getByRole('button',{name:'Ver detalhes da viagem SSA-123'}).click();
  await expect(board.locator('.ops-trip-details')).toContainText('ABC1D23 / DEF4G56');
  await expect(page.locator('.ops-metric-copy strong').first()).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expect(page.locator('.ops-metric-copy strong').first()).toHaveCSS('animation-name','ops-number-in');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(page.locator('.ops-ranking .ops-bar-track i').first()).toHaveCSS('animation-name','none');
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

test('paleteira: agenda, checklist, recorrência e leitura do QR por imagem', async ({ page }) => {
  const account = await (await page.request.get('/api/account')).json();
  const post = async (path: string, data: any) => {
    const response = await page.request.post('/api' + path, {
      data,
      headers: { 'x-csrf-token': account.csrf, 'Idempotency-Key': randomUUID() },
    });
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  const jack = await post('/catalog/jacks', {
    code: 'EQ-' + stamp,
    location: 'Setor exclusivo de teste',
  });
  await page.goto('/jacks?equipment=' + jack.id);
  let row = page.getByRole('row').filter({ hasText: jack.code });
  await row.getByRole('button', { name: 'Agendar manutenção', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Equipamento', { exact: true })).toHaveValue(jack.id);
  await dialog.getByLabel('Recorrência em dias (0 = sem recorrência)').fill('30');
  await dialog.getByRole('button', { name: 'Agendar manutenção', exact: true }).click();
  await expect(dialog).toBeHidden();
  await page.goto('/maintenance');
  await page.getByRole('textbox', { name: 'Buscar ordens' }).fill(jack.code);
  row = page.getByRole('row').filter({ hasText: jack.code });
  await row.getByRole('button', { name: 'Tratar ordem' }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('Situação', { exact: true }).selectOption('COMPLETED');
  for (const label of [
    'Rodas aprovadas',
    'Garfos aprovados',
    'Sistema hidráulico aprovado',
    'Limpeza e identificação aprovadas',
  ])
    await dialog.getByLabel(label).check();
  await dialog
    .getByLabel('Serviço realizado / peças / justificativa')
    .fill('Serviço de teste concluído e equipamento conferido');
  await dialog.getByRole('button', { name: 'Confirmar operação' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('row').filter({ hasText: jack.code }).filter({ hasText: 'Concluído' }),
  ).toBeVisible();
  const qr = await page.request.get('/api/jacks/' + jack.id + '/qr');
  const recurring = page
    .getByRole('row')
    .filter({ hasText: jack.code })
    .filter({ hasText: 'Agendado' });
  await expect(recurring).toHaveCount(1);
  await expect(recurring).toContainText('30 dias');
  expect(qr.ok()).toBeTruthy();
  const svg = await qr.body();
  await page.goto('/jacks');
  await page.getByRole('button', { name: 'Ler QR Code' }).click();
  dialog = page.getByRole('dialog');
  await dialog
    .getByLabel('Ou selecione uma foto do QR Code')
    .setInputFiles({ name: 'equipamento.svg', mimeType: 'image/svg+xml', buffer: svg });
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp('equipment=' + jack.id));
  await expect(page.getByRole('row').filter({ hasText: jack.code })).toBeVisible();
});

test('transferência registra destinatária, baú e RPS', async ({ page }) => {
  const account = await (await page.request.get('/api/account')).json();
  const code = 'E' + stamp.slice(-8);
  const response = await page.request.post('/api/catalog/branches', {
    data: { code, name: 'Filial E2E ' + stamp, city: 'Teste', state: 'BA' },
    headers: { 'x-csrf-token': account.csrf, 'Idempotency-Key': randomUUID() },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto('/viagens/transferencias');
  await page.getByRole('button', { name: 'Nova transferência', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('Filial destinatária').fill(code);
  await dialog.getByRole('option', { name: code, exact: false }).click();
  await dialog.getByLabel('Número da viagem').fill('TRANSF-' + stamp);
  await dialog.getByLabel('Identificação do baú').fill('BAU-' + stamp);
  await dialog.getByLabel('Número do RPS').fill('RPS-' + stamp);
  await dialog.getByLabel('Quantidade total de paletes').fill('100');
  await dialog.getByRole('button', { name: 'Registrar viagem', exact: true }).click();
  await expect(dialog).toBeHidden();
  const row = page.getByRole('row').filter({ hasText: 'TRANSF-' + stamp });
  await expect(row).toContainText('Transferência registrada');
  await expect(row).toContainText('100');
  await expect(row).toContainText('RPS-' + stamp);
  await expect(row.getByRole('button', { name: 'Registrar retorno' })).toHaveCount(0);
  await row.getByRole('button', { name: 'Histórico', exact: true }).click();
  dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('BAU-' + stamp);
  await expect(dialog).toContainText('RPS-' + stamp);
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
 const tripRow=page.getByRole('row').filter({hasText:'E2E-'+stamp});
 await expect(tripRow).toBeVisible();
 await tripRow.locator('td.deadline-tomorrow').getByRole('button').click();
 let drawer=page.getByRole('dialog',{name:new RegExp('^Viagem E2E-'+stamp+' · (Amanhã|Sábado)')});
 await expect(drawer.getByRole('link',{name:identifier,exact:true})).toBeVisible();
 await drawer.getByRole('checkbox',{name:'Selecionar esta página',exact:true}).check();
 await drawer.getByLabel('Justificativa').fill('Conferência coletiva dos documentos para homologação local');
 await drawer.getByRole('button',{name:'Registrar tratamento em meu nome'}).click();
 await expect(drawer.getByRole('cell',{name:'analysis',exact:true})).toBeVisible();
 await drawer.getByRole('button',{name:'Fechar janela',exact:true}).click();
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
 await page.getByRole('button',{name:'Usar tema escuro',exact:true}).click();
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.screenshot({path:'.local/control-tower-dark.png',fullPage:true});
 await page.getByRole('button',{name:'Usar tema claro',exact:true}).click();
 await page.goto('/operacional/relatorios');
 await page.getByRole('combobox',{name:'Relatório',exact:true}).selectOption('completed');
 const exportLink=page.getByRole('link',{name:'XLSX',exact:true});
 await expect(exportLink).toHaveAttribute('href',/\/api\/ssa\/reports\/completed\?/);
 const exported=await page.request.get((await exportLink.getAttribute('href'))!);
 expect(exported.ok()).toBeTruthy();
 expect(exported.headers()['content-type']).toContain('spreadsheetml');
});

test('torre SSA: responsável, evidência privada, sugestão de agendamento e retrato preservado',async({page})=>{
 const account=await (await page.request.get('/api/account')).json(),headers={'x-csrf-token':account.csrf};
 const identifier='COMPLETION-'+randomUUID().slice(0,8),cells=Array(65).fill('');
 Object.assign(cells,{2:'Salvador - SSA',4:identifier,5:'01',6:'RPS',20:'Salvador - SSA',29:'Em Transferência',30:'Feira de Santana - FEC',34:10,37:'Entrega Programada',60:'Agendar 26/11/2026 09:30'});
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
 await page.goto('/operacional/agendamentos?view=list');
 const suggestion=page.getByRole('row').filter({hasText:identifier});await suggestion.getByRole('button',{name:'Conferir e cadastrar'}).click();
 const dialog=page.getByRole('dialog');await expect(dialog.getByLabel('Situação',{exact:true})).toHaveValue('needed');
 await dialog.getByRole('button',{name:'Salvar',exact:true}).click();await expect(dialog).toBeHidden();
 await expect(page.getByRole('article').filter({hasText:identifier})).toBeVisible();
 await page.goto('/operacional/historico');await page.getByRole('button',{name:'Preservar retrato de agora'}).click();
 await expect(page.getByRole('cell',{name:identifier,exact:true})).toBeVisible();
 await page.goto('/operacional/configuracoes');
 await page.getByLabel('Pausa excessiva após (min)').fill('15');
 const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Política de notificações operacionais',exact:true})});
 await panel.getByRole('button',{name:'Salvar',exact:true}).click();
 await expect.poll(async()=>(await (await page.request.get('/api/ssa/settings/alerts')).json()).pauseMinutes).toBe(15);
});


test('quadro auditado e TV: trata documento, aplica duração e alterna oito painéis',async({page})=>{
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
 await expect(nav.getByRole('button')).toHaveCount(8);
 await expect(page.getByText('20 segundos por tela',{exact:true})).toBeVisible();
 await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();
 await expect(page.getByText('Rotação pausada',{exact:true})).toBeVisible();
 await nav.getByRole('button',{name:'Produtividade de hoje',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Produtividade de hoje',exact:true})).toBeVisible();
 await page.screenshot({path:'.local/painel-tv.png',fullPage:true});
});

test('cadastros do XLSM e pendências ficam disponíveis no portal após a confirmação', async ({ page }) => {
  const source = process.env.SSA_AGENDA_REFERENCE;
  test.skip(!source, 'Requer a planilha de referência de CT-es em armazém.');
  await page.goto('/operacional/calamo');
  await page.getByLabel('Cadastro de lojas (XLSX) ou Cli Agendados (XLSM)').setInputFiles(source!);
  await page.getByRole('button', { name: 'Conferir arquivo' }).click();
  const modal = page.getByRole('dialog');
  await expect(modal.getByText('144 pendências do relatório complementar')).toBeVisible();
  await expect(modal.getByText(/233 CNPJs de operações/)).toBeVisible();
  await expect(modal.getByText(/Linha 47 · placa fora do padrão/)).toBeVisible();
  await modal.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(modal).toHaveCount(0);
  await page.goto('/operacional/ocorrencias');
  await page.getByText('Pendências do último relatório complementar', { exact: true }).click();
  await page.getByLabel('Situação na fonte').selectOption('closed');
  await expect(page.getByText(/144 registros no filtro/)).toBeVisible();
  await page.getByLabel('Situação na fonte').selectOption('open');
  await expect(page.getByText(/0 registros no filtro/)).toBeVisible();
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
     trip:'2026/4794'+String(i).padStart(2,'0')+'-11',priority:'P2',line:'FEC → SSA',status:'Em transferência',statusKey:'transfer',volumes:9,docs:3,byDate:{[day]:{docs:3}},
   }));
   await route.fulfill({json:{tableItems,counts:{all:19,transfer:19}}});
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
 await expect(table.locator('tfoot .ops-row-sum')).toHaveText('57');
 await expect(table.locator('tfoot .ops-date-column').first()).toHaveText('57');
 await board.getByRole('searchbox').fill('479418');
 await expect(table.locator('tfoot .ops-row-sum')).toHaveText('3');
 await expect(table.locator('tbody tr')).toHaveCount(1);
 await board.getByRole('button',{name:/Ver detalhes/}).click();
 await expect(board.getByText('Carretas',{exact:true})).toBeVisible();
 await board.getByRole('button',{name:/Recolher detalhes/}).click();
 await board.getByRole('searchbox').fill('');
 await page.setViewportSize({width:390,height:844});
 await expect(board.locator('.ops-mobile-trip')).toHaveCount(19);
 await expect(board.locator('.ops-mobile-sum')).toContainText('57 docs.');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 const deadline=panel.getByLabel('Status do prazo original');
 const position=()=>deadline.evaluate(el=>{const r=el.getBoundingClientRect();return [r.left+scrollX,r.top+scrollY,r.width];});
 for(const width of [390,1440]){
   await page.setViewportSize({width,height:900});
   await deadline.scrollIntoViewIfNeeded();
   const initial=await position();
   for(const value of ['today','overdue','']){
     await deadline.selectOption(value);
     await expect(board.getByRole('status')).toHaveText('19 de 19 viagens');
     expect(await position()).toEqual(initial);
   }
 }
 await page.setViewportSize({width:390,height:844});
 await panel.screenshot({path:info.outputPath('viagens-celular.png')});
 await page.getByRole('button',{name:'Importar planilha',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Importar planilha'});
 await page.route('**/api/ssa/imports/upload',route=>route.fulfill({json:{id:'teste-modal'}}));
 await page.route('**/api/ssa/imports/teste-modal',route=>route.fulfill({json:{id:'teste-modal',filename:'consulta.csv',status:'PROCESSING',stats:{}}}));
 await dialog.getByLabel('Selecione a planilha').setInputFiles({name:'consulta.csv',mimeType:'text/csv',buffer:Buffer.from('Documento,Volumes\n123,4')});
 await expect(dialog.getByRole('heading',{name:'consulta.csv'})).toBeVisible();
 await expect(dialog.getByLabel('Processamento em andamento')).toBeVisible();
 await expect(page).toHaveURL(/operacional\/dashboard$/);
 await page.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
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
  const docks=page.locator('.ops-docks');
  await expect(docks).toBeAttached();
  await expect(docks).not.toHaveClass(/ops-revealed/);
  await docks.scrollIntoViewIfNeeded();
  await expect(docks).toHaveClass(/ops-revealed/);
  await expect(docks).toHaveCSS('animation-name','ops-section-entry');
  const shortcut=page.locator('.benner-summary a').first();
  await shortcut.hover();
  await expect(shortcut).not.toHaveCSS('box-shadow','none');
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(docks).toHaveCSS('animation-name','none');
});
test('detalhes de viagem com rota codificada se adaptam ao computador e ao celular', async ({page})=>{
 const trip='2026/479545-11';
 await page.route(/\/api\/ssa\/trips\/2026%2F479545-11\?/i,route=>route.fulfill({json:{
   trip:{status:'Em descarregamento',line:'FEC → SSA',priority:'P0',docs:26,volumes:1191},documents:{items:[],total:26,pageSize:30},
   events:[],appointments:[],tracking:[],treatments:[],sources:{Documentos:'Benner'},
 }}));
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
   const search=page.getByRole('search',{name:'Pesquisar documentos da viagem'});
   await search.getByRole('searchbox').fill('NF '+width);
   const requested=page.waitForRequest(req=>req.url().includes('/api/ssa/trips/')&&new URL(req.url()).searchParams.get('q')==='NF '+width);
   await search.getByRole('button',{name:'Pesquisar'}).click();
   await requested;
   await expect(page.locator('.trip-content > h2')).toHaveText('Documentos');
   if(width===1440)await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name:'Volumes',exact:true}).click();
   else await section.selectOption('Volumes');
   await expect(page.getByText('Volumes nos documentos encontrados')).toBeVisible();
   if(width===1440)await page.getByRole('navigation',{name:'Detalhes da viagem'}).getByRole('button',{name:'Visão geral',exact:true}).click();
   else await section.selectOption('Visão geral');
   if(width!==320)await page.locator('.trip-view').screenshot({path:'.local/responsive/viagem-detalhes-'+width+'.png'});
 }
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
