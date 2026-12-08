import {test as base,expect,type Locator,type Page} from '@playwright/test';
export const test=base.extend<{dialogReview:void}>({dialogReview:[async({page},use,testInfo)=>{
 await page.addInitScript(()=>{
  const checks=new Map<string,unknown>();Object.assign(window,{dialogReview:checks});
  let pending=false;
  const inspect=()=>{pending=false;for(const el of document.querySelectorAll<HTMLElement>('[role="dialog"]')){
   if(!el.offsetWidth||el.closest('[data-closing=true]'))continue;
   const b=el.getBoundingClientRect(),body=el.querySelector<HTMLElement>('.modal-body');
   const name=el.getAttribute('aria-label')||'Diálogo';
   checks.set(name+' @ '+innerWidth,{name,width:innerWidth,outside:b.left< -1||b.right>innerWidth+1||b.top< -1||b.bottom>innerHeight+1,overflow:body?body.scrollWidth-body.clientWidth:0});
  }};
  new MutationObserver(()=>{if(!pending){pending=true;setTimeout(inspect,350);}}).observe(document,{subtree:true,childList:true,attributes:true});
 });
 await use();
 const checks=await page.evaluate(()=>Array.from(((window as any).dialogReview||new Map()).values())).catch(()=>[]);
 await testInfo.attach('dialog-layout.json',{body:JSON.stringify(checks,null,2),contentType:'application/json'});
 expect(checks.filter((c:any)=>c.outside||c.overflow>1),'Diálogos fora da tela ou com conteúdo cortado').toEqual([]);
},{auto:true}]});
export {expect};
export async function inspectDialog(page:Page,dialog:Locator,label:string){
 const originalViewport=page.viewportSize();
 const originalTheme=await page.locator('html').getAttribute('data-theme');
 for(const close of await page.getByRole('button',{name:'Fechar notificação',exact:true}).all())await close.click();
 for(const [width,height] of [[320,740],[390,844],[1440,1000]]){
  await page.setViewportSize({width,height});await expect(dialog).toBeVisible();
  const geometry=await dialog.evaluate(el=>{const r=el.getBoundingClientRect(),body=el.querySelector('.modal-body')!;return {outside:r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1,overflow:body.scrollWidth-body.clientWidth};});
  expect(geometry).toEqual({outside:false,overflow:0});
  await dialog.screenshot({path:test.info().outputPath(label+'-'+width+'.png')});
  if(width===390){
   await page.evaluate(()=>document.documentElement.dataset.theme='dark');
   await dialog.screenshot({path:test.info().outputPath(label+'-dark.png')});
   await page.evaluate(theme=>document.documentElement.dataset.theme=theme||'light',originalTheme);
  }
 }
 if(originalViewport)await page.setViewportSize(originalViewport);
}
