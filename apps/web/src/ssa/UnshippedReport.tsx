import type {ReactNode} from 'react';
import {number} from '../api';
import {display,type Col,type Row} from './common';
import {UnshippedAge} from './UnshippedAge';

const currency=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});

export function unshippedValue(value:string|null|undefined){
  return value==null?'—':currency.format(Number(value));
}

export function unshippedReportColumns(showFiscal:boolean,open:(row:Row)=>void):Col[]{
  return [
    ['Nº CT-e / RPS',row=><div className="ne-report-document">
      <button type="button" className="text-button unshipped-document-link" onClick={()=>open(row)}>{display(row.number)}</button>
      {row.series&&<small>Série {row.series}</small>}
    </div>,'ne-report-number ne-report-id'],
    ...(showFiscal?[['Nota fiscal','invoice_numbers','ne-report-number'] as Col]:[]),
    ['Tipo de documento','type','ne-report-type'],
    ['Dias em aberto',row=><UnshippedAge days={row.emission_days} compact/>,'ne-report-age'],
    ...(showFiscal?[
      ['Remetente','sender_name','ne-report-party'] as Col,
      ['Destinatário','recipient_name','ne-report-party'] as Col,
    ]:[]),
    ['Filial destino','destination','ne-report-branch'],
    ['Qtd. docs',()=>1,'ne-report-quantity'],
    ['Qtd. volumes',row=>row.volumes==null?'—':number(Number(row.volumes)),'ne-report-quantity'],
    ...(showFiscal?[['Valor da mercadoria',row=>unshippedValue(row.cargo_value),'ne-report-quantity'] as Col]:[]),
  ];
}

export function UnshippedReportTotals({total,volumes,cargoValue,children}:{
  total:number;
  volumes:string|null;
  cargoValue?:string|null;
  children?:ReactNode;
}){
  return <div className="ne-result-strip" role="group" aria-label="Totais da seleção">
    <span><strong>{number(total)}</strong> {total===1?'documento':'documentos'}</span>
    <span><strong>{volumes==null?'—':number(Number(volumes))}</strong> {Number(volumes)===1?'volume':'volumes'}</span>
    {cargoValue!==undefined&&<span><strong>{unshippedValue(cargoValue)}</strong> em mercadorias</span>}
    {children}
  </div>;
}
