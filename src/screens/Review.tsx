// Only for the page's owner: what the picture check wasn't sure about and what was reported, and
// the switch that opens and closes the page.
import { useEffect, useState } from 'react';
import { Ban, Check, House, Trash2, UserRound } from 'lucide-react';
import { onValue, ref } from 'firebase/database';
import type { ReviewItem } from '../clips/api.ts';
import { useAccount } from '../clips/account.ts';
import { ask, fileUrl, useClipsOpen } from '../clips/server.ts';
import { ago } from '../clips/text.ts';
import { clipsConnection } from '../net/firebase.ts';
import { AccountSheet, Sure } from '../ui/AccountSheet.tsx';
import { go } from '../ui/router.ts';

const WHY: Record<ReviewItem['why'], string> = { unsure: "The picture check wasn't sure", me: 'Someone says they are in it', reports: 'Reported by several people' };

export function Review() {
  const me = useAccount(), open = useClipsOpen();
  const [list, setList] = useState<[string, ReviewItem][] | null>(null);
  const [signing, setSigning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (me.owner) return onValue(ref(clipsConnection().db, 'clips/review'), (s) => setList(Object.entries((s.val() as Record<string, ReviewItem>) ?? {}).sort((a, b) => a[1].at - b[1].at)), () => setList([]));
  }, [me.owner]);
  const run = (work: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work.catch((e) => setError((e as Error).message)).finally(() => setBusy(false));
  };

  return (
    <main className="page">
      <div className="bar">
        <div className="brand">Review</div>
        <button className="btn btn-quiet btn-small" onClick={() => go('')}><House />Home</button>
      </div>
      {!me.known ? <p className="muted">Loading</p> : !me.owner ? (
        <>
          <p>Only the owner can use this page.</p>
          {me.uid ? <p className="muted">Your account id: <code data-testid="account-id">{me.uid}</code></p> : <button className="btn" onClick={() => setSigning(true)}><UserRound />Sign in</button>}
        </>
      ) : (
        <>
          <div className="setting">
            <span className="label">Clips page</span>
            <div className="segmented" role="group" aria-label="Clips page">
              <button aria-pressed={open} disabled={busy} onClick={() => run(ask({ do: 'open', open: true }))}>Open</button>
              <button aria-pressed={!open} disabled={busy} onClick={() => run(ask({ do: 'open', open: false }))}>Closed</button>
            </div>
          </div>
          {error && <div className="error">{error}</div>}
          {!list ? <p className="muted">Loading</p> : !list.length ? <p className="muted">Nothing to look at.</p> : list.map(([key, x]) => (
            <article className="review" key={key} data-testid="review-item">
              {x.file && <video src={fileUrl(x.file, '.mp4')} poster={fileUrl(x.file, '.jpg')} controls playsInline loop preload="none" />}
              <div className="stack">
                <h2>{x.kind === 'clip' ? 'Clip' : 'Comment'} by {x.name}</h2>
                <p>{x.text || 'No caption'}</p>
                <p className="small muted">{WHY[x.why]}, {ago(x.at)}. {x.live ? "It's still up: you approved it before." : "It's hidden until you decide."}</p>
                <button className="btn btn-primary" disabled={busy} onClick={() => run(ask({ do: 'review', key, verdict: 'approve' }))}><Check />Approve</button>
                <Sure icon={<Trash2 />} sure="Delete it?" disabled={busy} onSure={() => run(ask({ do: 'review', key, verdict: 'delete' }))}>Delete</Sure>
                <Sure icon={<Ban />} sure="Ban for good?" disabled={busy} onSure={() => run(ask({ do: 'ban', uid: x.by }))}>Ban</Sure>
              </div>
            </article>
          ))}
        </>
      )}
      {signing && <AccountSheet onClose={() => setSigning(false)} />}
    </main>
  );
}
