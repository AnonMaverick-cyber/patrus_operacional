import { BadRequestException } from '@nestjs/common';
import { readXlsx } from './import-xlsx';
import { ensure } from '../validation';

const normalized = (v:unknown) => String(v ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toUpperCase();
export async function workbookRuleEntries(buffer:Buffer) {
  const entries = [];
  let user = -1, flag = -1;
  try {
    for await (const {cells,row} of readXlsx(buffer,'USUARIOS',256*1024*1024)) {
      if (user < 0) {
        const headers = cells.map(normalized);
        const index = headers.indexOf('USUARIO ALTEROU');
        if (index >= 0 && headers.includes('EXIBIR')) {
          user = index;
          flag = headers.indexOf('EXIBIR');
        }
        continue;
      }
      const name = cells[user], value = normalized(cells[flag]);
      if (!String(name ?? '').trim() && !value) continue;
      ensure(typeof name === 'string' && name.trim() && !name.includes('\0'), 'Usuário inválido na linha '+row+'.');
      ensure(['SIM','NAO','PENDENTE'].includes(value),'Escolha inválida na linha '+row+'. Informe SIM, NÃO ou PENDENTE.');
      const classification = value === 'SIM' ? 'SIM' as const : value === 'NAO' ? 'NAO' as const : 'UNCLASSIFIED' as const;
      entries.push({sourceUser:name.trim(),classification,needsReview:value === 'PENDENTE'});
      ensure(entries.length <= 20000,'A aba USUARIOS excede 20.000 usuários.');
    }
  } catch(error) {
    if (error instanceof BadRequestException) throw error;
    throw new BadRequestException('Arquivo XLSX inválido.');
  }
  ensure(user >= 0 && entries.length,'A aba USUARIOS deve conter Usuário alterou, Exibir e pelo menos uma escolha.');
  return entries;
}
