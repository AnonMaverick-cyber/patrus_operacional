export function UnshippedAge({days}:{days:number|null|undefined}){
  return <span className="ne-document-age">{days==null?'Emissão não informada':days<0?'Emissão futura · conferir':days===0?'Emitido hoje':days+' '+(days===1?'dia':'dias')+' desde a emissão'}</span>;
}
export function UnshippedOrderNote(){
  return <p className="ne-order-note"><strong>Mais antigos primeiro</strong><span>Ordem pela data de emissão, em todas as páginas. Dias corridos; não representam tempo confirmado sem embarque. Documentos sem emissão ficam no fim.</span></p>;
}
