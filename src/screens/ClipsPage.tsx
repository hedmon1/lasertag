// The clips people posted, one screen each: swipe up for the next. Watching needs no account. An
// upvote or a comment asks for one the first time (AccountSheet), and then goes through.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowBigUp, Ban, Clapperboard, Ellipsis, EyeOff, Flag, MessageSquare, Play, Send, Share2, Trash2, UserRound, Volume2, VolumeOff } from 'lucide-react';
import { COMMENT_MAX, type ClipComment, type ReportReason } from '../clips/api.ts';
import { hasJoined, useAccount } from '../clips/account.ts';
import { block, useBlocked, useComments, useFeed, useLiveCard, useStarring, useVotes, type FeedClip, type Tab } from '../clips/feed.ts';
import { ClipsError, ask, fileUrl } from '../clips/server.ts';
import { ago, short } from '../clips/text.ts';
import { AccountSheet, Sure } from '../ui/AccountSheet.tsx';
import { GAME_NAME } from '../ui/brand.ts';
import { LinkButton } from '../ui/LinkButton.tsx';
import { clipLink, go } from '../ui/router.ts';
import { Sheet } from '../ui/Sheet.tsx';

/** What's open over the clips. */
type Over = { kind: 'comments' | 'more'; clip: FeedClip } | { kind: 'account'; then?: () => void } | null;

export function ClipsPage({ first }: { first: string | undefined }) {
  const [tab, setTab] = useState<Tab>('top');
  const feed = useFeed(tab, first);
  const me = useAccount();
  const votes = useVotes(me.uid);
  const blocked = useBlocked();
  const list = feed.clips.filter((c) => !(c.by in blocked));
  const [at, setAt] = useState(0);
  const [over, setOver] = useState<Over>(null);
  const [sound, setSound] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setAt(0);
    scroller.current?.scrollTo({ top: 0 });
  }, [tab, first]);
  useEffect(() => {
    if (!feed.end && at >= list.length - 3) feed.more();
  }, [at, list.length, feed.end, feed.more]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 4000);
    return () => clearTimeout(t);
  }, [note]);

  /** Does something that needs an account, after getting one if need be. */
  const signedIn = useCallback((then: () => void) => (hasJoined(me) ? then() : setOver({ kind: 'account', then })), [me]);
  const close = useCallback(() => setOver(null), []);

  return (
    <main className="reel" aria-label="Clips" data-testid="clips-page">
      <header className="reel-bar">
        <button className="btn btn-primary btn-small" onClick={() => go('')}><Play />Play</button>
        <div className="segmented" role="group" aria-label="Order">
          <button aria-pressed={tab === 'top'} title="This week's clips with the most upvotes" onClick={() => setTab('top')}>Top</button>
          <button aria-pressed={tab === 'new'} title="Newest first" onClick={() => setTab('new')}>New</button>
        </div>
        <button className="btn btn-small reel-me" aria-label="Account" onClick={() => setOver({ kind: 'account' })}><UserRound /></button>
      </header>

      <div
        className="reel-list"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setAt(Math.round(el.scrollTop / el.clientHeight));
        }}
      >
        {feed.state === 'loading' && <Words title="Loading" />}
        {feed.state === 'closed' && <Words title="Clips are closed" body="Try again later. Playing still works." />}
        {feed.state === 'ready' && (
          <>
            {feed.gone && <Words title="This clip is gone" body={list.length ? 'It was removed. Swipe up for others.' : 'It was removed.'} />}
            {list.map((c, i) => {
              const n = i + (feed.gone ? 1 : 0);
              return (
                <Item
                  key={c.id} clip={c} on={n === at && over?.kind !== 'account'} near={Math.abs(n - at) <= 1} sound={sound} setSound={setSound} voted={c.id in votes}
                  vote={(up) => signedIn(() => void ask({ do: 'vote', id: c.id, up }).catch((e) => setNote((e as Error).message)))}
                  open={(kind) => setOver({ kind, clip: c })}
                />
              );
            })}
            {feed.end && <Words title={list.length ? "That's all of them" : 'No clips yet'} body="Get a kill, then tap Post on the scoreboard." />}
          </>
        )}
      </div>

      {note && <div className="note reel-note" role="status">{note}</div>}
      {over?.kind === 'account' && <AccountSheet then={over.then} onClose={close} />}
      {over?.kind === 'comments' && <Comments clip={over.clip} onClose={close} />}
      {over?.kind === 'more' && (
        <More
          clip={over.clip}
          onClose={close}
          gone={(what) => {
            feed.drop((c) => c.id === over.clip.id);
            setOver(null);
            setNote(what);
          }}
        />
      )}
    </main>
  );
}

