import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
import {headers as importHeaders} from '../apps/api/src/ssa/import-reader';

// Synthetic values are confined to the isolated test server and intercepted responses.
function scenario(count=26){
 const now=new Date().toISOString(),day=now.slice(0,10);
 const fleet=Array.from({length:count},(_,i)=>({trip:'TESTE-TV-'+String(i+1).padStart(3,'0'),trailer1:'TST'+String(i+1).padStart(4,'0'),trailer2:i===0?'TST9999':null,line:'FEC → SSA',status:['Aguardando descarregamento','Em descarregamento','Em transferência'][i%3],statusKey:['waiting','unloading','transfer'][i%3],priority:'P2',docs:10,volumes:120,overdue:2,today:3,tomorrow:5,location:'BR-324 · Feira de Santana',distanceKm:80+i,eta:now,observedAt:now,gpsStale:false,reasons:['2 documentos vencidos','3 documentos vencem hoje','5 documentos vencem amanhã']}));
 const rows=fleet.map(r=>({label:r.trip,value:r.status}));
 const sections=[
   {id:'summary',title:'Resumo geral',rows:[{label:'Documentos em aberto',value:count*10}]},
   {id:'tower',title:'Torre de controle',rows},
   {id:'tracking',title:'Carretas em transferência',rows:fleet.filter(r=>r.statusKey==='transfer').map(r=>({label:r.trip,value:r.status}))},
   {id:'docks',title:'Docas e descargas',rows:fleet.filter(r=>r.statusKey!=='transfer').map(r=>({label:r.trip,value:'25%'}))},
   {id:'deadlines',title:'Vencimentos',rows:[{label:'Vencidos',value:count*2,unit:'documentos'},{label:'Vencem hoje',value:count*3,unit:'documentos'},{label:'Vencem amanhã',value:count*5,unit:'documentos'},{label:'Sem prazo',value:0,unit:'documentos'}]},
   {id:'appointments',title:'Agendamentos',rows:[{label:day,value:3}]},
   {id:'priorities',title:'Fila de prioridades',rows},
   {id:'productivity',title:'Produtividade de hoje',rows:[{label:'Descargas concluídas',value:4,unit:'carretas'},{label:'Volumes conferidos nas descargas concluídas',value:480,unit:'volumes'},{label:'Ritmo de descarga',value:120,unit:'volumes/h'},{label:'Tempo médio de descarga',value:60,unit:'min'},{label:'Tempo médio no pátio',value:20,unit:'min'},{label:'Conciliação integral na Benner hoje',value:1,unit:'viagens com todos os volumes conciliados'},{label:'Em descarregamento agora',value:7,unit:'viagens na torre'}]},
 ].map(s=>({...s,scope:'Cenário sintético de homologação · dados exclusivos de teste.'}));
 return {day,referenceAt:now,updatedAt:now,lastSync:now,stale:false,trackingStale:false,seconds:15,panelSeconds:{},includeDistributed:false,sections,fleet,arrivals:fleet.filter(r=>r.statusKey==='transfer'),priorities:fleet,unloads:fleet.filter(r=>r.statusKey!=='transfer').map((r,i)=>({trip:r.trip,trailer1:r.trailer1,dock:i%2?'Doca A':null,status:'Em descarga',expected:120,confirmed:30,remaining:90,unknown:0,transferred:0,progress:25,updatedAt:now,source:'Conferência registrada'})),metrics:[['trips','Total de viagens',count,'viagens'],['trip_waiting','Aguardando descarga',9,'viagens'],['trip_unloading','Em descarregamento',9,'viagens'],['trip_transfer','Em transferência',8,'viagens'],['open','Documentos em aberto',count*10,'documentos'],['overdue','Vencidos',count*2,'documentos'],['today','Vencem hoje',count*3,'documentos'],['tomorrow','Vencem amanhã',count*5,'documentos']].map(([key,label,value,unit])=>({key,label,value,unit})),charts:{stages:[{key:'waiting',label:'Aguardando descarregamento',value:9,color:'#FFB454'},{key:'unloading',label:'Em descarregamento',value:9,color:'#FF8500'},{key:'transfer',label:'Em transferência',value:8,color:'#34D399'}],deadlines:[{key:'overdue',label:'Vencidos',value:count*2,color:'#E60035'},{key:'today',label:'Hoje',value:count*3,color:'#E60035'},{key:'tomorrow',label:'Amanhã',value:count*5,color:'#E60035'},{key:'d2',label:'D+2',value:0,color:'#FF8500'}],history:[{day:'2026-11-24',documents:280,volumes:3000,overdue:20},{day:'2026-11-25',documents:270,volumes:2900,overdue:18},{day:'2026-11-26',documents:260,volumes:2800,overdue:16}],appointments:[{key:day,label:day,value:3,color:'#FF8500'}]}};
}
test.beforeEach(async({page})=>{
 const account=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT+'/account.json','utf8'));
 await page.goto('/');await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);await page.getByLabel('Senha',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Entrar no portal'}).click();
 await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
});
const panel=async(page:Page,title:string)=>{
 await page.mouse.move(4,4);
 const picker=page.getByLabel('Painel em exibição');
 if(await picker.isVisible())await picker.selectOption({label:title});
 else await page.getByRole('navigation',{name:'Painéis de TV'}).getByRole('button',{name:title,exact:true}).click();
 await expect(page.getByRole('heading',{name:title,exact:true})).toBeVisible();
};

