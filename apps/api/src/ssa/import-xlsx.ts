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
    events.open?.(tag.name.split(':').pop()!, tag.attributes as Record<string, string>),
  );
  parser.on('closetag', (tag) => events.close?.(tag.name.split(':').pop()!));
  parser.on('text', (v) => events.text?.(v));
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  for await (const chunk of entry.stream()) {
    bytes += chunk.length;
    ensure(bytes <= entry.uncompressedSize, 'Tamanho de entrada ZIP inconsistente.');
    parser.write(
      typeof chunk === 'string' ? chunk : decoder.decode(Buffer.from(chunk), { stream: true }),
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
export async function* readXlsx(file: string, sheetName?:string) {
  const archive = await require('unzipper').Open.file(file);
  const files = archive.files as Entry[];
  ensure(
    files.length < 5000 && files.reduce((sum, f) => sum + f.uncompressedSize, 0) <= 2 * 1024 ** 3,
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
        const code = attrs.r?.match(/^([A-Z]+)\d+$/)?.[1];
        column = code
          ? [...code].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1
          : column + 1;
        ensure(column >= 0 && column <= 16383, 'Coluna fora do limite do Excel.');
        value = '';
        type = attrs.t || 'n';
        format = styles[Number(attrs.s)] || '';
        formula = false;
        formulaText = '';
      }
      if (name === 'f') {formula = true;readingFormula = true;}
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
          type !== 'e' && (!formula || value !== ''),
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
