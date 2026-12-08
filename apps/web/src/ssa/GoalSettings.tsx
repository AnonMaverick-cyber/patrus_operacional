import {useState} from 'react';
import {save} from '../api';
import {Button, Field, Modal} from '../ui';
import {useWrite} from './common';

export type MetricKey = 'completed'|'volumes'|'volumesPerHour'|'unloadMinutes'|'yardMinutes'|'released';
export type MetricDefinition = {key: MetricKey; label: string; unit: string; formula: string};
export type Goal = {metric: MetricKey; target: number; direction: 'atLeast'|'atMost'};

function GoalFields({metric, goal}: {metric: MetricDefinition; goal?: Goal}) {
  const [enabled, setEnabled] = useState(Boolean(goal));
  return <fieldset>
    <legend>{metric.label}</legend>
    <label><input type="checkbox" name={metric.key+'-enabled'} checked={enabled}
      onChange={event=>setEnabled(event.target.checked)}/>Acompanhar esta meta</label>
    <Field label={'Meta · '+metric.unit}><input name={metric.key} type="number" min={0}
      max={100000000} step="any" required={enabled} disabled={!enabled} defaultValue={goal?.target??''}/></Field>
    <Field label="Critério"><select name={metric.key+'-direction'} disabled={!enabled} defaultValue={goal?.direction||'atLeast'}>
      <option value="atLeast">Pelo menos</option><option value="atMost">Até</option>
    </select></Field>
  </fieldset>;
}

export function GoalSettings({definitions, goals, close}: {definitions: MetricDefinition[]; goals: Goal[]; close: ()=>void}) {
  const {run, busy} = useWrite();
  return <Modal title="Metas operacionais" wide onClose={close}>
    <form className="ssa-form" onSubmit={event=>{
      event.preventDefault();
      const form=new FormData(event.currentTarget);
      void run(async()=>{
        const values=definitions.filter(metric=>form.get(metric.key+'-enabled')==='on').map(metric=>{
          const raw=String(form.get(metric.key)??'').trim();
          if(!raw || !Number.isFinite(Number(raw)))throw new Error('Informe a meta de '+metric.label+'.');
          return {metric:metric.key,target:Number(raw),direction:form.get(metric.key+'-direction')};
        });
        await save('/ssa/productivity/goals',values);
        close();
      },'Metas atualizadas.');
    }}>
      {definitions.map(metric=><GoalFields key={metric.key} metric={metric} goal={goals.find(goal=>goal.metric===metric.key)}/>)}
      <Button busy={busy}>Salvar metas</Button>
    </form>
  </Modal>;
}