function Words({ title, body }: { title: string; body?: string }) {
  return (
    <section className="reel-item reel-words">
      <h1>{title}</h1>
      {body && <p className="muted">{body}</p>}
      {body && <button className="btn" onClick={() => go('')}><Play />Play</button>}
    </section>
  );
}

interface ItemProps {
  clip: FeedClip;
  on: boolean;
  near: boolean;
  sound: boolean;
  setSound: (on: boolean) => void;
  voted: boolean;
  vote: (up: boolean) => void;
  open: (kind: 'comments' | 'more') => void;
}

function Item({ clip, on, near, sound, setSound, voted, vote, open }: ItemProps) {
  const live = useLiveCard(clip, on), card = live ?? clip;
  const video = useRef<HTMLVideoElement>(null);
  // With reduced motion, nothing plays until it's tapped.
  const [paused, setPaused] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    v.muted = !sound;
    if (!on || paused) {
      v.pause();
      if (!on) v.currentTime = 0;
      return;
    }
    v.play().catch((e: Error) => {
      // Scrolled past before it started. Anything else is the browser, which only starts sound
      // after a tap: without one it plays silently.
      if (e.name === 'AbortError') return;
      v.muted = true;
      setSound(false);
      v.play().catch(() => {});
    });
  }, [on, near, sound, paused, setSound]);

  if (live === null) return <Words title="This clip is gone" body="It was removed." />;
  const poster = fileUrl(card.file, '.jpg');
  return (
    <article className="reel-item" data-testid="feed-clip" data-on={on || undefined}>
      <div className="reel-screen">
        {near ? (
          <video
            ref={video} src={fileUrl(card.file, '.mp4')} poster={poster} playsInline loop muted preload={on ? 'auto' : 'metadata'}
            onClick={() => setPaused(!paused)}
          />
        ) : (
          <img src={poster} alt="" loading="lazy" />
        )}
        {on && paused && <span className="reel-paused" aria-hidden><Play /></span>}
        <button className="reel-sound" aria-label={sound ? 'Sound off' : 'Sound on'} onClick={() => setSound(!sound)}>{sound ? <Volume2 /> : <VolumeOff />}</button>
      </div>
      <div className="reel-side">
        <p className="reel-who"><b>{card.name}</b> <small>{ago(card.at)}</small></p>
        <p className="reel-caption">{card.caption}</p>
        <div className="reel-acts">
          <button className={`btn${voted ? ' btn-primary' : ''}`} aria-pressed={voted} aria-label={`Upvote, ${card.votes}`} onClick={() => vote(!voted)}><ArrowBigUp />{short(card.votes)}</button>
          <button className="btn" aria-label={`Comments, ${card.comments}`} onClick={() => open('comments')}><MessageSquare />{short(card.comments)}</button>
          <LinkButton url={clipLink(clip.id)} text={card.caption || GAME_NAME} icon={<Share2 />}>Share</LinkButton>
          <button className="btn" aria-label="More" onClick={() => open('more')}><Ellipsis /></button>
        </div>
      </div>
    </article>
  );
}

