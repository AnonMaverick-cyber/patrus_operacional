import { useState } from 'react';
import { api } from '../api';
import { Button, Field, useFeedback } from '../ui';
import { Grid, Pager, useWrite } from './common';

const labels = {SIM:'SIM', NAO:'NÃO', UNCLASSIFIED:'Sem classificação'};
export type Classification = keyof typeof labels;
export const ruleLabel = (value:Classification) => labels[value];

type Preview = {
  previewHash:string;
  changes:{sourceUser:string; previousClassification:Classification; classification:Classification; needsReview:boolean; previousReview:boolean}[];
  unchanged:number;
};

export function SchedulingRulesWorkbook() {
  const [file,setFile] = useState<File>();
  const [preview,setPreview] = useState<Preview>();
  const [loading,setLoading] = useState(false);
  const [page,setPage] = useState(1);
  const {busy,run} = useWrite();
  const {toast} = useFeedback();
  async function upload(hash?:string) {
    if (!file) throw new Error('Selecione uma planilha.');
    const data = new FormData();
    data.set('file',file);
    if (hash) data.set('previewHash',hash);
    return api('/ssa/scheduling-rules/workbook',{method:'POST',body:data});
  }
  async function inspect() {
    setLoading(true);
    try {
      setPreview(await upload());
      setPage(1);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Falha ao conferir a planilha.',true);
    } finally { setLoading(false); }
  }
  return <details className="panel ssa-block">
    <summary>Importar escolhas da aba USUARIOS</summary>
    <Field label="Arquivo Excel (.xlsx)" hint="As colunas Usuário alterou e Exibir aceitam SIM, NÃO e PENDENTE.">
      <input type="file" accept=".xlsx" disabled={busy || loading} onChange={e=>{setFile(e.target.files?.[0]);setPreview(undefined);}} />
    </Field>
    <Button variant="ghost" busy={loading} disabled={busy || !file} onClick={()=>void inspect()}>Conferir prévia</Button>
    {preview && <>
      <p role="status">{preview.changes.length} alteração(ões) para aplicar · {preview.unchanged} sem alteração.</p>
      {!!preview.changes.length && <>
        <Grid rows={preview.changes.slice((page-1)*20,page*20)} cols={[
          ['Usuário da origem','sourceUser'], ['Anterior',r=>ruleLabel(r.previousClassification)],
          ['Novo',r=>ruleLabel(r.classification)], ['Revisão',r=>r.needsReview?'Pendente':'Concluída'],
        ]}/>
        {preview.changes.length>20 && <Pager page={page} total={preview.changes.length} size={20} set={setPage}/>}
        <Button busy={busy} disabled={loading} onClick={()=>void run(async()=>{
          await upload(preview.previewHash);
          setPreview(undefined);
        },'Regras da planilha aplicadas.')}>Confirmar {preview.changes.length} alteração(ões)</Button>
      </>}
    </>}
  </details>;
}
