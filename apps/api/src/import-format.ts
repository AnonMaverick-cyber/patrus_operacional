import path from 'node:path';
import {ensure} from './validation';

export function importFormat(name:string){
 const kind=path.extname(name).toLowerCase().slice(1);
 ensure(['xlsx','xlsm','xls','csv'].includes(kind),'Envie XLSX, XLSM, XLS ou CSV.');
 return kind as 'xlsx'|'xlsm'|'xls'|'csv';
}

export function csvDelimiter(sample:string){
 const header=sample.split(/\r?\n/,1)[0];
 return [';',',','\t'].sort((a,b)=>header.split(b).length-header.split(a).length)[0];
}
