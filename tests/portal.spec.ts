import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { headers as logisticsHeaders } from '../apps/api/src/ssa/import-reader';
const stamp = Date.now().toString(36).toUpperCase();

test('relação operacional: datas, totais, personalização salva, painel e exportação',async({page})=>{
 const account=await(await page.request.get('/api/account')).json(),csrf={'x-csrf-token':account.csrf};
 const tomorrow=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bahia',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(Date.now()+86400000));
 const rows=['Em Transferência','Aguardando Descarregamento'].map((status,i)=>{const cells=Array(65).fill('');Object.assign(cells,{2:'SSA',4:'REL-'+stamp+i,5:'1',6:'RPS',20:'SSA',23:tomorrow,29:status,30:'SSA',34:7+i,53:'REL-'+stamp+'-'+i,54:'TST1A23',55:'Motorista teste',57:'FEC - SSA'});return cells;});
 const csv=[logisticsHeaders,...rows].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const uploaded=await page.request.post('/api/ssa/imports/preview',{headers:csrf,multipart:{mode:'incremental',referenceAt:new Date(Date.now()-60000).toISOString(),file:{name:'relacao.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});expect(uploaded.ok()).toBe(true);const batch=await uploaded.json();
 await expect.poll(async()=>{const status=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();return ['PREVIEW','FAILED'].includes(status.status)?status.status:'PROCESSING';}).toMatch(/PREVIEW|FAILED/);const importState=await(await page.request.get('/api/ssa/imports/'+batch.id)).json();expect(importState.status,JSON.stringify(importState)).toBe('PREVIEW');expect((await page.request.post('/api/ssa/imports/'+batch.id+'/publish',{headers:csrf,data:{}})).ok()).toBe(true);
 await page.goto('/operacional/torre?q=REL-'+stamp);
 await expect(page.getByRole('row',{name:'Total geral da consulta',exact:true})).toContainText('2');
 await expect(page.getByRole('row',{name:'Total desta página'})).toContainText('2');
 const matrix=page.getByRole('tabpanel',{name:'Resumo'});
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
 await page.getByRole('button',{name:'Mostrar linhas da página'}).click();
 await expect(page.getByRole('region',{name:'Tabela operacional'})).toHaveCSS('max-height','none');
 await page.getByRole('button',{name:'Limitar altura'}).click();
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
 await mobileRecords.first().locator(':scope > summary').click();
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
  const port=Number(process.env.E2E_PORT||3100);
  const account = JSON.parse(fs.readFileSync(port===3100?'.local/e2e-account.json':`.local/e2e-account-${port}.json`, 'utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha', { exact: true }).fill(account.password);
  await page.getByRole('button', { name: 'Entrar no portal' }).click();
  await expect(page.getByRole('heading', { name: 'Central de Inteligência Operacional' })).toBeVisible();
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
  await expect(page.getByRole('heading', { name: 'Central de Inteligência Operacional' })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBeTruthy();
  await page.getByRole('button', { name: 'Abrir menu' }).click();
  await page.getByRole('navigation',{name:'Menu principal'}).getByRole('link',{name:'Gestão de Paletes'}).click();
  await page.getByRole('navigation',{name:'Abas de Gestão de Paletes'}).getByRole('link',{name:'Viagens e devoluções',exact:true}).click();
  await expect(page.getByRole('heading', { name: 'Gestão de paletes',exact:true })).toBeVisible();
  await page.screenshot({ path: '.local/mobile.png', fullPage: true });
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
 await page.getByRole('button',{name:'Importar e atualizar',exact:true}).click();
 await expect(page.getByText(/Base atualizada:/)).toBeVisible({timeout:15000});
 await expect(page.getByRole('button',{name:'Recuperar versão anterior'})).toBeVisible();
 await page.goto('/operacional/documentos?q='+identifier);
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
 let drawer=page.getByRole('dialog',{name:new RegExp('^Viagem E2E-'+stamp+' · Amanhã')});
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
