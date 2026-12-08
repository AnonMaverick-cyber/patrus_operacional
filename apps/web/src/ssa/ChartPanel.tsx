import {useEffect, useRef, type ReactNode} from 'react';
import './chart-motion.css';

export function ChartPanel({as:Tag='div', className, children}: {
  as?:'div'|'section'|'span'|'li'; className?:string; children:ReactNode;
}) {
  const ref=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    const panel=ref.current;
    if (!panel || !('IntersectionObserver' in window)) return;
    const observer=new IntersectionObserver(entries=>{
      if (entries.some(entry=>entry.isIntersecting)) {
        panel.dataset.chartVisible='true';
        observer.disconnect();
      }
    });
    observer.observe(panel);
    return ()=>observer.disconnect();
  },[]);
  return <Tag ref={(node:HTMLElement|null)=>{ref.current=node;}} className={className}>{children}</Tag>;
}
