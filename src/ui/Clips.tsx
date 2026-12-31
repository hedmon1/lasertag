// Your kills on the scoreboard: the last one (or the one that won) plays by itself, and the rest
// open from a button. Each has a video, if this phone could record it, and a sticker. Nothing
// leaves the phone until you share it.
import { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Clapperboard, Download, Pencil, Play, RotateCcw, Share, Sticker, Swords, Trash2 } from 'lucide-react';
import { CAPTION_MAX, cleanCaption } from '../game/captions.ts';
import { clips, useClips, type Clip, type Made } from '../replay/clips.ts';
import { killLine } from '../replay/kill.ts';
import { useClipsOpen } from '../clips/server.ts';
import { IN_APP, shareFile } from '../native.ts';
import { Sure } from './AccountSheet.tsx';
import { LinkButton } from './LinkButton.tsx';
import { PostButton, PostSheet } from './PostSheet.tsx';
import { SaveButton } from './rounds.tsx';
import { challengeLink } from './router.ts';
import { Sheet } from './Sheet.tsx';

/** Phones have a share sheet, with Save Video and Save Image in it. A laptop just downloads the file. */
const canShare = (file: File) => IN_APP || !!navigator.canShare?.({ files: [file] });

function Give({ made: { file, url } }: { made: Made }) {
  if (!canShare(file)) return <a className="btn btn-cyan" href={url} download={file.name}><Download />Download</a>;
  return <button className="btn btn-cyan" onClick={() => void shareFile(file)}><Share />Share</button>;
}

function ShareButton({ clip }: { clip: Clip }) {
  if (clip.state === 'none') return null;
  if (clip.state === 'failed') return <button className="btn" onClick={() => clips.make(clip.kill.id)}><RotateCcw />Try again</button>;
  if (clip.video) return <Give made={clip.video} />;
  return <button className="btn btn-cyan" disabled><Share />{clip.state === 'making' ? `${Math.round(clip.progress * 100)}%` : 'Waiting'}</button>;
}

function StickerButton({ clip, open }: { clip: Clip; open: (id: string) => void }) {
  if (!clip.kill.portrait) return null;
  return <button className="btn" onClick={() => open(clip.kill.id)}><Sticker />Sticker</button>;
}

function CaptionButton({ clip, open }: { clip: Clip; open: (id: string) => void }) {
  return <button className="btn" onClick={() => open(clip.kill.id)}><Pencil />Caption</button>;
}

function Bar({ done, label }: { done: number; label: string }) {
  return <span className="clip-bar" role="progressbar" aria-label={label} aria-valuenow={Math.round(done * 100)}><i style={{ width: `${done * 100}%` }} /></span>;
}

