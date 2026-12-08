import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import type { Row } from './common';

function chime(context: AudioContext) {
  const tone = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime;
  tone.frequency.setValueAtTime(660, start);
  tone.frequency.setValueAtTime(880, start + 0.16);
  gain.gain.setValueAtTime(0.1, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.45);
  tone.connect(gain).connect(context.destination);
  tone.start(start);
  tone.stop(start + 0.45);
  tone.onended = () => { tone.disconnect(); gain.disconnect(); };
}

export function ArrivalSound({ trips, storageKey }: { trips: Row[]; storageKey: string }) {
  const audio = useRef<AudioContext | null>(null);
  const [saved] = useState(() => {
    try {
      const data = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      if (Number.isFinite(data?.since) && Array.isArray(data.seen)) return data as {since:number;seen:string[]};
    } catch { /* Session storage can be unavailable in private browsing. */ }
    return {since:0, seen:[] as string[]};
  });
  const seen = useRef(new Set(saved.seen));
  const [since, setSince] = useState(saved.since);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState('');
  function persist(start:number) {
    try { sessionStorage.setItem(storageKey, JSON.stringify({since:start, seen:[...seen.current]})); }
    catch { setMessage('Este navegador não permitiu salvar o aviso para a próxima recarga.'); }
  }
  useEffect(() => {
    if (!since) return;
    const context = audio.current ?? new AudioContext();
    audio.current = context;
    const sync = () => setReady(context.state === 'running');
    const resume = () => { if (context.state === 'suspended') void context.resume().catch(sync); };
    context.addEventListener('statechange',sync);
    sync();
    resume();
    window.addEventListener('click',resume);
    window.addEventListener('keydown',resume);
    return () => {
      window.removeEventListener('click',resume);
      window.removeEventListener('keydown',resume);
      context.removeEventListener('statechange',sync);
      void context.close();
      audio.current=null;
    };
  }, [since]);
  useEffect(() => {
    if (!since || !ready || audio.current?.state !== 'running') return;
    const arrivals: string[] = [];
    for (const row of trips) {
      const at = Date.parse(row.arrivedAt);
      const key = row.trip + '/' + at;
      if (!Number.isFinite(at) || at < since || seen.current.has(key)) continue;
      seen.current.add(key);
      const plate = row.trailer1 || row.trailer || row.trailers?.[0];
      arrivals.push('Chegada registrada em Salvador. ' + (plate ? 'Carreta ' + plate + ', ' : '') + 'viagem ' + row.trip + '.');
    }
    if (!arrivals.length) return;
    persist(since);
    chime(audio.current);
    const notice = arrivals.join(' ');
    setMessage(notice);
    if ('speechSynthesis' in window) {
      const speech = new SpeechSynthesisUtterance(notice);
      speech.lang = 'pt-BR';
      window.speechSynthesis.speak(speech);
    }
  }, [trips, since, ready]);

  async function toggle() {
    if (since) { setSince(0); setReady(false); setMessage(''); seen.current.clear(); persist(0); return; }
    try {
      const context = audio.current ?? new AudioContext();
      audio.current = context;
      await context.resume();
      chime(context);
      const start=Date.now();
      persist(start);
      setSince(start);
      setMessage('');
    } catch { setMessage('O navegador não conseguiu ativar o áudio.'); }
  }
  const label=since ? 'Desativar som de chegada' : 'Ativar som de chegada';
  return <><button type="button" className="tracking-action" aria-label={label} title={label} aria-pressed={Boolean(since)} onClick={toggle}>
    {since ? <Volume2 size={16}/> : <VolumeX size={16}/>}
    {since ? 'Som ligado' : 'Ativar som'}
  </button>{(message || (since > 0 && !ready)) && <p className="tracking-audio-status" role="status">{message || 'Clique no painel para liberar o áudio do navegador.'}</p>}</>;
}
