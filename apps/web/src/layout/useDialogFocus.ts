import {useEffect,useRef,type RefObject} from 'react';

const dialogs: HTMLElement[] = [];
let bodyOverflow = '';
const focusable = 'button,a[href],input,select,textarea,summary,[contenteditable=true],[tabindex]';

export function useDialogFocus(ref: RefObject<HTMLElement|null>, open:boolean, onClose:()=>void) {
  const close=useRef(onClose);
  close.current=onClose;
  useEffect(()=>{
    const dialog=ref.current;
    if(!open||!dialog)return;
    const previous=document.activeElement;
    if(!dialogs.length){
      bodyOverflow=document.body.style.overflow;
      document.body.style.overflow='hidden';
    }
    dialogs.push(dialog);
    const targets=()=>[...dialog.querySelectorAll<HTMLElement>(focusable)].filter(node=>
      node.tabIndex>=0&&!node.matches(':disabled')&&!node.closest('[inert],[aria-hidden=true]')&&
      node.getClientRects().length>0&&getComputedStyle(node).visibility==='visible',
    );
    const top=()=>dialogs.at(-1)===dialog;
    const focusFirst=()=> (targets()[0]||dialog).focus({preventScroll:true});
    const onKeyDown=(event:KeyboardEvent)=>{
      if(!top()||event.defaultPrevented)return;
      if(event.key==='Escape'){
        event.preventDefault();
        event.stopImmediatePropagation();
        close.current();
      }
      if(event.key==='Tab'){
        const items=targets(),first=items[0],last=items.at(-1);
        if(!items.length||!items.includes(document.activeElement as HTMLElement)||
          (event.shiftKey?document.activeElement===first:document.activeElement===last)){
          event.preventDefault();
          (event.shiftKey?last||dialog:first||dialog).focus();
        }
      }
    };
    const onFocus=(event:FocusEvent)=>{
      if(top()&&event.target instanceof Node&&!dialog.contains(event.target))focusFirst();
    };
    document.addEventListener('keydown',onKeyDown);
    document.addEventListener('focusin',onFocus);
    focusFirst();
    return ()=>{
      const wasTop=top();
      const index=dialogs.indexOf(dialog);
      if(index>=0)dialogs.splice(index,1);
      document.removeEventListener('keydown',onKeyDown);
      document.removeEventListener('focusin',onFocus);
      if(!dialogs.length)document.body.style.overflow=bodyOverflow;
      if(wasTop&&previous instanceof HTMLElement&&previous.isConnected)
        previous.focus({preventScroll:true});
    };
  },[ref,open]);
}
