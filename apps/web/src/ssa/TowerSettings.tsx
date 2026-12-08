import {roleNames} from '../api';
import {Field} from '../ui';
import {Head,Result,WriteForm,useRead} from './common';

const groups = {
  'Atualização e prazos': {
    syncMinutes:'Intervalo de reconciliação (min)',apisulMinutes:'Intervalo Apisul (min)',
    staleMinutes:'Alerta de base desatualizada (min)',deadlineHorizon:'Horizonte de prazos (dias)',
  },
  'Tempos da operação': {
    waitMinutes:'Limite de espera no pátio (min)',yardMinutes:'Espera prevista (min)',
    unloadMinutes:'Descarga prevista (min)',checkMinutes:'Conferência prevista (min)',
    prepareMinutes:'Preparação prevista (min)',driveMinutes:'Deslocamento previsto (min)',
  },
  'Prioridade dos documentos': {
    overdue:'Peso · documento vencido',today:'Peso · vence hoje',tomorrow:'Peso · vence amanhã',
    appointment:'Peso · agendamento próximo',risk:'Peso · risco de atraso',
    day2:'Peso · vence em dois dias',wait:'Peso · espera excedida',occurrence:'Peso · ocorrência crítica',
  },
  'Horários e TV': {
    snapshotTime:'Horário do retrato diário',summaryTime:'Horário do resumo',tvSeconds:'Duração de cada tela da TV (s)',
  },
};
type Settings = Record<string,string|number> & {alerts:boolean;alertRoles:string[]};
const roles=['ADMIN','SUPERVISOR','CHECKER','OPERATOR','DISTRIBUTION','SCHEDULER','VIEWER'];

export function Settings(){
  const query=useRead<Settings>('settings');
  return <><Head title="Configuração da torre"/>
    <Result q={query}>{data=><section className="panel ssa-block">
      <p>Salve os parâmetros da torre abaixo. TV, regras de alertas e resumos possuem formulários próprios nas próximas seções.</p>
      <WriteForm path="settings" method="PATCH" prepare={values=>{
        const body:Record<string,unknown>={};
        for(const fields of Object.values(groups))for(const key of Object.keys(fields)){
          body[key]=key.endsWith('Time')?values[key]:Number(values[key]);
        }
        body.alerts=!!values.alerts;
        body.alertRoles=Object.keys(roleNames).filter(key=>values['recipient-'+key]);
        return body;
      }}>
        {Object.entries(groups).map(([title,fields])=><fieldset key={title}>
          <legend>{title}</legend>
          {Object.entries(fields).map(([key,label])=><Field label={label} key={key}>
            {['apisulMinutes','deadlineHorizon'].includes(key)?
              <select name={key} defaultValue={data[key]}>
                {(key==='apisulMinutes'?[5,10,15,30,60]:[7,15,30]).map(value=><option key={value}>{value}</option>)}
              </select>:
              <input name={key} type={key.endsWith('Time')?'time':'number'} min={key==='tvSeconds'?5:0}
                max={key==='tvSeconds'?120:undefined} step={key.endsWith('Time')?60:1} required defaultValue={data[key]}/>}
          </Field>)}
        </fieldset>)}
        <fieldset><legend>Notificações</legend>
          <label><input type="checkbox" name="alerts" defaultChecked={data.alerts}/> Ativar alertas</label>
          {roles.map(role=><label key={role}><input name={'recipient-'+role} type="checkbox" defaultChecked={data.alertRoles.includes(role)}/>{roleNames[role]}</label>)}
        </fieldset>
      </WriteForm>
    </section>}</Result>
  </>;
}