test('Tela de TV abre direto no cabeçalho do desktop e do celular', async ({page}) => {
 for (const width of [1440, 360]) {
   await page.setViewportSize({width, height: 800});
   await page.goto('/operacional/dashboard');
   const shortcut = page.getByRole('link', {name: 'Tela de TV', exact: true});
   await expect(shortcut).toBeInViewport();
   await shortcut.click();
   await expect(page).toHaveURL(/\/operacional\/tv$/);
   await expect(page.locator('.operational-tv')).toBeVisible();
 }
});

test('TV usa todas as viagens reais importadas e mantém os totais do dashboard',async({page})=>{
 const account=await(await page.request.get('/api/account')).json(),headers={'x-csrf-token':account.csrf};
 const before=await(await page.request.get('/api/ssa/dashboard')).json(),previousDocs=before.metrics.find((m:any)=>m.key==='open').value,previousVolumes=before.metrics.find((m:any)=>m.key==='volumes').value;
 const rows=Array.from({length:18},(_,i)=>{const cells=Array(65).fill('');Object.assign(cells,{2:'SSA',4:'TV-REAL-'+i,5:'1',6:'RPS',20:'SSA',23:new Date().toISOString().slice(0,10),29:'Aguardando Descarregamento',30:'SSA',34:i+1,53:'TV-REAL-'+i,54:'TST1A23',55:'Pessoa não exposta na TV',57:'FEC - SSA'});return cells;});
 const csv=[importHeaders,...rows].map(r=>r.map(v=>'"'+String(v).replaceAll('"','""')+'"').join(';')).join('\r\n');
 const response=await page.request.post('/api/ssa/imports/preview',{headers,multipart:{mode:'incremental',referenceAt:new Date().toISOString(),file:{name:'tv-teste.csv',mimeType:'text/csv',buffer:Buffer.from(csv)}}});expect(response.ok(),await response.text()).toBe(true);
 const batch=await response.json();await expect.poll(async()=>(await(await page.request.get('/api/ssa/imports/'+batch.id)).json()).status).toBe('PREVIEW');
 expect((await page.request.post('/api/ssa/imports/'+batch.id+'/publish',{headers,data:{}})).ok()).toBe(true);
 const tv=await(await page.request.get('/api/ssa/tv')).json(),dashboard=await(await page.request.get('/api/ssa/dashboard')).json();
 const importedTrips=rows.map(row=>row[53]);
 const fleetTrips=tv.fleet.map((row:{trip:string})=>row.trip);
 expect(fleetTrips).toEqual(expect.arrayContaining(importedTrips));
 expect(fleetTrips).toHaveLength(before.fleet.tableItems.length+importedTrips.length);
 expect(fleetTrips.sort()).toEqual(dashboard.fleet.tableItems.map((r:any)=>r.trip).sort());
 expect(tv.metrics.find((m:any)=>m.key==='open').value).toBe(previousDocs+18);expect(dashboard.metrics.find((m:any)=>m.key==='volumes').value).toBe(previousVolumes+171);
 expect(JSON.stringify(tv)).not.toContain('Pessoa não exposta na TV');
 await page.goto('/operacional/tv');await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();await panel(page,'Torre de controle');
 const seen=new Set<string>();for(let i=0;i<10;i++){const table=page.getByRole('table',{name:'Viagens da operação'});for(const text of await table.locator('tbody tr td:first-child').allTextContents())seen.add(text.replace('A definir','').trim());const last=await page.getByRole('main').getByText(/Página \d+ de \d+/).textContent();const numbers=last!.match(/\d+/g)!;if(numbers[0]===numbers[1])break;await page.getByRole('button',{name:'Próximo painel',exact:true}).click();}
 expect([...seen]).toEqual(expect.arrayContaining(importedTrips));
 await page.goto('/operacional/configuracoes');const config=page.locator('.tv-settings');await config.getByLabel('Duração de Resumo geral',{exact:true}).fill('25');await config.getByRole('button',{name:'Descer Resumo geral',exact:true}).click();await config.getByRole('button',{name:'Salvar configuração da TV',exact:true}).click();
 await expect.poll(async()=>(await(await page.request.get('/api/ssa/tv')).json()).panelSeconds.summary).toBe(25);
 expect((await(await page.request.get('/api/ssa/tv')).json()).sections[0].id).toBe('tower');
 expect((await page.request.patch('/api/ssa/settings',{headers,data:{tvPanels:['summary','tower','tracking','docks','deadlines','appointments','priorities','productivity'],tvPanelSeconds:{}}})).ok()).toBe(true);
});

