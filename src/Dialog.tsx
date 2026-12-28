import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export default function Dialog({title, subtitle, close, children, wide=false}:{title:string;subtitle?:string;close:()=>void;children:ReactNode;wide?:boolean}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const d=ref.current!;d.showModal();
    return ()=>d.close();
  },[]);
  return <dialog className={'og-dialog'+(wide?' wide':'')} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close()}}>
    <header className="dialogHead"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div>
      <button type="button" className="iconBtn" aria-label="Закрыть" onClick={close}><X size={20}/></button>
    </header>
    {children}
  </dialog>
}