function Comments({ clip, onClose }: { clip: FeedClip; onClose: () => void }) {
  const me = useAccount(), blocked = useBlocked();
  const list = useComments(clip.id)?.filter((c) => !(c.by in blocked));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [joining, setJoining] = useState(false);
  const [about, setAbout] = useState<(ClipComment & { id: string }) | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await ask({ do: 'comment', id: clip.id, text });
      setText('');
    } catch (e) {
      if (e instanceof ClipsError && e.need) setJoining(true);
      else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet title="Comments" tone="cyan" icon={<MessageSquare />} onClose={onClose}>
      <form
        className="comment-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (hasJoined(me)) void send();
          else setJoining(true);
        }}
      >
        <input className="input" aria-label="Your comment" placeholder="Say something" value={text} maxLength={COMMENT_MAX} autoComplete="off" enterKeyHint="send" onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-primary" aria-label="Send" disabled={busy || !text.trim()}><Send /></button>
      </form>
      {error && <div className="error">{error}</div>}
      {!list ? <p className="muted">Loading</p> : !list.length ? <p className="muted">No comments yet.</p> : (
        <ul className="comments">
          {list.map((c) => (
            <li key={c.id}>
              <div className="grow">
                <p className="reel-who"><b>{c.name}</b> <small>{ago(c.at)}</small></p>
                <p>{c.text}</p>
              </div>
              <button className="icon-btn" aria-label={`More about ${c.name}'s comment`} onClick={() => setAbout(c)}><Ellipsis /></button>
            </li>
          ))}
        </ul>
      )}
      {joining && <AccountSheet then={send} onClose={() => setJoining(false)} />}
      {about && <More clip={clip} comment={about} onClose={() => setAbout(null)} gone={() => setAbout(null)} />}
    </Sheet>
  );
}

const REASONS: [ReportReason, string][] = [
  ['me', "I'm in this clip"], ['sexual', 'Nudity or something sexual'], ['bullying', 'Bullying'], ['hate', 'Hate'], ['danger', 'Something dangerous'], ['other', 'Something else'],
];

/** Report, block and remove, for a clip or a comment under it. */
function More({ clip, comment, gone, onClose }: { clip: FeedClip; comment?: ClipComment & { id: string }; gone: (note: string) => void; onClose: () => void }) {
  const me = useAccount();
  const ofMe = clip.id in useStarring();
  const what = comment ? 'comment' : 'clip', by = comment ?? clip;
  const [reporting, setReporting] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = me.uid === by.by, canRemove = mine || ofMe || me.owner || me.uid === clip.by;
  const run = async (work: () => Promise<unknown>, then: () => void) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      then();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title={reporting ? 'Report' : 'More'} tone="yellow" icon={reporting ? <Flag /> : <Ellipsis />} onClose={onClose}>
      {done ? (
        <p>{done}</p>
      ) : reporting ? (
        <>
          <p>What's wrong with this {what}?</p>
          <div className="caption-picks">
            {REASONS.filter(([why]) => !comment || why !== 'me').map(([why, text]) => (
              <button
                key={why} disabled={busy}
                // As this phone, not the account: anyone can report, once each.
                onClick={() => run(() => ask({ do: 'report', id: clip.id, ...(comment ? { comment: comment.id } : {}), why }, 'game'), () => (why === 'me' ? gone("It's hidden until the owner has looked at it.") : setDone("Thanks. After a few reports it's hidden until the owner has looked at it.")))}
              >
                {text}
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          {ofMe && !comment && <p>You're in this clip.</p>}
          <div className="stack">
            {canRemove && <Sure icon={<Trash2 />} sure="Remove it?" disabled={busy} onSure={() => run(() => ask({ do: 'remove', id: clip.id, ...(comment ? { comment: comment.id } : {}) }, mine || me.owner || me.uid === clip.by ? 'account' : 'game'), () => gone('Removed.'))}>Remove</Sure>}
            {!mine && <button className="btn" onClick={() => setReporting(true)}><Flag />Report</button>}
            {!mine && <button className="btn" onClick={() => { block(by.by, by.name); gone(`You won't see ${by.name} any more. Undo it in your account.`); }}><EyeOff />Block {by.name}</button>}
            {me.owner && !mine && <Sure icon={<Ban />} sure="Ban for good?" disabled={busy} onSure={() => run(() => ask({ do: 'ban', uid: by.by }), () => gone('Banned.'))}>Ban</Sure>}
          </div>
          {!comment && <p className="small muted links"><Clapperboard aria-hidden />Clips are made by the game from a real kill.</p>}
        </>
      )}
      {error && <div className="error">{error}</div>}
    </Sheet>
  );
}
