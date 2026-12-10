import { mapHeaders, type SchedulingAlias } from './scheduling-imports-layout';
import { readXlsx } from './import-xlsx';
import * as XLS from '@e965/xlsx';
import { parse as parseCsv } from '@fast-csv/parse';
import { createReadStream } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { ensure } from '../validation';
import {logisticsLayout} from './import-layout';
import {csvDelimiter} from '../import-format';

export const headers =
  'Situação|Indicador de Entrega|Filial de Emissão|Cidade Origem|Documento Logistica|Serie|Tipo Doc|Tipo Doc Frete|Tomador|CGC/CPF|EPP|Remetente|CGC/CPF|Destinatario|CGC/CPF|Recebedor|CGC/CPF|Bairro|Cidade Destino|UF|Filial de Entrega|Data Emissão|Previsão de Entrega|Previsão de Entrega(Atual)|Data de Entrega|Recebido por|Valor Frete|ICMS/ISS|Tipo Frete|Status|Filial Atual|Valor NF|Peso|Peso Cubado|Volumes|Numero NF|Data Emissão 1º NF|Ocorrência Operacional|Data Ocorrência|Responsavel Ocorrencia|Classificação Responsabilidade|Obs ocorrencia|Ocorrencia Faturamento|Prazo de Entrega|Prazo de Entrega Úteis|Prazo Realizado|Dias após Prazo|Dias Úteis após Prazo|Numero Viagem|Placa|Motorista|Início Efetivo Viagem|Região de Atendimento|Viagem atual|Veículo Principal (Puxador)|Motorista|Data de Chegada (Rastreador)|Linha de viagem|Veículo 2|Veículo 3|Observação|Observações Impressas|Chave de Acesso|Usuário alterou|Usuário incluiu'.split(
    '|',
  );
export const columns = headers.map((_, i) => XLS.utils.encode_col(i));
const dates = new Set('V W X Y AK AM AZ BE'.split(' '));
const quantities = new Set('AA AB AF AG AH AI AR AS AT AU AV'.split(' '));
const normal = (s: unknown) =>
  String(s ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .toUpperCase();

function cellValue(value: any, format?: string): unknown {
  if (value instanceof Date) return value;
  if (value && typeof value === 'object') {
    if ('result' in value) return cellValue(value.result, format) as unknown;
    if (value.richText) return value.richText.map((x: any) => x.text).join('');
    if (value.hyperlink) return value.text;
    throw new Error('Célula com erro ou fórmula sem resultado armazenado.');
  }
  if (typeof value === 'number' && format && /^0{2,}$/.test(format))
    return String(value).padStart(format.length, '0');
  return value ?? null;
}
type SourceRow = { row: number; cells: unknown[]; date1904?: boolean };
function sourceNumber(value:unknown){
  if(typeof value==='number')return value;
  const text=String(value??'').trim();
  if(!text)return NaN;
  if(/^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(text))return Number(text.replace(/\./g,'').replace(',','.'));
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)?Number(text):NaN;
}
async function* fileRows(file: string, extension: string,sheetName?:string): AsyncGenerator<SourceRow> {
  if (extension === 'xlsx' || extension === 'xlsm') {
    yield* readXlsx(file,sheetName);
    return;
  }
  const handle = await open(file, 'r');
  const sample = Buffer.alloc(8192);
  try {
    await handle.read(sample, 0, sample.length, 0);
  } finally {
    await handle.close();
  }
  if (extension === 'xls') {
    ensure(
      sample.subarray(0, 8).equals(Buffer.from('d0cf11e0a1b11ae1', 'hex')),
      'Arquivo XLS inválido ou criptografado.',
    );
    const book = XLS.read(await readFile(file), { type: 'buffer', cellNF: true, dense: false });
    const sheet = book.Sheets[sheetName||book.SheetNames.find((x) => normal(x) === 'BASE')||(book.SheetNames.length===1?book.SheetNames[0]:'')];
    ensure(sheet?.['!ref'], 'Aba base não encontrada.');
    const range = XLS.utils.decode_range(sheet['!ref']);
    ensure(range.e.r < 65536 && range.e.c <= 255, 'Estrutura XLS excede o limite de 256 colunas.');
    for (let i = 0; i <= range.e.r; i++) {
      const cells = Array.from({length:range.e.c+1},(_,index)=>XLS.utils.encode_col(index)).map((c) => {
        const v = sheet[c + (i + 1)];
        ensure(v?.t!=='e'&&(!v?.f||v.v!=null),'Célula com erro ou fórmula sem resultado na linha '+(i+1)+', coluna '+c+'.');
        return cellValue(v?.v, v?.z as string);
      });
      yield { row: i + 1, cells, date1904: book.Workbook?.WBProps?.date1904 };
    }
    return;
  }
  const header = sample.toString('utf8').split(/\r?\n/)[0];
  const delimiter = csvDelimiter(header);
  ensure(header.split(delimiter).length>=7, 'CSV sem cabeçalho logístico reconhecível.');
  let n = 0;
  const stream = createReadStream(file).pipe(
    parseCsv({ delimiter, headers: false, ignoreEmpty: false }),
  );
  for await (const cells of stream) yield { row: ++n, cells };
}

