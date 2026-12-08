export function OperationalSummary({text}:{text:string}){
  const sections=(text||'').trim().split(/\r?\n\s*\r?\n/).filter(Boolean);
  return <div className="intel-summary">{sections.map((section,index)=>{
    const [heading,...lines]=section.split(/\r?\n/);
    return <section key={index}><h3>{heading}</h3>{lines.map((line,i)=><p key={i}>{line}</p>)}</section>;
  })}</div>;
}
