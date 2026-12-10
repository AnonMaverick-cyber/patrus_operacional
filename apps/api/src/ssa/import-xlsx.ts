import { SaxesParser } from 'saxes';
import path from 'node:path';
import { BadRequestException } from '@nestjs/common';
import { ensure } from '../validation';

type Entry = { path: string; uncompressedSize: number; stream: () => NodeJS.ReadableStream };
type Events = {
  open?: (name: string, attributes: Record<string, string>) => void;
  close?: (name: string) => void;
  text?: (value: string) => void;
};

// Keep the decoder's pending UTF-8 bytes between ZIP chunks. A split character
// in a company name must survive exactly as it appears in the workbook.
async function* parseXml(entry: Entry, events: Events) {
  const parser = new SaxesParser();
  parser.on('doctype', () => {
    throw new BadRequestException('DTD não permitido em planilhas.');
  });
  parser.on('opentag', (tag) =>
    events.open?.(tag.name.slice(tag.name.indexOf(':')+1), tag.attributes as Record<string, string>),
  );
  parser.on('closetag', (tag) => events.close?.(tag.name.slice(tag.name.indexOf(':')+1)));
  parser.on('text', (v) => events.text?.(v));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  for await (const chunk of entry.stream()) {
    bytes += chunk.length;
    ensure(bytes <= entry.uncompressedSize, 'Tamanho de entrada ZIP inconsistente.');
    parser.write(
      typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }),
    );
    yield;
  }
  parser.write(decoder.decode()).close();
}
async function loadXml(entry: Entry | undefined, events: Events) {
  ensure(entry, 'Parte obrigatória da pasta de trabalho ausente.');
  for await (const _ of parseXml(entry, events)) {
  }
}
export async function workbookModified(file:string):Promise<string|undefined> {
  try {
    const archive=await require('unzipper').Open.file(file);
    const core:Entry|undefined=archive.files.find((e:Entry)=>e.path==='docProps/core.xml');
    if(!core){
      // ZIP stores the writer's local wall clock. Benner exports for SSA use Salvador.
      const book=archive.files.find((entry:Entry)=>entry.path==='xl/workbook.xml');
      const stamp:Date|undefined=book?.lastModifiedDateTime;
      if(!stamp || stamp.getUTCFullYear()<2000)return;
      return new Date(stamp.toISOString().slice(0,19)+'-03:00').toISOString();
    }
    ensure(core.uncompressedSize<=256*1024,'Metadados da planilha excedem o limite.');
    let modified='',reading=false;
    await loadXml(core,{open(name){reading=name==='modified';},text(value){if(reading)modified+=value;},close(){reading=false;}});
    if(!modified.trim())return;
    ensure(/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/i.test(modified)&&Number.isFinite(Date.parse(modified)),'Data interna da planilha inválida.');
    return new Date(modified).toISOString();
  } catch(error) {
    if(error instanceof BadRequestException)throw error;
    throw new BadRequestException('Não foi possível ler o arquivo Excel. Confira o formato e exporte novamente.');
  }
}
export async function* readXlsx(file: string | Buffer, sheetName?:string, maxUncompressedBytes = 2 * 1024 ** 3) {
  const { Open } = require('unzipper');
  const archive = typeof file === 'string' ? await Open.file(file) : await Open.buffer(file);
  const files = archive.files as Entry[];
  ensure(
    files.length < 5000 && files.reduce((sum, f) => sum + f.uncompressedSize, 0) <= maxUncompressedBytes,
    'Limite de descompactação excedido.',
  );
  const parts = new Map(files.map((f) => [f.path, f]));
  let relation = '',
    target = '',
    date1904 = false;
  const sheets = new Map<string,string>();
  await loadXml(parts.get('xl/workbook.xml'), {
    open(name, attrs) {
      if (name === 'sheet') sheets.set(attrs.name?.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase(),attrs['r:id']);
      if (name === 'workbookPr') date1904 = ['true', '1'].includes(attrs.date1904);
    },
  });
  relation = (sheetName?sheets.get(sheetName.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()):sheets.get('relatorio benner') || sheets.get('base') || (sheets.size===1?[...sheets.values()][0]:'')) || '';
  const report = relation === sheets.get('relatorio benner');
  ensure(relation, sheetName?'Aba selecionada não encontrada.':'Não foi possível escolher uma aba logística. Informe a aba da planilha ao gerar a prévia.');
  await loadXml(parts.get('xl/_rels/workbook.xml.rels'), {
    open(name, attrs) {
      if (name === 'Relationship' && attrs.Id === relation && attrs.TargetMode !== 'External')
        target = attrs.Target.startsWith('/')
          ? attrs.Target.slice(1)
          : path.posix.join('xl', attrs.Target);
    },
  });
  const entry = parts.get(target);
  ensure(entry, 'Arquivo da aba base não encontrado.');
  const shared: string[] = [];
  const strings = parts.get('xl/sharedStrings.xml');
  let text = '',
    insideText = false,
    phonetic = false;
  if (strings)
    await loadXml(strings, {
      open(name) {
        if (name === 'si') text = '';
        if (name === 'rPh') phonetic = true;
        if (name === 't') insideText = true;
      },
      text(value) {
        if (insideText && !phonetic) text += value;
      },
      close(name) {
        if (name === 't') insideText = false;
        if (name === 'rPh') phonetic = false;
        if (name === 'si') shared.push(text);
      },
    });
  const formats = new Map<string, string>();
  const styles: string[] = [];
  let cellFormats = false;
  if (parts.has('xl/styles.xml'))
    await loadXml(parts.get('xl/styles.xml'), {
      open(name, attrs) {
        if (name === 'numFmt') formats.set(attrs.numFmtId, attrs.formatCode);
        if (name === 'cellXfs') cellFormats = true;
        if (name === 'xf' && cellFormats) styles.push(formats.get(attrs.numFmtId) || '');
      },
      close(name) {
        if (name === 'cellXfs') cellFormats = false;
      },
    });
  let cells: unknown[] = [],
    row = 0,
    column = 0,
    type = '',
    format = '',
    value = '',
    reading = false,
    cached = false,
    formula = false,
    formulaText = '',
    readingFormula = false;
  const ready: { cells: unknown[]; row: number; date1904: boolean }[] = [];
  const events: Events = {
    open(name, attrs) {
      if (name === 'row') {
        row = attrs.r ? Number(attrs.r) : row + 1;
        cells = [];
        column = -1;
      }
      if (name === 'c') {
        if(attrs.r){
          let pos=0,index=0;
          for(;pos<attrs.r.length;pos++){
            const letter=attrs.r.charCodeAt(pos)-64;
            if(letter<1||letter>26)break;
            index=index*26+letter;
          }
          ensure(index>0&&attrs.r.slice(pos)===String(row),'Referência de célula inválida na linha '+row+'.');
          column=index-1;
        } else column++;
        ensure(column >= 0 && column <= 16383, 'Coluna fora do limite do Excel.');
        value = '';
        type = attrs.t || 'n';
        format = styles[Number(attrs.s)] || '';
        cached = false;
        formula = false;
        formulaText = '';
      }
      if (name === 'f') {formula = true;readingFormula = true;}
      if (name === 'v') cached = true;
      if (name === 'v' || (type === 'inlineStr' && name === 't')) reading = true;
    },
    text(v) {
      if (reading) value += v;
      if (readingFormula) formulaText += v;
    },
    close(name) {
      if (name === 'v' || name === 't') reading = false;
      if (name === 'f') readingFormula = false;
      if (name === 'c') {
        let cell: unknown = value;
        // Preserve auxiliary errors/formulas as evidence, never as business
        // calculations. BW:CC also contain real source fields and must survive.
        const auxiliary=report && row>1 && (column < 9 || column > 73);
        if (auxiliary && (type==='e' || (formula && value===''))) {
          cells[column] = {cached:null,formula:formulaText||null,sourceError:type==='e'?value:null};
          return;
        }
        ensure(
          type !== 'e' && (!formula || value !== '' || (type === 'str' && cached)),
          'Célula com erro ou fórmula sem resultado na linha ' + row + '.',
        );
        if (value === '' && !formula) cell = null;
        else if (type === 's') {
          cell = shared[Number(value)];
          ensure(cell !== undefined, 'Texto compartilhado inválido.');
        } else if (type === 'n') {
          const n = Number(value);
          ensure(Number.isFinite(n), 'Número inválido na linha ' + row + '.');
          cell = /^0{2,}$/.test(format) ? String(n).padStart(format.length, '0') : n;
        }
        cells[column] = cell;
      }
      if (name === 'row') ready.push({ cells, row, date1904 });
    },
  };
  for await (const _ of parseXml(entry, events)) {
    while(ready.length)yield ready.shift()!;
  }
  while(ready.length)yield ready.shift()!;
}
