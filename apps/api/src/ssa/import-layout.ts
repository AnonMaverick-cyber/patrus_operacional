import {ensure} from '../validation';
export const normalizeHeader=(s:unknown)=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toUpperCase();
export function logisticsLayout(source:unknown[],headers:string[],columns:string[]){
 const labels=source.map(normalizeHeader),map=new Map<string,number>(),used=new Set<number>();
 const assign=(key:string,index:number)=>{if(index>=0){map.set(key,index);used.add(index);}};
 for(let i=0;i<headers.length;i++){
  const key=columns[i];if(['J','M','O','Q','AY','BD'].includes(key))continue;
  let matches=labels.map((v,j)=>v===normalizeHeader(headers[i])?j:-1).filter(j=>j>=0);
  if(key==='A'&&!matches.length&&labels[0]==='PRAZO'&&labels[9]==='C')matches=[9];
  if(key==='AK'&&!matches.length)matches=labels.map((v,j)=>v==='DATA EMISSAO NF'?j:-1).filter(j=>j>=0);
  ensure(matches.length<=1,'Estrutura ambígua: cabeçalho repetido '+headers[i]+'.');
  if(matches.length)assign(key,matches[0]);
 }
 const anchors=[['I','J'],['L','M'],['N','O'],['P','Q']];
 for(const [anchor,key] of anchors){const pos=map.get(anchor);if(pos!==undefined&&/^CGC\/CPF\d*$/.test(labels[pos+1]||''))assign(key,pos+1);}
 const drivers=labels.map((v,j)=>/^MOTORISTA\d*$/.test(v)?j:-1).filter(j=>j>=0);
 const trip=map.get('AW'),plate=map.get('AX');
 const originDriver=drivers.find(j=>trip!==undefined&&j>trip&&j<=(plate??trip)+2);
 if(originDriver!==undefined)assign('AY',originDriver);
 const tractor=map.get('BC'),current=drivers.filter(j=>j!==originDriver).sort((a,b)=>Math.abs(a-(tractor??a))-Math.abs(b-(tractor??b)));
 if(tractor!==undefined&&current.length===1)assign('BD',current[0]);
 ensure(drivers.length<=2,'Estrutura ambígua: mais de dois campos Motorista.');
 ensure(drivers.every(j=>used.has(j))&&labels.every((v,j)=>!/^CGC\/CPF\d*$/.test(v)||used.has(j)),'Não foi possível associar CGC/CPF ou Motorista ao seu contexto. Preserve os campos fiscais ao lado do cliente correspondente e os motoristas no contexto de cada viagem.');
 const required=['C','E','F','G','U','AD','AI'];
 const missingRequired=required.filter(c=>!map.has(c));
 ensure(!missingRequired.length,'Estrutura logística não reconhecida. Campos obrigatórios ausentes: '+missingRequired.map(c=>headers[columns.indexOf(c)]).join(', ')+'.');
 const present=columns.filter(c=>map.has(c)),missing=columns.filter(c=>!map.has(c));
 return {map,present,missing:missing.map(c=>({column:c,label:headers[columns.indexOf(c)]})),extra:source.map((label,index)=>({label:String(label??''),index})).filter(c=>c.label&&!used.has(c.index))};
}
