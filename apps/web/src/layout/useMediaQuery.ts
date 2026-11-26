import {useCallback,useSyncExternalStore} from 'react';

export function useMediaQuery(query:string) {
  const subscribe=useCallback((onChange:()=>void)=>{
    const media=window.matchMedia(query);
    media.addEventListener('change',onChange);
    return ()=>media.removeEventListener('change',onChange);
  },[query]);
  return useSyncExternalStore(subscribe,()=>window.matchMedia(query).matches,()=>false);
}

export function useOnline() {
  const subscribe=useCallback((onChange:()=>void)=>{
    window.addEventListener('online',onChange);
    window.addEventListener('offline',onChange);
    return ()=>{
      window.removeEventListener('online',onChange);
      window.removeEventListener('offline',onChange);
    };
  },[]);
  return useSyncExternalStore(subscribe,()=>navigator.onLine,()=>true);
}
