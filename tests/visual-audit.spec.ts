import {test,expect,type Page} from '@playwright/test';
import fs from 'node:fs';
import {gzipSync} from 'node:zlib';
import {portalModules} from '../apps/web/src/portal-modules';

const output='.local/ui-audit/'+(process.env.UI_AUDIT_RUN||'after');
const widths=[[320,568],[360,800],[390,844],[768,1024],[1024,768],[1366,768],[1440,900],[1920,1080],[2560,1440],[3840,2160]] as const;
const allScreens=process.env.UI_AUDIT_ALL==='true';
const fullWidths=(process.env.UI_AUDIT_FULL_WIDTHS||'390,1024,1440').split(',').map(Number);
const menuPages=[...new Set(portalModules.flatMap(module=>module.sections.flatMap(section=>section.pages.map(([path])=>path))).concat('/search','/operacional/transferencias?direction=outbound'))];
const samples=['/','/operacional/torre','/operacional/agendamentos','/operacional/nao-embarcados','/operacional/distribuicao','/settings','/users'];
const axePath='node_modules/axe-core/axe.min.js';
test.use({bypassCSP:true});

async function login(page:Page){
 const account=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT + '/account.json','utf8'));
 await page.goto('/');
 await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
 await page.getByLabel('Senha',{exact:true}).fill(account.password);
 await page.getByRole('button',{name:'Entrar no portal'}).click();
 await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
}

