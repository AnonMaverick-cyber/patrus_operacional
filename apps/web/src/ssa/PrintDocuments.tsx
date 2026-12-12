import { useState } from 'react';
import { Printer } from 'lucide-react';
import { api } from '../api';
import { Button } from '../ui';
import { dayLabel, type Row } from './common';

const printCollator = new Intl.Collator('pt-BR', {numeric:true, sensitivity:'base'});
function printedAppointment(note:string):string {
  return /entrega\s+programada/i.test(note) ? 'Entrega programada' : 'Agendamento';
}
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

export function PrintDocuments({query,documentRow,selectedRows,title,disabled}:{query?:URLSearchParams; documentRow?:Row; selectedRows?:Row[]; title:string; disabled?:boolean}) {
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [order,setOrder]=useState('invoice');
  async function print(selection?:Row[]){
    const popup=window.open('','_blank');
    if(!popup){setError('Permita abrir a janela de impressão neste site.');return;}
    popup.opener=null;
    const doc=popup.document;
    doc.title=title;
    doc.body.textContent='Preparando documentos para impressão…';
    setBusy(true);setError('');
    try{
      const rows:Row[]=documentRow?[documentRow]:selection??[];
      if(!documentRow && !selection){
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
      style.textContent=`
        @page { size:${documentRow?'portrait':'landscape'}; margin:14mm }
        body { margin:0; color:#172333; font:10pt/1.4 Arial,sans-serif }
        h1 { font-size:18pt; margin:0 0 10pt; padding-bottom:6pt; border-bottom:2pt solid }
        dl { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); margin:10pt 0; border-top:1px solid #aaa }
        dl div { padding:7pt 9pt; border-bottom:1px solid #aaa; break-inside:avoid }
        dt { color:#444; font-size:9pt }
        dd { margin:2pt 0 0; font-weight:600; overflow-wrap:break-word }
        .appointment { display:block; margin:7pt 0; padding:5pt 8pt; border-left:3pt solid }
        table { width:100%; border-collapse:collapse }
        th,td { padding:4pt; border:1px solid #aaa; text-align:left; vertical-align:top }
        th,td:nth-child(7),td:last-child { white-space:nowrap }
        tr { break-inside:avoid } thead { display:table-header-group }
      `;
      doc.head.append(style);doc.body.replaceChildren();
      const heading=doc.createElement('h1');heading.textContent=title;doc.body.append(heading);
      const labels=['Documento','NF','Placa da carreta','Remetente','Destinatário','Cidade','Previsão','Volumes'];
      const values=(row:Row)=>[[row.type,row.number].filter(Boolean).join(' '),row.invoice,[...new Set([row.trailer1,row.trailer2].filter(Boolean))].join(' / ') || 'Não informada',row.sender,row.customer||row.recipient,row.city,row.due&&dayLabel(row.due),row.volumes].map(value=>value==null||value===''?'—':String(value));
      if(documentRow){
        if(documentRow.appointmentNote){
          const note=doc.createElement('strong');
          note.className='appointment';note.textContent=printedAppointment(documentRow.appointmentNote);doc.body.append(note);
        }
        const fields=doc.createElement('dl'),data=values(documentRow);
        for(const index of [1,2,3,4,5,6,7]){
          const field=doc.createElement('div'),label=doc.createElement('dt'),value=doc.createElement('dd');
          label.textContent=labels[index];value.textContent=data[index];
          field.append(label,value);fields.append(field);
        }
        doc.body.append(fields);popup.focus();popup.print();return;
      }
      const count=doc.createElement('p');count.textContent=rows.length+(rows.length===1?' documento':' documentos');doc.body.append(count);
      const table=doc.createElement('table');doc.body.append(table);
      const header=table.createTHead().insertRow();
      for(const label of labels){
        const th=doc.createElement('th');th.textContent=label;header.append(th);
      }
      const body=table.createTBody();
      for(const row of orderedDocuments(rows,order)){
        const tr=body.insertRow();
        for(const value of values(row)){
          tr.insertCell().textContent=value;
        }
        if(row.appointmentNote){
          const note=doc.createElement('strong');
          note.textContent=printedAppointment(row.appointmentNote);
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
    <Button type="button" variant="ghost" disabled={disabled||busy} onClick={()=>void print()}><Printer size={15}/>{busy?'Preparando…':documentRow?'Imprimir documento':selectedRows?'Imprimir todos':'Imprimir lista'}</Button>
    {selectedRows&&<Button type="button" variant="secondary" disabled={busy||!selectedRows.length} onClick={()=>void print(selectedRows)}><Printer size={15}/>Imprimir selecionados ({selectedRows.length})</Button>}
    {error&&<span role="alert">{error}</span>}</>;
}