/** The clip, or its photo and how far along it is. */
function Picture({ clip, sound = false }: { clip: Clip; sound?: boolean }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (clip.video) {
    const { url } = clip.video;
    return <video key={url} src={url} poster={clip.kill.photo ?? undefined} data-testid="clip-video" playsInline loop={!sound} muted={!sound} autoPlay={sound || !still} controls={sound} />;
  }
  if (clip.state === 'none') return clip.kill.photo && <img src={clip.kill.photo} alt="Your kill" data-testid="last-kill" />;
  return (
    <>
      {clip.kill.photo && <img src={clip.kill.photo} alt="" />}
      {clip.state === 'failed' ? <span className="clip-note">The clip didn't work</span> : <Bar done={clip.progress} label="Making the clip" />}
    </>
  );
}
const screenClass = (c: Clip) => `clip-screen${c.state === 'none' ? ' photo' : ''}`;

const about = (c: Clip) => `${c.kill.target}. ${killLine(c.kill)}`;

function About({ clip }: { clip: Clip }) {
  return <p>{clip.kill.target}<small>{killLine(clip.kill)}</small></p>;
}

/**
 * Your kill on the scoreboard's first screen. `finalId` is the one that won the match, if it was
 * yours. Without a kill this round, `fallback` shows instead.
 */
export function ClipCard({ round, finalId, fallback }: { round: string; finalId: string | null; fallback: React.ReactNode }) {
  const all = useClips();
  const mine = all.filter((c) => c.kill.round === round);
  const main = mine.find((c) => c.kill.id === finalId) ?? mine[0];
  const mainId = main?.kill.id;
  useEffect(() => {
    if (finalId) clips.markFinal(finalId);
  }, [all, finalId]);
  const { show, stick, post, sheets } = useKillSheets(all, main);

  if (!main) return fallback;
  return (
    <section className="clip-card" data-testid="clip">
      {main.state === 'none' ? (
        <div className={screenClass(main)}><Picture clip={main} /></div>
      ) : (
        <button className={screenClass(main)} onClick={() => show(mainId!)} aria-label="Play the clip with sound">
          <Picture clip={main} />
          {main.video && <span className="clip-play"><Play aria-hidden /></span>}
        </button>
      )}
      <div className="clip-side">
        <h2>{main.final ? 'Final kill' : 'Your last kill'}</h2>
        <About clip={main} />
        <ShareButton clip={main} />
        {/* One of the two, or it wouldn't fit a small phone. The list has both. */}
        {post && main.state !== 'none' ? <PostButton clip={main} open={post} /> : <StickerButton clip={main} open={stick} />}
        {/* A video opens the list when it's tapped. A photo doesn't. */}
        {(all.length > 1 || main.state === 'none') && <button className="btn" onClick={() => show(mainId!)}><Clapperboard />Kills ({all.length})</button>}
      </div>
      {sheets}
    </section>
  );
}

/**
 * The list of your kills and what opens over it, for any screen. `show`, `stick` and `post` open
 * them; `post` is null where nothing can be posted. `main` is a clip to make before the others.
 */
export function useKillSheets(all: Clip[], main?: Clip) {
  const [open, setOpen] = useState<string | null>(null);
  const [sticker, setSticker] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [posting, setPosting] = useState<string | null>(null);
  // Posting needs an account, and Google doesn't let people sign in inside an app.
  const canPost = useClipsOpen() && !IN_APP;

  // The one on screen is made first; while the list is open, the others follow.
  useEffect(() => {
    if (clips.busy) return;
    // Not all the ones saved before: only the one that's opened.
    const waiting = all.filter((c) => c.state === 'waiting');
    const next = main?.state === 'waiting' ? main : open ? waiting.find((c) => c.kill.id === open) ?? waiting.find((c) => c.kill.footage) : undefined;
    if (next) clips.make(next.kill.id);
  }, [all, main, open]);
  useEffect(() => () => clips.pause(), []);

  const stuck = all.find((c) => c.kill.id === sticker), edited = all.find((c) => c.kill.id === editing), sent = all.find((c) => c.kill.id === posting);
  const sheets = (
    <>
      {open && all.length > 0 && <KillsSheet all={all} open={open} pick={setOpen} sticker={setSticker} caption={setEditing} post={canPost ? setPosting : null} covered={!!stuck || !!edited || !!sent} onClose={() => setOpen(null)} />}
      {stuck && <StickerSheet key={`sticker ${sticker}`} clip={stuck} caption={setEditing} onClose={() => setSticker(null)} />}
      {sent && <PostSheet key={`post ${posting}`} clip={sent} caption={setEditing} onClose={() => setPosting(null)} />}
      {edited && <CaptionSheet key={`caption ${editing}`} clip={edited} onClose={() => setEditing(null)} />}
    </>
  );
  return { show: setOpen, stick: setSticker, post: canPost ? setPosting : null, sheets };
}

function KillsSheet({ all, open, pick, sticker, caption, post, covered, onClose }: { post: ((id: string) => void) | null; all: Clip[]; open: string; pick: (id: string) => void; sticker: (id: string) => void; caption: (id: string) => void; covered: boolean; onClose: () => void }) {
  const clip = all.find((c) => c.kill.id === open) ?? all[0];
  const view = useRef<HTMLDivElement>(null);
  useEffect(() => {
    view.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open]);
  // The sticker and the captions open on top: the video shouldn't be heard from under it.
  useEffect(() => {
    if (covered) view.current?.querySelector('video')?.pause();
  }, [covered]);
  return (
    <Sheet title="Your kills" tone="magenta" icon={<Clapperboard />} onClose={onClose}>
      <div className="clip-view" ref={view}>
        <div className={screenClass(clip)}><Picture clip={clip} sound /></div>
        <div className="clip-side clip-about">
          <div>
            <h3>{clip.final ? 'Final kill' : 'Kill'}</h3>
            <About clip={clip} />
          </div>
          {clip.saved ? <Sure key={clip.kill.id} sure="Delete it?" icon={<Trash2 />} onSure={() => void clips.remove(clip.kill.id)}>Delete</Sure> : <SaveButton key={clip.kill.id} clip={clip} />}
        </div>
        <div className="clip-actions">
          <ShareButton clip={clip} />
          {post && <PostButton clip={clip} open={post} />}
          <StickerButton clip={clip} open={sticker} />
          <CaptionButton clip={clip} open={caption} />
          <LinkButton url={challengeLink(clip.kill.by)} text={`${clip.kill.by} wants a match`} icon={<Swords />}>Challenge</LinkButton>
        </div>
        {all.length > 1 && (
          <div className="clip-row">
            {all.map((c) => (
              <button key={c.kill.id} aria-pressed={c === clip} aria-label={about(c)} onClick={() => pick(c.kill.id)}>
                {c.kill.photo && <img src={c.kill.photo} alt="" />}
                <span>{c.kill.target}</span>
                {c.saved && <Bookmark aria-label="Saved" />}
              </button>
            ))}
          </div>
        )}
        <p className="clip-hint small muted">Saved ones stay on this phone, the rest until you close the page.</p>
      </div>
    </Sheet>
  );
}

function StickerSheet({ clip, caption, onClose }: { clip: Clip; caption: (id: string) => void; onClose: () => void }) {
  const { kill, sticker: s } = clip;
  const fresh = s.state === 'none';
  // Again after a new caption.
  useEffect(() => void (fresh && clips.stick(kill.id)), [kill.id, fresh]);
  return (
    <Sheet title="Sticker" tone="yellow" icon={<Sticker />} onClose={onClose}>
      <div className="sticker-view">
        <div className="sticker-screen">
          {s.state === 'ready' ? (
            <img src={s.url} alt={`${about(clip)}. Sticker`} data-testid="sticker" />
          ) : s.state === 'failed' ? (
            <p>The sticker didn't work. Check your connection.</p>
          ) : (
            <>
              <p>Cutting out {kill.target}</p>
              <Bar done={s.progress} label="Getting the cut-out AI" />
              {!IN_APP && <p className="small muted">The first one downloads 16 MB.</p>}
            </>
          )}
        </div>
        <div className="clip-actions">
          {s.state === 'ready' ? <Give made={s} /> : <button className="btn btn-cyan" disabled={s.state !== 'failed'} onClick={() => clips.stick(kill.id)}>{s.state === 'failed' ? <><RotateCcw />Try again</> : <><Share />Share</>}</button>}
          <CaptionButton clip={clip} open={caption} />
        </div>
        <p className="clip-hint small muted">The checks are see-through, so it sits on top of any chat or photo.</p>
      </div>
    </Sheet>
  );
}

function CaptionSheet({ clip, onClose }: { clip: Clip; onClose: () => void }) {
  const [draft, setDraft] = useState(clip.caption);
  return (
    <Sheet title="Caption" tone="lime" icon={<Pencil />} onClose={onClose}>
      <form
        className="caption-view"
        onSubmit={(e) => {
          e.preventDefault();
          clips.setCaption(clip.kill.id, draft);
          onClose();
        }}
      >
        <div className="caption-picks" role="group" aria-label="Captions">
          {clip.kill.captions.map((text) => (
            <button key={text} type="button" aria-pressed={cleanCaption(draft) === text} onClick={() => setDraft(text)}>{text}</button>
          ))}
        </div>
        <label>
          <span className="label">Or write your own<span className="label-hint">{Math.max(0, CAPTION_MAX - draft.length)} left</span></span>
          <input className="input" value={draft} maxLength={CAPTION_MAX} autoComplete="off" enterKeyHint="done" placeholder="No caption" onChange={(e) => setDraft(e.target.value)} />
        </label>
        <button className="btn btn-primary btn-block"><Check />Use it</button>
      </form>
    </Sheet>
  );
}