test('auditoria visual do portal por rota, largura e tema',async({page})=>{
 test.setTimeout(allScreens?900000:180000);
 fs.mkdirSync(output,{recursive:true});
 const consoleErrors=new Set<string>(),apiFailures=new Set<string>(),overflows:string[]=[];
 const accessibility:Record<string,unknown>={};
 page.on('pageerror',error=>consoleErrors.add(error.message));
 page.on('response',response=>{
  const path=new URL(response.url()).pathname;
  if(path.startsWith('/api/')&&response.status()>=400&&!(response.status()===401&&path==='/api/account'))
   apiFailures.add(response.status()+' '+path);
 });
 await page.addInitScript(()=>{
  const metrics={lcp:0,cls:0,events:[] as number[],shifts:[] as unknown[]};
  Object.assign(window,{auditMetrics:metrics});
  try{new PerformanceObserver(list=>{metrics.lcp=list.getEntries().at(-1)?.startTime||0;}).observe({type:'largest-contentful-paint',buffered:true});}catch{}
  try{new PerformanceObserver(list=>{
   for(const entry of list.getEntries() as (PerformanceEntry & {hadRecentInput:boolean;value:number;sources?:{node?:Element;previousRect:DOMRectReadOnly;currentRect:DOMRectReadOnly}[]})[]){
    if(entry.hadRecentInput)continue;
    metrics.cls+=entry.value;
    if(entry.value>.01)metrics.shifts.push({time:entry.startTime,value:entry.value,nodes:entry.sources?.map(s=>({class:s.node?.className,previous:s.previousRect.y,current:s.currentRect.y}))});
   }
  }).observe({type:'layout-shift',buffered:true});}catch{}
  try{new PerformanceObserver(list=>{for(const event of list.getEntries())metrics.events.push(event.duration);}).observe({type:'event',buffered:true,durationThreshold:16} as PerformanceObserverInit);}catch{}
 });
 const audit=async(path:string,width:number,height:number,theme='light')=>{
  await page.evaluate(async target=>{
   window.history.pushState({},'',target);
   window.dispatchEvent(new PopStateEvent('popstate'));
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },path);
  if(path==='/operacional/tv')await expect(page.locator('main .operational-tv, main h1, main h2').first()).toBeVisible();
  else await expect(page.locator('main h1').first(),path+' em '+width+' px').toBeVisible();
  if(allScreens)await expect(page.locator('main .skeleton-group:visible').first(),path).toBeHidden();
  await page.evaluate(()=>document.fonts.ready);
  const metrics=await page.evaluate(()=>{
   const root=document.documentElement,main=document.querySelector('main')!;
   const entries=performance.getEntriesByType('resource') as PerformanceResourceTiming[];
   const overflow=Math.max(root.scrollWidth-innerWidth,main.scrollWidth-main.clientWidth);
   const bounds=main.getBoundingClientRect();
   const outside=overflow>1?[...main.querySelectorAll<HTMLElement>('*')].filter(el=>el instanceof HTMLElement&&el.getBoundingClientRect().right>bounds.right+1&&!el.closest('.table-scroll,.op-table-scroll,.module-tabs')).slice(0,8).map(el=>el.parentElement?.className+' > '+el.tagName+'.'+el.className):[];
   return {overflow,outside,
    jsAssets:entries.map(entry=>new URL(entry.name).pathname).filter(name=>/^\/assets\/[^/]+\.js$/.test(name)),
    ...((window as Window & {auditMetrics?:{lcp:number;cls:number;events:number[]}}).auditMetrics)};
  });
  const {jsAssets,...result}=metrics;
  const assetRoot=process.env.PATRUS_TEST_ROOT + '/web';
  const gzipBytes=[...new Set(jsAssets)].reduce((n,asset)=>{
   const file=assetRoot+asset;
   return n+(fs.existsSync(file)?gzipSync(fs.readFileSync(file)).length:0);
  },0);
  if(metrics.overflow>1)overflows.push(theme+' '+width+'×'+height+' '+path+' '+metrics.overflow+'px '+metrics.outside.join(', '));
  return {...result,jsResponses:jsAssets.length,gzipBytes};
 };
 const auditAccessibility=async(name:string)=>{
  await expect(page.locator('main .skeleton-group:visible').first(),name).toBeHidden();
  if(!await page.evaluate(()=>Boolean((window as any).axe)))await page.addScriptTag({path:axePath});
  accessibility[name]=await page.evaluate(async()=>{
   const result=await (window as any).axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
   return result.violations.map((item:any)=>({id:item.id,impact:item.impact,nodes:item.nodes.map((node:any)=>({target:node.target,summary:node.failureSummary}))}));
  });
 };
 await page.setViewportSize({width:1440,height:900});
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Entrar no portal'})).toBeVisible();
 await page.screenshot({path:output+'/login-1440.png',fullPage:true});
 await auditAccessibility('login-1440');
 await page.emulateMedia({colorScheme:'dark'});
 await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
 await page.setViewportSize({width:390,height:844});
 await auditAccessibility('login-dark-390');
 await page.screenshot({path:output+'/login-dark-390.png',fullPage:true});
 await page.emulateMedia({colorScheme:'light'});
 await page.setViewportSize({width:1440,height:900});
 await login(page);
 const pages=[...menuPages];
 for(const [resource,key,route] of [['documents','id','documentos'],['trips','trip','viagens']] as const){
   const response=await page.request.get('/api/ssa/'+resource+'?pageSize=1');
   expect(response.ok()).toBeTruthy();
   const entry=(await response.json()).items[0];
   if(entry)pages.push('/operacional/'+route+'/'+encodeURIComponent(entry[key]));
 }
 const lab:Record<string,unknown>={};
 for(const [width,height] of widths.filter(([width])=>fullWidths.includes(width))){
  await page.setViewportSize({width,height});
  for(const path of pages){
   const report=await audit(path,width,height);
   if(samples.includes(path)&&(width===390||width===1440)){
    const name=(path==='/'?'dashboard':path.slice(1).replace(/[^a-z0-9-]+/gi,'-'))+'-'+width;
    await page.screenshot({path:output+'/'+name+'.png',fullPage:true});
    lab[name]=report;
    if(!allScreens&&width===1440)await auditAccessibility(name);
   }
   if(allScreens&&(width===390||width===1440)){
    await auditAccessibility(path+'-light-'+width);
    if(!samples.includes(path))await page.screenshot({path:output+'/'+path.slice(1).replace(/[^a-z0-9-]+/gi,'-')+'-'+width+'.png'});
   }
  }
 }
 const cold:Record<string,unknown>={};
 if(fullWidths.includes(1440)){
  await page.setViewportSize({width:1440,height:900});
  await audit('/',1440,900);
  await page.locator('.ops-shell-tools > summary').click();
  await page.locator('.header').getByRole('button',{name:'Usar tema escuro',exact:true}).click();
  await page.locator('.ops-shell-tools > summary').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect.poll(async()=>(await (await page.request.get('/api/account')).json()).user.preferences.theme).toBe('dark');
  for(const path of allScreens?pages:samples){
   const report=await audit(path,1440,900,'dark');
   const name=(path==='/'?'dashboard':path.slice(1).replace(/[^a-z0-9-]+/gi,'-'))+'-dark';
   if(samples.includes(path))await page.screenshot({path:output+'/'+name+'.png',fullPage:true});
   lab[name]=report;
   await auditAccessibility(name);
  }
  {
   await page.setViewportSize({width:390,height:844});
   for(const path of allScreens?pages:samples){
    await audit(path,390,844,'dark');
    await auditAccessibility(path+'-dark-390');
   }
   await page.setViewportSize({width:1440,height:900});
  }
  for(const path of ['/','/operacional/torre','/operacional/documentos']){
   const runs=[];
   for(let i=0;i<3;i++){
    await page.goto(path,{waitUntil:'load'});
    await expect(page.locator('main h1').first()).toBeVisible();
    await page.waitForFunction(()=>Boolean((window as any).auditMetrics?.lcp));
    runs.push(await audit(path,1440,900,'dark'));
   }
   cold[path]=runs;
  }
 }
 const result={routes:pages,fullWidths,overflows,consoleErrors:[...consoleErrors],apiFailures:[...apiFailures],lab,cold,accessibility};
 fs.writeFileSync(output+'/results.json',JSON.stringify(result,null,2));
 if(process.env.UI_AUDIT_RUN!=='before'){
  expect(result.consoleErrors).toEqual([]);
  expect(result.apiFailures).toEqual([]);
  expect(overflows).toEqual([]);
  for(const [screen,violations] of Object.entries(accessibility)) expect(violations,screen).toEqual([]);
 }
});
