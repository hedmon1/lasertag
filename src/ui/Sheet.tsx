import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

/**
 * What doesn't fit on a menu's first screen, opened over it by a button: settings, all the
 * stats, how to play. Close, Esc or a tap outside closes it, and it scrolls if it has to.
 */
export function Sheet(props: { title: string; tone: 'lime' | 'cyan' | 'yellow' | 'magenta'; icon?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const close = () => ref.current?.close();
  return (
    <dialog ref={ref} className={`sheet tone-${props.tone}`} aria-label={props.title} onClose={props.onClose} onClick={(e) => e.target === ref.current && close()}>
      <div className="sheet-in">
        <div className="panel-bar">
          <h2>{props.icon}{props.title}</h2>
          <button className="sheet-close" onClick={close}><X aria-hidden />Close</button>
        </div>
        <div className="sheet-body">{props.children}</div>
      </div>
    </dialog>
  );
}
