// Your account on the clips page. It opens by itself when something needs one (posting, a comment,
// an upvote), takes you through signing in and the rules, and then does what you asked for.
import { useEffect, useRef, useState } from 'react';
import { Check, LogOut, Trash2, UserRound } from 'lucide-react';
import { NICKNAME, RULES_VERSION, type ClipState } from '../clips/api.ts';
import { hasJoined, signIn, signInProblem, signOut, useAccount } from '../clips/account.ts';
import { block, useBlocked } from '../clips/feed.ts';
import { ask } from '../clips/server.ts';
import { insideAnApp } from '../clips/text.ts';
import { load } from './storage.ts';
import { Sheet } from './Sheet.tsx';

const STATES: Record<ClipState, string> = { checking: 'Posting', live: 'Up', waiting: 'Waiting to be looked at', hidden: 'Reported, waiting to be looked at', removed: 'Removed', refused: "Can't be posted" };

export function AccountSheet({ then, onClose }: { then?: () => void; onClose: () => void }) {
  const me = useAccount();
  const ready = hasJoined(me);
  // Carry on with what they wanted, once.
  const done = useRef(false);
  useEffect(() => {
    if (!ready || !then || done.current) return;
    done.current = true;
    onClose();
    then();
  }, [ready, then, onClose]);
  return (
    <Sheet title={ready ? 'Account' : 'Sign in'} tone="cyan" icon={<UserRound />} onClose={onClose}>
      {!me.known ? <p className="muted">Loading</p> : me.person?.banned ? <Banned /> : !me.uid ? <SignIn /> : !ready ? <Join /> : <Manage />}
    </Sheet>
  );
}

function Banned() {
  return (
    <>
      <p>This account can't post, comment or upvote any more.</p>
      <button className="btn" onClick={() => signOut()}><LogOut />Sign out</button>
    </>
  );
}

function SignIn() {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <p>You need an account to post, comment and upvote. Playing, watching and saving clips never need one.</p>
      {insideAnApp(navigator.userAgent) ? (
        <p className="note">Google doesn't allow signing in here. Open this page in Safari or Chrome first.</p>
      ) : (
        <button
          className="btn google"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            signIn().catch((e) => setError(signInProblem(e))).finally(() => setBusy(false));
          }}
        >
          <GoogleMark />{busy ? 'Signing in…' : 'Sign in with Google'}
        </button>
      )}
      {error && <div className="error">{error}</div>}
      <p className="small muted">Others see your nickname, never your name, email or photo. <a href="#/privacy" target="_blank">Privacy</a></p>
    </>
  );
}

/** Google's own mark, as it asks for. */
const GoogleMark = () => (
  <svg viewBox="0 0 48 48" aria-hidden>
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

function Nickname({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label>
      <span className="label">Nickname<span className="label-hint">Everyone sees it</span></span>
      <input className="input" value={value} maxLength={NICKNAME.max} autoComplete="nickname" enterKeyHint="done" onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Join() {
  const [name, setName] = useState(() => load('name'));
  const [over13, setOver13] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        ask({ do: 'join', name, over13, rules: RULES_VERSION }).catch((x) => setError((x as Error).message)).finally(() => setBusy(false));
      }}
    >
      <Nickname value={name} onChange={setName} />
      <label className="toggle"><input type="checkbox" checked={over13} onChange={(e) => setOver13(e.target.checked)} />I'm 13 or older</label>
      <label className="toggle"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} /><span>I accept the <a href="#/rules" target="_blank">rules</a> and have read the <a href="#/privacy" target="_blank">privacy page</a></span></label>
      {error && <div className="error">{error}</div>}
      <button className="btn btn-primary btn-block" disabled={busy || !over13 || !agreed || name.trim().length < NICKNAME.min}><Check />{busy ? 'Saving…' : 'Continue'}</button>
    </form>
  );
}

/** A button that asks once more before it does something that can't be undone. */
export function Sure({ children, sure, onSure, icon, disabled }: { children: string; sure: string; onSure: () => void; icon: React.ReactNode; disabled?: boolean }) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    const t = setTimeout(() => setAsked(false), 5000);
    return () => clearTimeout(t);
  }, [asked]);
  return <button type="button" className="btn btn-danger" data-asked={asked || undefined} disabled={disabled} aria-label={asked ? sure : children} onClick={() => (asked ? onSure() : setAsked(true))}>{icon}<span>{asked ? sure : children}</span></button>;
}

function Manage() {
  const { person, owner } = useAccount();
  const [name, setName] = useState(person?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const blocked = Object.entries(useBlocked());
  const posts = Object.entries(person?.posts ?? {}).reverse();
  const run = (work: Promise<unknown>) => {
    setBusy(true);
    setError(null);
    work.catch((e) => setError((e as Error).message)).finally(() => setBusy(false));
  };
  return (
    <>
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          run(ask({ do: 'join', name, over13: true, rules: RULES_VERSION }));
        }}
      >
        <Nickname value={name} onChange={setName} />
        {name.trim() !== person?.name && <button className="btn btn-primary" disabled={busy || name.trim().length < NICKNAME.min}><Check />Save</button>}
      </form>
      {error && <div className="error">{error}</div>}
      {posts.length > 0 && (
        <section>
          <h2>Your clips</h2>
          <ul className="lines">
            {posts.map(([id, state]) => <li key={id}><span>{STATES[state]}</span>{state === 'live' && <a href={`#/clips/${id}`}>Watch</a>}</li>)}
          </ul>
        </section>
      )}
      {blocked.length > 0 && (
        <section>
          <h2>Blocked on this phone</h2>
          <ul className="lines">
            {blocked.map(([uid, who]) => <li key={uid}><span>{who}</span><button className="link" onClick={() => block(uid, undefined)}>Unblock</button></li>)}
          </ul>
        </section>
      )}
      <div className="clip-actions">
        <button className="btn" onClick={() => signOut()}><LogOut />Sign out</button>
        <Sure icon={<Trash2 />} sure="Delete all?" disabled={busy} onSure={() => run(ask({ do: 'leave' }).then(signOut))}>Delete</Sure>
      </div>
      <p className="small muted">Delete removes the account with all its clips, comments and upvotes.</p>
      <p className="small muted links"><a href="#/rules">Rules</a><a href="#/privacy">Privacy</a>{owner && <a href="#/review">Review</a>}</p>
    </>
  );
}