test('gráficos, descargas e oito painéis se adaptam de notebook até 4K',async({page})=>{
 test.setTimeout(90000);const data=scenario();await page.route('**/api/ssa/tv',route=>route.fulfill({json:data}));
 await page.goto('/operacional/tv');await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();
 for(const [width,height] of [[1366,768],[1920,1080],[2560,1440],[3440,1440],[3840,2160]]){
   await page.setViewportSize({width,height});
   for(const s of data.sections){await panel(page,s.title);const box=await page.locator('.tv-panel-body').evaluate(el=>({client:el.clientHeight,scroll:el.scrollHeight,width:el.clientWidth,scrollWidth:el.scrollWidth}));expect(box.scroll,`${width} ${s.id}: altura`).toBeLessThanOrEqual(box.client+2);expect(box.scrollWidth,`${width} ${s.id}: largura`).toBeLessThanOrEqual(box.width+2);expect(await page.locator('.operational-tv').evaluate(el=>el.scrollHeight-el.clientHeight)).toBeLessThanOrEqual(2);if(width===1920&&['summary','tracking','docks'].includes(s.id))await page.screenshot({path:'.local/tv-homologacao-'+s.id+'.png'});}
 }
 await panel(page,'Resumo geral');await expect(page.getByRole('img',{name:/Aguardando descarregamento: 9/})).toBeVisible();await expect(page.locator('.tv-bar-fill').first()).toHaveCSS('animation-name','none');
 for(const [width,height] of [[820,1180],[390,844]]){await page.setViewportSize({width,height});await panel(page,'Resumo geral');expect(await page.locator('.operational-tv').evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(2);}
});

test('rótulos dos históricos ficam dentro do gráfico e separados em cada resolução',async({page})=>{
 const data=scenario();
 data.charts.history=Array.from({length:13},(_,i)=>({
   day:'2026-11-'+String(15+i).padStart(2,'0'),documents:26252-i*125,volumes:1250020+i,overdue:15,
 }));
 await page.route('**/api/ssa/tv',route=>route.fulfill({json:data}));
 await page.goto('/operacional/tv');
 await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();
 for(const [width,height] of [[390,844],[820,1180],[1366,768],[1920,1080],[3840,2160]]){
   await page.setViewportSize({width,height});
   for(const title of ['Resumo geral','Produtividade de hoje']){
     await panel(page,title);
     await expect.poll(()=>page.locator('.tv-trend > svg').evaluate(svg=>{
       const plot=svg.getBoundingClientRect();
       const labels=Array.from(svg.querySelectorAll('text'),label=>label.getBoundingClientRect());
       return labels.length>=4 && labels.every((a,i)=>a.width>0 && a.left>=plot.left-1 && a.right<=plot.right+1 &&
         a.top>=plot.top-1 && a.bottom<=plot.bottom+1 &&
         labels.slice(i+1).every(b=>a.right<=b.left||b.right<=a.left||a.bottom<=b.top||b.bottom<=a.top));
     }),{message:title+' em '+width+' × '+height}).toBe(true);
   }
 }
});

test('rotação percorre páginas; atualização e falha preservam a tela e os dados',async({page})=>{
 await page.clock.install();const data=scenario();data.seconds=5;let failed=false;
 await page.route('**/api/ssa/tv',route=>failed?route.fulfill({status:503,json:{message:'Falha de teste'}}):route.fulfill({json:data}));
 await page.setViewportSize({width:1366,height:768});await page.goto('/operacional/tv');await panel(page,'Torre de controle');
 await expect(page.getByText('Página 1 de',{exact:false})).toBeVisible();await page.clock.fastForward(5100);await expect(page.getByText('Página 2 de',{exact:false})).toBeVisible();
 await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();const current=await page.locator('.tv-rotation-info strong').textContent();
 failed=true;await page.clock.fastForward(40000);await expect(page.getByText(/Reconectando.*últimos dados preservados/)).toBeVisible();await expect(page.getByRole('heading',{name:'Torre de controle',exact:true})).toBeVisible();await expect(page.locator('.tv-rotation-info strong')).toHaveText(current!);await expect(page.getByRole('table',{name:'Viagens da operação'})).toBeVisible();
 failed=false;await page.clock.fastForward(31000);await expect(page.getByText(/Reconectando.*últimos dados preservados/)).toHaveCount(0);
 await panel(page,'Docas e descargas');await expect(page.getByRole('progressbar').first()).toHaveAttribute('aria-valuenow','25');
});

test('anima gráficos e respeita a preferência por movimento reduzido',async({page})=>{
 const data=scenario();await page.route('**/api/ssa/tv',route=>route.fulfill({json:data}));await page.emulateMedia({reducedMotion:'no-preference'});
 await page.goto('/operacional/tv');await page.getByRole('button',{name:'Pausar rotação',exact:true}).click();
 await expect(page.locator('.tv-bar-fill').first()).toHaveCSS('animation-name','tv-bar');await expect(page.locator('.tv-trend-line').first()).toHaveCSS('animation-name','tv-line');
 await page.emulateMedia({reducedMotion:'reduce'});await expect(page.locator('.tv-bar-fill').first()).toHaveCSS('animation-name','none');
});
