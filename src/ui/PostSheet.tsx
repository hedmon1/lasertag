// Posting one of your clips: what goes up, who hears about it, and then the link to it.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Eye, Pencil, Send, Share2, Upload } from 'lucide-react';
import { LIMITS, type PostReply } from '../clips/api.ts';
import { hasJoined, useAccount } from '../clips/account.ts';
import { ClipsError, postClip } from '../clips/server.ts';
import { clips, type Clip } from '../replay/clips.ts';
import { AccountSheet } from './AccountSheet.tsx';
import { GAME_NAME } from './brand.ts';
import { LinkButton } from './LinkButton.tsx';
import { clipLink } from './router.ts';
import { Sheet } from './Sheet.tsx';

/** What was posted since the page opened, by kill. */
let posted: Record<string, PostReply> = {};
const listeners = new Set<() => void>();
const usePosted = () =>
  useSyncExternalStore((fn) => {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  }, () => posted);

export function PostButton({ clip, open }: { clip: Clip; open: (id: string) => void }) {
  const up = usePosted()[clip.kill.id];
  // Without a video there's nothing to post, and the server only takes kills from the last day.
  if (clip.state === 'none' || (!up && Date.now() - clip.kill.when > LIMITS.killAgeMs)) return null;
  return <button className="btn btn-post" onClick={() => open(clip.kill.id)}>{up ? <Eye /> : <Upload />}{up ? 'Posted' : 'Post'}</button>;
}

export function PostSheet({ clip, caption, onClose }: { clip: Clip; caption: (id: string) => void; onClose: () => void }) {
  const { kill, video } = clip;
  const me = useAccount();
  const up = usePosted()[kill.id];
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  // The caption is part of the picture, so a new one means making the clip again.
  useEffect(() => {
    if (clip.state === 'waiting' && !clips.busy) clips.make(kill.id);
  });

  async function send() {
    if (!video) return;
    setProgress(0);
    setError(null);
    try {
      const reply = await postClip(video.file, { code: kill.round.split(':')[0], shot: kill.id, caption: clip.caption, names: [kill.by, kill.target] }, setProgress);
      posted = { ...posted, [kill.id]: reply };
      for (const fn of listeners) fn();
    } catch (e) {
      if (e instanceof ClipsError && e.need) setJoining(true);
      else setError((e as Error).message);
    } finally {
      setProgress(null);
    }
  }

  const sending = progress !== null;
  return (
    <Sheet title="Post" tone="magenta" icon={<Upload />} onClose={onClose}>
      <div className="post-view">
        <div className="clip-screen">
          {video ? <video key={video.url} src={video.url} poster={kill.photo ?? undefined} muted loop autoPlay playsInline /> : kill.photo && <img src={kill.photo} alt="" />}
          {!video && clip.state !== 'failed' && <span className="clip-bar" role="progressbar" aria-label="Making the clip" aria-valuenow={Math.round(clip.progress * 100)}><i style={{ width: `${clip.progress * 100}%` }} /></span>}
        </div>
        <div className="post-side">
          {up ? (
            <>
              <h3>{up.state === 'live' ? "It's up" : 'Almost there'}</h3>
              <p>{up.state === 'live' ? 'Send the link to show it to someone.' : "Someone has to look at this one first. If it's fine, it goes up by itself."}</p>
              {up.state === 'live' && (
                <>
                  <LinkButton className="btn-cyan" url={clipLink(kill.id)} text={clip.caption || GAME_NAME} icon={<Share2 />}>Share link</LinkButton>
                  <a className="btn" href={`#/clips/${kill.id}`}><Eye />Watch it</a>
                </>
              )}
            </>
          ) : (
            <>
              <h3>{clip.caption || 'No caption'}</h3>
              <button className="btn" disabled={sending} onClick={() => caption(kill.id)}><Pencil />Caption</button>
              <p>{kill.target} will be told and can remove it. Anyone can watch it.</p>
              {error && <div className="error">{error}</div>}
              <button className="btn btn-primary" disabled={sending || !video} onClick={() => (hasJoined(me) ? send() : setJoining(true))}>
                <Send />
                {!sending ? 'Post it' : progress < 1 ? `Sending ${Math.round(progress * 100)}%` : 'Checking…'}
              </button>
            </>
          )}
        </div>
      </div>
      {joining && <AccountSheet then={send} onClose={() => setJoining(false)} />}
    </Sheet>
  );
}
