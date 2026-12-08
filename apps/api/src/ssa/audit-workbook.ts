import { BadRequestException } from '@nestjs/common';
import { SSF } from '@e965/xlsx';
import { ensure } from '../validation';
import { localDate } from './import-reader';
import { readXlsx } from './import-xlsx';

export const auditHeaders = [
  'Número do Processo', 'Filial do Processo', 'Tipo do Processo', 'Subtipo do Processo',
  'Data Abertura do Processo', 'Data Encerramento do Processo', 'Status do Processo',
  'Última Leitura de Volume', 'Número do Documento', 'Filial de Emissão do Documento',
  'Filial de Entrega', 'Remetente', 'Destinatário', 'Estado', 'Localidade de Entrega',
  'Bairro', 'Valor total NF', 'Total de Volumes', 'Peso considerado NF',
  'Status do documento', 'Data de Entrega', 'Praça de Auditoria', 'Rota de Entrega',
] as const;

type FieldValue = string | number | null;
type AuditFields = Record<(typeof auditHeaders)[number], FieldValue>;
export type AuditRow = {
  key: string;
  processKey: string;
  processNumber: string;
  documentNumber: string | null;
  processStatus: string;
  openedAt: string;
  closedAt: string | null;
  lastScanAt: string | null;
  documentStatus: string | null;
  city: string | null;
  route: string | null;
  volumes: number | null;
  fields: AuditFields;
};

function normalize(value: unknown) {
  return String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .trim().replace(/\s+/g, ' ').toUpperCase();
}

function blank(value: unknown) {
  return value == null || (typeof value === 'string' && value.trim() === '');
}

function auditDate(value: unknown, date1904: boolean) {
  if (typeof value === 'number') {
    const date = SSF.parse_date_code(value, { date1904 });
    ensure(date && !(date.y === 1900 && date.m === 2 && date.d === 29), 'Data serial do Excel inválida.');
    const timestamp = new Date(Date.UTC(date.y, date.m - 1, date.d, date.H, date.M, date.S, Math.round(date.u * 1000)));
    ensure(date.y >= 1900 && date.y <= 9999, 'Data fora do intervalo aceito.');
    return timestamp.toISOString().slice(0, -1);
  }
  const text = String(value).trim();
  const fraction = text.match(/(?<=:\d{2}:\d{2})[.,](\d{1,3})$/);
  const date = localDate(fraction ? text.slice(0, fraction.index) : text, date1904);
  return fraction ? date + '.' + fraction[1].padEnd(3, '0') : date;
}

const dateFields = new Set<string>([auditHeaders[4], auditHeaders[5], auditHeaders[7], auditHeaders[20]]);
const numericFields = new Set<string>([auditHeaders[16], auditHeaders[17], auditHeaders[18]]);

function fieldValue(label: string, value: unknown, date1904: boolean): FieldValue {
  if (blank(value)) return null;
  ensure(typeof value === 'number' || typeof value === 'string', 'Valor de célula inválido.');
  if (typeof value === 'string') {
    ensure(value.length <= 2048 && !value.includes('\u0000'), 'Texto inválido ou longo demais.');
    value = value.trim();
  }
  if (dateFields.has(label)) return auditDate(value, date1904);
  if (numericFields.has(label)) {
    const text = String(value);
    const localized = /^[+-]?(?:\d+|\d{1,3}(?:\.\d{3})+),\d+$/.test(text);
    const number = localized ? Number(text.replace(/\./g, '').replace(',', '.')) : Number(text);
    ensure(typeof value === 'number' || localized || /^[+-]?\d+(?:\.\d+)?$/.test(text), 'Número inválido.');
    ensure(Number.isFinite(number), 'Número inválido.');
    if (label === auditHeaders[17]) ensure(Number.isSafeInteger(number) && number >= 0, 'Total de volumes inválido.');
    return number;
  }
  if (label === auditHeaders[0] || label === auditHeaders[8]) {
    ensure(typeof value === 'string' || Number.isSafeInteger(value), 'Identificador inválido.');
  }
  return String(value);
}

function positions(cells: unknown[]) {
  const names = cells.map(value => {
    const name = normalize(value);
    return name === 'DANTA ENCERRAMENTO DO PROCESSO' ? 'DATA ENCERRAMENTO DO PROCESSO' : name;
  });
  return auditHeaders.map(label => {
    const name = normalize(label);
    const position = names.indexOf(name);
    ensure(position >= 0, 'Coluna obrigatória ausente na aba Consulta: ' + label + '.');
    ensure(position === names.lastIndexOf(name), 'Coluna duplicada na aba Consulta: ' + label + '.');
    return position;
  });
}

export async function readAuditWorkbook(buffer: Buffer) {
  const rows: AuditRow[] = [];
  let indices: number[] | undefined;
  let usedColumns: Set<number> | undefined;
  try {
    for await (const { cells, row, date1904 } of readXlsx(buffer, 'Consulta', 192 * 1024 ** 2)) {
      if (cells.every(blank)) continue;
      if (!indices) {
        if (row <= 30 && !cells.some(value => normalize(value) === 'NUMERO DO PROCESSO')) continue;
        indices = positions(cells);
        usedColumns = new Set(indices);
        ensure(cells.every((value, i) => blank(value) || usedColumns?.has(i)),
          'O cabeçalho da aba Consulta contém colunas fora do formato de auditoria.');
        continue;
      }
      ensure(rows.length < 100_000, 'A aba Consulta excede o limite de 100.000 registros.');
      try {
        ensure(cells.every((value, i) => blank(value) || usedColumns?.has(i)), 'Existe conteúdo fora das colunas de auditoria.');
        const fields = Object.fromEntries(indices.map((column, i) =>
          [auditHeaders[i], fieldValue(auditHeaders[i], cells[column], date1904)])) as AuditFields;
        const processNumber = fields['Número do Processo'];
        const branch = fields['Filial do Processo'];
        const processStatus = fields['Status do Processo'];
        const openedAt = fields['Data Abertura do Processo'];
        ensure(typeof processNumber === 'string' && processNumber.length <= 160, 'Número do processo ausente ou inválido.');
        ensure(typeof branch === 'string' && typeof processStatus === 'string' && typeof openedAt === 'string',
          'Informe filial, status e data de abertura do processo.');
        const normalizedBranch = normalize(branch);
        const branchCode = normalizedBranch.match(/(?:^| - )([A-Z]{3})$/)?.[1] ?? normalizedBranch;
        const processKey = JSON.stringify([branchCode, normalize(processNumber)]);
        rows.push({
          key: String(row), processKey, processNumber, processStatus, openedAt,
          documentNumber: fields['Número do Documento'] as string | null,
          closedAt: fields['Data Encerramento do Processo'] as string | null,
          lastScanAt: fields['Última Leitura de Volume'] as string | null,
          documentStatus: fields['Status do documento'] as string | null,
          city: fields['Localidade de Entrega'] as string | null,
          route: fields['Rota de Entrega'] as string | null,
          volumes: fields['Total de Volumes'] as number | null,
          fields,
        });
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        throw new BadRequestException('Aba Consulta, linha ' + row + ': ' + error.message);
      }
    }
  } catch (error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('Não foi possível ler a aba Consulta do arquivo XLSX.');
  }
  ensure(indices && rows.length > 0, 'A aba Consulta não contém registros de auditoria.');
  return { rows, sourceRows: rows.length, duplicateRows: 0 };
}
