import { useState } from 'react';
import { save } from '../api';
import { Button, Field, useFeedback } from '../ui';
import { Grid, Pager, useWrite } from './common';

const labels = {SIM:'SIM', NAO:'NÃO', UNCLASSIFIED:'Sem classificação'};
export type Classification = keyof typeof labels;
export const ruleLabel = (value:Classification) => labels[value];

type Preview = {
  previewHash:string;
  changes:{sourceUser:string; previousClassification:Classification; classification:Classification; previousReview:boolean}[];
  unchanged:number;
};

export function SchedulingRulesLegacy() {
  const [text,setText] = useState('');
  const [preview,setPreview] = useState<Preview>();
  const [loading,setLoading] = useState(false);
  const [page,setPage] = useState(1);
  const {busy,run} = useWrite();
  const {toast} = useFeedback();
  const path = '/ssa/scheduling-rules/legacy';
  async function inspect() {
    setLoading(true);
    try {
      setPreview(await save(path,{text}));
      setPage(1);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'Falha ao conferir a planilha.',true);
    } finally { setLoading(false); }
  }
  return <details className="panel ssa-block">
    <summary>Migrar controle SIM/NÃO da planilha</summary>
    <Field label="Usuário alterou e Exibir" hint="Cole as duas colunas da tabela UsuariosAgendamento, com ou sem o cabeçalho.">
      <textarea rows={5} value={text} disabled={busy || loading} onChange={e=>{setText(e.target.value);setPreview(undefined);}} />
    </Field>
    <Button variant="ghost" busy={loading} disabled={busy || !text.trim()} onClick={()=>void inspect()}>Conferir prévia</Button>
    {preview && <>
      <p role="status">{preview.changes.length} alteração(ões) para aplicar · {preview.unchanged} sem alteração.</p>
      {!!preview.changes.length && <>
        <Grid rows={preview.changes.slice((page-1)*20,page*20)} cols={[
          ['Usuário da origem','sourceUser'], ['Anterior',r=>ruleLabel(r.previousClassification)],
          ['Novo',r=>ruleLabel(r.classification)], ['Revisão',r=>r.previousReview?'Será concluída':'Concluída'],
        ]}/>
        {preview.changes.length>20 && <Pager page={page} total={preview.changes.length} size={20} set={setPage}/>}
        <Button busy={busy} disabled={loading} onClick={()=>void run(async()=>{
          await save(path,{text,previewHash:preview.previewHash});
          setPreview(undefined);setText('');
        },'Regras da planilha aplicadas.')}>Confirmar {preview.changes.length} alteração(ões)</Button>
      </>}
    </>}
  </details>;
}
