import { useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../api';
import { Button } from '../ui';
import { dayLabel, type Row } from './common';

const printCollator = new Intl.Collator('pt-BR', {numeric:true, sensitivity:'base'});
function comparePrintValues(left:string, right:string) {
  if (!left || !right) return Number(!left) - Number(!right);
  return printCollator.compare(left,right);
}

function orderedDocuments(rows:Row[], order:string):Row[] {
  const entries=rows.map(row=>{
    const invoices=String(row.invoice ?? '').split(',').map(value=>value.trim()).filter(Boolean).sort(printCollator.compare);
    return {row, invoices, invoice:invoices[0] ?? '', sender:String(row.sender ?? '').trim()};
  });
  entries.sort((a,b)=>{
    const byInvoice=comparePrintValues(a.invoice,b.invoice);
    const bySender=comparePrintValues(a.sender,b.sender);
    const primary=order==='sender' ? bySender || byInvoice : byInvoice || bySender;
    return primary || printCollator.compare(String(a.row.number ?? ''),String(b.row.number ?? ''));
  });
  return entries.map(({row,invoices})=>({...row,invoice:invoices.join(', ')}));
}

export function PrintDocuments({query,documentRow,title,disabled}:{query?:URLSearchParams; documentRow?:Row; title:string; disabled?:boolean}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [order,setOrder]=useState('invoice');
  async function print(){
    const popup=window.open('','_blank');
    if(!popup){setError('Permita abrir a janela de impressão neste site.');return;}
    popup.opener=null;
    const doc=popup.document;
    doc.title=title;
    doc.body.textContent='Preparando documentos para impressão…';
    setBusy(true);setError('');
    try{
      const rows:Row[]=documentRow?[documentRow]:[];
      if(!documentRow){
        const params=new URLSearchParams(query);
        params.set('pageSize','200');
        let total:number|undefined;
        const seen=new Set<string>();
        for(let page=1;total===undefined||rows.length<total;page++){
          if(popup.closed)return;
          params.set('page',String(page));
          const result=await api('/ssa/documents?'+params);
          if(total!==undefined&&result.total!==total)throw Error('A consulta mudou. Tente imprimir novamente.');
          total=Number(result.total);
          if(!Number.isSafeInteger(total)||total<0||(!result.items.length&&rows.length<total))throw Error('Não foi possível carregar a lista completa.');
          for(const row of result.items){
            if(seen.has(row.id))throw Error('A ordem dos documentos mudou. Tente imprimir novamente.');
            seen.add(row.id);rows.push(row);
          }
        }
      }
      if(popup.closed)return;
      if(!rows.length)throw Error('Nenhum documento para imprimir.');
      const style=doc.createElement('style');
      style.textContent='@page{size:landscape;margin:12mm}body{font:10pt Arial,sans-serif;color:#111}h1{font-size:15pt}table{border-collapse:collapse;width:100%}th,td{border:1px solid #aaa;padding:5px;text-align:left;overflow-wrap:anywhere}tr{break-inside:avoid}thead{display:table-header-group}';
      doc.head.append(style);doc.body.replaceChildren();
      const heading=doc.createElement('h1');heading.textContent=title;doc.body.append(heading);
      const count=doc.createElement('p');count.textContent=rows.length+' documento(s)';doc.body.append(count);
      const table=doc.createElement('table');doc.body.append(table);
      const header=table.createTHead().insertRow();
      for(const label of ['Documento','NF','Placa da carreta','Remetente','Destinatário','Cidade','Previsão','Volumes']){
        const th=doc.createElement('th');th.textContent=label;header.append(th);
      }
      const body=table.createTBody();
      for(const row of documentRow ? rows : orderedDocuments(rows,order)){
        const tr=body.insertRow();
        for(const value of [[row.type,row.number].filter(Boolean).join(' '),row.invoice,[...new Set([row.trailer1,row.trailer2].filter(Boolean))].join(' / ') || 'Não informada',row.sender,row.customer||row.recipient,row.city,row.due&&dayLabel(row.due),row.volumes]){
          tr.insertCell().textContent=value==null||value===''?'—':String(value);
        }
        if(row.appointmentNote){
          const note=doc.createElement('strong');
          note.textContent='Agendamento · '+row.appointmentNote;
          tr.cells[0].append(doc.createElement('br'),note);
        }
      }
      popup.focus();popup.print();
    }catch(cause){popup.close();setError(cause instanceof Error?cause.message:'Falha ao preparar impressão.');}
    finally{setBusy(false);}
  }
  return <>
    {!documentRow&&<label>Ordem de impressão <select value={order} disabled={busy} onChange={event=>setOrder(event.target.value)}>
      <option value="invoice">Número da NF (crescente)</option>
      <option value="sender">Remetente (A a Z)</option>
    </select></label>}
    <Button type="button" variant="ghost" disabled={disabled||busy} onClick={()=>void print()}><Printer size={15}/>{busy?'Preparando…':documentRow?'Imprimir documento':'Imprimir lista'}</Button>{error&&<span role="alert">{error}</span>}</>;
}