export function localDate(value: unknown, date1904: boolean) {
  if (value instanceof Date) return value.toISOString().slice(0, 19);
  if (typeof value === 'number') {
    const d = XLS.SSF.parse_date_code(value, { date1904 });
    ensure(d && !(d.y === 1900 && d.m === 2 && d.d === 29), 'Data serial do Excel inválida.');
    value =
      [d.y, String(d.m).padStart(2, '0'), String(d.d).padStart(2, '0')].join('-') +
      'T' +
      [d.H, d.M, d.S].map((x) => String(x).padStart(2, '0')).join(':');
  }
  let text = String(value).trim();
  text = text.replace(/^(\d{2})\/(\d{2})\/(\d{4})/, '$3-$2-$1').replace(' ', 'T');
  ensure(/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?$/.test(text), 'Data inválida.');
  if (text.length === 10) text += 'T00:00:00';
  if (text.length === 16) text += ':00';
  const t = new Date(text + 'Z');
  ensure(!isNaN(+t) && t.toISOString().slice(0, 19) === text, 'Data de calendário inválida.');
  return text;
}
export function validFiscalKey(s: string) {
  if (!/^\d{44}$/.test(s) || /^(\d)\1+$/.test(s)) return false;
  let sum = 0;
  for (let i = 42; i >= 0; i--) sum += Number(s[i]) * (2 + ((42 - i) % 8));
  const remainder = sum % 11;
  return Number(s[43]) === (remainder < 2 ? 0 : 11 - remainder);
}
export type StageRow = {
  row_no: number;
  composite_key: string;
  access_key: string | null;
  data: Record<string, string | number | null>;
  source_fields?:string[];
  source_extra?:Record<string,unknown>;
};
export type ImportLine = {
  row: number;
  kind: 'schema' | 'header' | 'total' | 'outside' | 'invalid' | 'valid';
  layout?:{columns:number;recognized:number;missing:{column:string;label:string}[];extra:{column:string;label:string}[];invoiceDetail:boolean;sheet?:string};
  reason?: string;
  entry?: StageRow;
};
export async function* readLogistics(file: string, extension: string,sheetName?:string,aliases:SchedulingAlias[]=[]): AsyncGenerator<ImportLine> {
  let header = false;
  let layout!:ReturnType<typeof logisticsLayout>;
  let sourceHeader:unknown[]=[];
  let sourceRows=0,sourceVolumes=0,totalRow=0;
  let indices:number[]=[];
  let unnamed:number[]=[];
  let extraFields:{key:string;label:string;index:number;sourceColumn:string}[]=[];
  for await (const { row, cells: sourceCells, date1904 } of fileRows(file, extension,sheetName)) {
    if(!sourceCells.some(c=>c!=null&&c!==''))continue;
    if (!header) {
      if(row>30)ensure(false,'Cabeçalho logístico não encontrado nas primeiras 30 linhas.');
      const mapped = aliases.length ? mapHeaders(sourceCells,aliases) : sourceCells;
      if(!mapped.some(c=>normal(c)==='DOCUMENTO LOGISTICA'))continue;
      sourceHeader=sourceCells;
      layout=logisticsLayout(mapped,headers,columns);
      indices=columns.map(c=>layout.map.get(c)??-1);
      unnamed=Array.from({length:sourceCells.length},(_,i)=>i).filter(i=>!normal(sourceCells[i]));
      extraFields=layout.extra.map(c=>({...c,key:normal(c.label),sourceColumn:XLS.utils.encode_col(c.index)}));
      const extraLabels=extraFields.map(c=>c.key);
      for(const field of extraFields)if(extraLabels.indexOf(field.key)!==extraLabels.lastIndexOf(field.key))field.key+=' ['+field.sourceColumn+']';
      ensure(new Set(extraFields.map(c=>c.key)).size===extraFields.length,'Identificação ambígua das colunas adicionais.');
      header = true;
      yield {row,kind:'schema',layout:{columns:sourceCells.length,recognized:layout.present.length,missing:layout.missing,extra:layout.extra.map(c=>({column:XLS.utils.encode_col(c.index),label:c.label})),invoiceDetail:sourceCells.some(v=>normal(v)==='SERIE NF')&&sourceCells.some(v=>normal(v)==='DATA EMISSAO NF'),sheet:sheetName}};
      continue;
    }
    const cells=indices.map(i=>sourceCells[i]??null);
    ensure(!totalRow,'Foram encontrados dados depois do total da linha '+totalRow+'. Confira os blocos do relatório.');
    if (!['CTE','RPS'].includes(normal(cells[6]).replace(/[- ]/g,'')) &&
        (sourceCells.some(c=>normal(c)==='DOCUMENTO LOGISTICA') || normal(sourceCells[indices[4]])===normal(sourceHeader[indices[4]]))){
      ensure(sourceCells.length===sourceHeader.length&&Array.from(sourceHeader).every((v,i)=>normal(v)===normal(sourceCells[i])),
        'A ordem ou o conteúdo do cabeçalho mudou na linha '+row+'. Uniformize os blocos ou envie cada um separadamente.');
      yield {row,kind:'header'};
      continue;
    }
    const populated=(v:unknown)=>v!=null&&v!=='';
    ensure(!unnamed.some(i=>populated(sourceCells[i]))&&!sourceCells.slice(sourceHeader.length).some(populated),
      'A linha '+row+' contém dados em coluna sem cabeçalho.');
    if (
      cells[0] != null &&
      cells[34] != null &&
      cells.every((v, i) => v == null || v === '' || [0, 26, 27, 31, 32, 33, 34].includes(i)) &&
      (/^TOTAL/.test(normal(cells[0])) || /^\d+$/.test(String(cells[0])))
    ) {
      const quantity=sourceNumber(cells[34]);
      ensure(Number.isSafeInteger(quantity)&&quantity===sourceVolumes,
        'Total de volumes divergente na linha '+row+'. Confira as quantidades das linhas de origem.');
      if(/^\d+$/.test(String(cells[0]).trim()))ensure(Number(cells[0])===sourceRows,
        'Contagem de linhas divergente no total da linha '+row+'. Confira se a exportação está completa.');
      totalRow=row;
      yield { row, kind: 'total' };
      continue;
    }
    sourceRows++;
    if(cells[34]!=null&&cells[34]!=='')sourceVolumes+=sourceNumber(cells[34]);
    if (normal(cells[20]) && !['SALVADOR - SSA', 'SSA'].includes(normal(cells[20]))) {
      yield { row, kind: 'outside' };
      continue;
    }
    try {
      ensure(cells.length <= 65 && cells[20], 'Estrutura ou filial de entrega inválida.');
      ensure(cells[29] == null || typeof cells[29] === 'string', 'Tipo inválido para o status do documento.');
      if (typeof cells[29] === 'string') cells[29] = cells[29].trim() || null;
      const data: StageRow['data'] = {};
      for (let i = 0; i < 65; i++) {
        const k = columns[i],
          v = cells[i];
        ensure(v==null||typeof v!=='object'||v instanceof Date,'Erro de célula ou fórmula sem resultado em '+k+'.');
        if (v == null || v === '') {
          data[k] = null;
          continue;
        }
        if (dates.has(k)) data[k] = localDate(v, Boolean(date1904));
        else if (quantities.has(k)) {
          const n=sourceNumber(v);
          ensure(Number.isFinite(n), 'Número inválido em ' + k + '.');
          data[k] = n;
        } else {
          ensure(
            typeof v !== 'number' || Number.isSafeInteger(v),
            'Identificador numérico impreciso em ' + k + '.',
          );
          const text = String(v);
          ensure(text.length <= 32767 && !text.includes('\x00'), 'Texto inválido em ' + k + '.');
          data[k] = text;
        }
      }
      ensure(
        data.AI===null || (Number.isSafeInteger(data.AI) && Number(data.AI) >= 0),
        'Volumes deve ser um inteiro não negativo ou não informado.',
      );
      const parts = [data.C, data.E, data.F, data.G].map(normal);
      parts[3] = parts[3].replace(/[- ]/g, '');
      ensure(
        parts.every((x) => x.length > 0) && ['CTE', 'RPS'].includes(parts[3]),
        'Identificação incompleta ou tipo de documento desconhecido.',
      );
      const fiscal = String(data.BK || '').trim();
      yield {
        row,
        kind: 'valid',
        entry: {
          row_no: row,
          composite_key: JSON.stringify(parts),
          access_key: parts[3] === 'CTE' && validFiscalKey(fiscal) ? fiscal : null,
          data,
          source_fields:layout.present,
          source_extra:Object.fromEntries(extraFields.map(c=>[c.key,{label:c.label,sourceColumn:c.sourceColumn,value:sourceCells[c.index]??null}])),
        },
      };
    } catch (e: any) {
      yield { row, kind: 'invalid', reason: e.message };
    }
  }
  ensure(header, 'Arquivo sem cabeçalho.');
}
