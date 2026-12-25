// Your clips on the scoreboard: the last kill (or the one that won) plays by itself, and the rest
// open from a button. Nothing leaves the phone until you share it.
import { useEffect, useRef, useState } from 'react';
import { Clapperboard, Download, Play, RotateCcw, Share } from 'lucide-react';
import { clips, useClips, type Clip } from '../replay/clips.ts';
import { killLine } from '../replay/kill.ts';
import { Sheet } from './Sheet.tsx';

/** Phones have a share sheet, with Save Video in it. A laptop just downloads the file. */
const canShare = (file: File) => !!navigator.canShare?.({ files: [file] });

function ShareButton({ clip, className = '' }: { clip: Clip; className?: string }) {
  const { state, file, url, kill } = clip;
  if (state === 'failed') return <button className={`btn ${className}`} onClick={() => clips.make(kill.id)}><RotateCcw />Try again</button>;
  if (!file || !url) return <button className={`btn btn-cyan ${className}`} disabled><Share />{state === 'making' ? `${Math.round(clip.progress * 100)}%` : 'Waiting'}</button>;
  if (canShare(file)) {
    return (
      <button
        className={`btn btn-cyan ${className}`}
        // Closing the share sheet counts as an error. It isn't one.
        onClick={() => void navigator.share({ files: [file] }).catch(() => {})}
      >
        <Share />Share
      </button>
    );
  }
  return <a className={`btn btn-cyan ${className}`} href={url} download={file.name}><Download />Save</a>;
}

/** The clip, or its photo and how far along it is. */
function Picture({ clip, sound = false }: { clip: Clip; sound?: boolean }) {
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (clip.url) {
    return <video key={clip.url} src={clip.url} poster={clip.kill.photo ?? undefined} data-testid="clip-video" playsInline loop={!sound} muted={!sound} autoPlay={sound || !still} controls={sound} />;
  }
  return (
    <>
      {clip.kill.photo && <img src={clip.kill.photo} alt="" />}
      {clip.state === 'failed'
        ? <span className="clip-note">The clip didn't work</span>
        : <span className="clip-bar" role="progressbar" aria-label="Making the clip" aria-valuenow={Math.round(clip.progress * 100)}><i style={{ width: `${clip.progress * 100}%` }} /></span>}
    </>
  );
}

const about = (c: Clip) => `${c.kill.target}. ${killLine(c.kill)}`;

function About({ clip }: { clip: Clip }) {
  return <p>{clip.kill.target}<small>{killLine(clip.kill)}</small></p>;
}

/**
 * The clip on the scoreboard's first screen. `finalId` is the kill that won the match, if it was
 * yours. Null when there's no clip from this round (`fallback` shows instead).
 */
export function ClipCard({ round, finalId, fallback }: { round: string; finalId: string | null; fallback: React.ReactNode }) {
  const all = useClips();
  const [open, setOpen] = useState<string | null>(null);
  const mine = all.filter((c) => c.kill.round === round);
  const main = mine.find((c) => c.kill.id === finalId) ?? mine[0];
  const mainId = main?.kill.id;

  // The one on screen is made first; while the list is open, the others follow.
  useEffect(() => {
    if (clips.busy) return;
    if (finalId) clips.markFinal(finalId);
    const next = main?.state === 'waiting' ? main : open ? all.find((c) => c.kill.id === open && c.state === 'waiting') ?? all.find((c) => c.state === 'waiting') : undefined;
    if (next) clips.make(next.kill.id);
  }, [all, main, open, finalId]);
  useEffect(() => () => clips.pause(), []);

  if (!main) return fallback;
  return (
    <section className="clip-card" data-testid="clip">
      <button className="clip-screen" onClick={() => setOpen(mainId!)} aria-label="Play the clip with sound">
        <Picture clip={main} />
        {main.url && <span className="clip-play"><Play aria-hidden /></span>}
      </button>
      <div className="clip-side">
        <h2>{main.final ? 'Final kill' : 'Your last kill'}</h2>
        <About clip={main} />
        <ShareButton clip={main} />
        {all.length > 1 && <button className="btn" onClick={() => setOpen(mainId!)}><Clapperboard />Clips ({all.length})</button>}
      </div>
      {open && <ClipSheet all={all} open={open} pick={setOpen} onClose={() => setOpen(null)} />}
    </section>
  );
}

function ClipSheet({ all, open, pick, onClose }: { all: Clip[]; open: string; pick: (id: string) => void; onClose: () => void }) {
  const clip = all.find((c) => c.kill.id === open) ?? all[0];
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [open]);
  return (
    <Sheet title="Your clips" tone="magenta" icon={<Clapperboard />} onClose={onClose}>
      <div className="clip-view">
        <div className="clip-screen"><Picture clip={clip} sound /></div>
        <div className="clip-side">
          <h3>{clip.final ? 'Final kill' : 'Kill'}</h3>
          <About clip={clip} />
        </div>
        <ShareButton clip={clip} />
        {all.length > 1 && (
          <div className="clip-row" ref={row}>
            {all.map((c) => (
              <button key={c.kill.id} aria-pressed={c === clip} aria-label={about(c)} onClick={() => pick(c.kill.id)}>
                {c.kill.photo && <img src={c.kill.photo} alt="" />}
                <span>{c.kill.target}</span>
              </button>
            ))}
          </div>
        )}
        <p className="clip-hint small muted">Your last 10 kills stay here until you close the page. Share the ones you want to keep.</p>
      </div>
    </Sheet>
  );
}
