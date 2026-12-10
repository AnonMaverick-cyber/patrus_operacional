import {inspectDialog} from './dialog-review';
import {expect,test} from './dialog-review';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import * as XLS from '@e965/xlsx';
test('publica uma consulta sintética e confere o documento no portal',async({page})=>{
  const account=JSON.parse(fs.readFileSync(process.env.PATRUS_TEST_ROOT+'/account.json','utf8'));
  await page.goto('/');
  await page.getByLabel('Usuário ou e-mail corporativo').fill(account.username);
  await page.getByLabel('Senha',{exact:true}).fill(account.password);
  await page.getByRole('button',{name:'Entrar no portal'}).click();
  await expect(page.getByRole('heading',{name:'Dashboard operacional'})).toBeVisible();
  await page.goto('/operacional/nao-embarcados');
  const workspace=page.locator('#nao-embarcados');
  await workspace.getByRole('button',{name:'Importações',exact:true}).click();
  await page.getByText('Importar Não Embarcados',{exact:true}).click();
  const labels='Filial Origem|Filial Atual|Status Documento|Número|Serie|Tipo Documento|Data Emissão|Volumes|Peso|Valor Frete|Valor Total|Filial Destino|Municipio Destino|UF Destino|Remetente|Destinatário|Previsão Entrega|Dias Atraso|TPD|Última Ocorrência|Data Baixa Ocorrência|Ultima Transferencia|Rota|Rota Etiqueta|Notas Fiscais|Data de Movimentação|Tomador Serviço'.split('|');
  const data=['ORIG','SSA','Aguardando Transferência','00001','01','RPS',45001,2,0.25,1,10,'DEST',null,null,null,null,null,0,1,'Mercadoria Embarcada',null,null,null,null,null,45003,null];
  data[24]='000123 à 000125';data[26]='Cliente de teste';data[14]='Remetente de teste';data[15]='Destinatário de teste';
  const foot:unknown[]=[];foot[2]='1';foot[7]=2;foot[8]=0.25;foot[9]=1;foot[10]=10;foot[17]=0;
  const book=XLS.utils.book_new();XLS.utils.book_append_sheet(book,XLS.utils.aoa_to_sheet([labels,data,foot]),'Consulta');
  await page.getByLabel('Arquivo Benner').setInputFiles({name:'sintetico.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:XLS.write(book,{type:'buffer',bookType:'xlsx'})});
  await expect(workspace.locator('.unshipped-review dl')).toContainText(/Valor da mercadoria\s*R\$\s*10,00/);
  await page.getByRole('button',{name:'Publicar e substituir'}).click();
  await expect(page.getByRole('status').filter({hasText:'Banco de dados atualizado.'})).toBeVisible();
  await workspace.getByRole('button',{name:'Importações',exact:true}).click();
  await page.getByText('Importar Não Embarcados',{exact:true}).click();
  await page.getByText('Histórico de importações de Não Embarcados',{exact:true}).click();
  await page.getByRole('button',{name:'sintetico.xlsx',exact:true}).click();
  const report=page.getByRole('dialog',{name:'Relatório de importação'});
  await expect(report).toContainText('Totais reconciliados');
  await inspectDialog(page,report,'relatorio');
  await page.keyboard.press('Escape');
  await page.getByText('Importar Não Embarcados',{exact:true}).click();
  await workspace.getByRole('button',{name:'Não Embarcados',exact:true}).click();
  await expect(page).toHaveURL(/operacional\/nao-embarcados$/);
  await expect(page.getByRole('heading',{name:'Tratamento de Não Embarcados'})).toBeVisible();
  await page.getByRole('button',{name:'Conferir RPS'}).click();
  await expect(page.getByRole('button',{name:'00001'})).toBeVisible();
  const resultTable=workspace.getByRole('region',{name:'Documentos de Não Embarcados'});
  const resultRow=resultTable.getByRole('row').filter({has:page.getByRole('button',{name:'00001',exact:true})});
  await expect(resultTable.getByRole('columnheader').nth(0)).toHaveText('Nº CT-e / RPS');
  await expect(resultTable.getByRole('columnheader').nth(1)).toHaveText('Nota fiscal');
  for(const [column,value] of Object.entries({
    'Tipo de documento':'RPS',
    'Filial destino':'DEST',
    'Nº CT-e / RPS':'00001',
    'Nota fiscal':'000123 à 000125',
    'Destinatário':'Destinatário de teste',
    'Qtd. docs':'1',
    'Qtd. volumes':'2',
  })){
    await expect(resultTable.getByRole('columnheader',{name:column,exact:true})).toBeVisible();
    await expect(resultRow.locator('td[data-label="'+column+'"]')).toContainText(value);
  }
  await expect(workspace.getByRole('group',{name:'Totais da seleção'})).toContainText(/R\$\s*10,00/);
  await expect(resultRow.locator('td[data-label="Valor da mercadoria"]')).toHaveText(/R\$\s*10,00/);
  const lastReportCell=resultRow.locator('td[data-label="Valor da mercadoria"]');
  expect(await lastReportCell.evaluate(el=>{
    const bounds=el.getBoundingClientRect();
    const scrollArea=el.closest('.unshipped-documents')!.getBoundingClientRect();
    return bounds.right<=scrollArea.right+1;
  })).toBe(true);
  expect(await resultRow.evaluate(row=>{
    const viewport=row.closest('.unshipped-documents')!;
    const id=row.querySelector('.ne-report-id')!;
    const initial=id.getBoundingClientRect().left;
    viewport.scrollLeft=viewport.scrollWidth;
    const remainsVisible=viewport.scrollLeft>0&&Math.abs(id.getBoundingClientRect().left-initial)<=1;
    viewport.scrollLeft=0;
    return remainsVisible;
  })).toBe(true);
  await resultTable.screenshot({path:test.info().outputPath('tabela-documentos-computador.png')});
  await page.setViewportSize({width:390,height:844});
  const panel=page.locator('#nao-embarcados');
  const search=panel.getByRole('searchbox');
  await search.pressSequentially('00001');
  await expect(search).toBeFocused();
  await expect(panel.getByRole('button',{name:/Sem previsão/})).toContainText('1');
  await panel.getByRole('button',{name:/Atraso informado/}).click();
  await expect(panel.getByText('Nenhum documento encontrado com os filtros selecionados.')).toBeVisible();
  await panel.getByRole('button',{name:/Sem previsão/}).click();
  await expect(panel.getByLabel('Critério de conferência')).toHaveValue('AUD004');
  await expect(panel.getByRole('button',{name:'00001'})).toBeVisible();
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await panel.getByRole('button',{name:'Limpar filtros',exact:true}).click();
  await expect(search).toHaveValue('');
  await expect(panel.getByRole('button',{name:'00001'})).toBeVisible();
  await panel.screenshot({path:test.info().outputPath('nao-embarcados-celular.png')});
  await page.setViewportSize({width:1440,height:1000});
  await panel.screenshot({path:test.info().outputPath('nao-embarcados-computador.png')});
  await page.setViewportSize({width:390,height:844});
  await panel.getByText('Organizar documentos por grupo',{exact:true}).click();
  await panel.getByLabel('Agrupar documentos por').selectOption('service_customer');
  await panel.getByRole('button',{name:/Cliente de teste/}).click();
  const groupPanel=panel.getByRole('region',{name:'Documentos do grupo selecionado'});
  await expect(groupPanel.getByRole('heading',{name:'Cliente de teste',exact:true})).toBeVisible();
  await expect(groupPanel).toContainText('DEST');
  await expect(groupPanel).toContainText('Remetente de teste');
  await expect(groupPanel).toContainText('Aguardando Transferência');
  expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  await groupPanel.getByRole('button',{name:'00001',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('Mercadoria Embarcada');
  await expect(page.getByRole('dialog')).toContainText('Observações do portal');
  const documentDialog=page.getByRole('dialog');
  await expect(documentDialog.getByLabel('Responsável pelo acompanhamento')).toHaveCount(0);
  await documentDialog.getByLabel('Situação',{exact:true}).selectOption('Em análise');
  await documentDialog.getByLabel('Observação',{exact:true}).fill('Conferir na doca\n'+ 'Observação extensa para validar leitura no histórico e quebra de linhas. '.repeat(12));
  await documentDialog.getByRole('button',{name:'Registrar tratativa'}).click();
  await expect(documentDialog.locator('.unshipped-action')).toContainText('Usuário de Teste Local');
  await inspectDialog(page,documentDialog,'tratativa-historico');
  await documentDialog.locator('.case-history').scrollIntoViewIfNeeded();
  await documentDialog.screenshot({path:test.info().outputPath('historico-autoria-celular.png')});
  await documentDialog.getByText('Investigação, localização e resolução',{exact:true}).click();
  await inspectDialog(page,documentDialog,'tratativa-investigacao');
  await documentDialog.getByText('Evidências da tratativa',{exact:true}).click();
  await documentDialog.getByLabel('Anexar PDF, PNG ou JPEG').setInputFiles({name:'conferencia-teste.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n%%EOF')});
  await documentDialog.getByRole('button',{name:'Salvar evidência'}).click();
  await expect(documentDialog.getByRole('link',{name:'conferencia-teste.pdf'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(groupPanel).toBeVisible();
  await expect(panel.getByRole('cell').filter({hasText:'Usuário de Teste Local'})).toContainText('Conferir na doca');
  for(const label of ['Visão Geral','Localização','Auditoria','Histórico e Resolvidos','Tratativas']){
    await panel.getByRole('button',{name:label,exact:true}).click();
    const cases=panel.locator('.case-console');
    await expect(cases.getByRole('heading',{name:label,exact:true})).toBeVisible();
    if(label==='Visão Geral'){
      await expect(cases.locator('td[data-label="Nota fiscal"]')).toHaveText('000123 à 000125');
      await expect(cases.locator('td[data-label="Destinatário"]')).toHaveText('Destinatário de teste');
      await expect(cases.getByRole('group',{name:'Totais da seleção'})).toContainText(/R\$\s*10,00/);
      const updated=page.waitForResponse(response=>{
        const url=new URL(response.url());
        return url.pathname.endsWith('/unshipped/cases')&&url.searchParams.get('tab')==='overview';
      });
      await panel.getByRole('button',{name:'Atualizar consulta'}).click();
      expect((await updated).ok()).toBe(true);
    }
    expect(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
  }
  await panel.getByLabel('Selecionar documento 00001').check();
  await panel.getByLabel('Observação do lote').fill('Busca em andamento');
  await panel.getByLabel('Encaminhar próxima ação para').selectOption({label:'Usuário de Teste Local'});
  await panel.getByRole('button',{name:'Registrar em 1 documento'}).click();
  await expect(panel.getByRole('row',{name:/Busca em andamento/}).locator('td[data-label="Registrado por"]')).toHaveText('Usuário de Teste Local');
  const folder=process.env.PATRUS_TEST_ROOT!;
  const buffer=XLS.write(book,{type:'buffer',bookType:'xlsx'});
  fs.writeFileSync(path.join(folder,'receiver.xlsx'),buffer);
  const manifest={sha256:createHash('sha256').update(buffer).digest('hex'),bytes:buffer.length,coverage:'SSA integral'};
  fs.writeFileSync(path.join(folder,'receiver.xlsx.ready.json'),JSON.stringify(manifest));
  const receiverConfig=path.join(folder,'receiver-test.json');
  fs.writeFileSync(receiverConfig,JSON.stringify({portal:new URL(page.url()).origin,profiles:[{name:'Teste',branch:'SSA',importer:'unshipped',enabled:true,intervalMinutes:30,inbox:folder,localFile:'receiver.xlsx',coverage:manifest.coverage,publish:true}]}));
  const output=execFileSync(process.execPath,['scripts/receive-benner.mjs',receiverConfig],{encoding:'utf8',env:{...process.env,FORCE_COLOR:'0',BENNER_RECEIVER_USER:account.username,BENNER_RECEIVER_PASSWORD:account.password}});
  expect(output).toContain('publicado 1 documentos');
});
