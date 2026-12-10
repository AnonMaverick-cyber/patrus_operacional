export function UnshippedAge({days,compact=false}:{days:number|null|undefined;compact?:boolean}){
  return <span className="ne-document-age">{days==null?'Emissão não informada':days<0?'Emissão futura · conferir':days===0?'Emitido hoje':days+'\u00a0'+(days===1?'dia':'dias')+(compact?'':' desde a emissão')}</span>;
}
export function UnshippedOrderNote(){
  return <p className="ne-order-note"><strong>Mais antigos primeiro</strong><span>Dias corridos desde a emissão. Documentos sem data ficam no fim da consulta.</span></p>;
}
