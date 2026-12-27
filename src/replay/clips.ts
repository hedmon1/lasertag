// Your last ten kills with their clips and stickers, in memory until the page closes. A clip is
// made after the match, one at a time, so it never slows the game down. A sticker is made when
// you open it.
import { useSyncExternalStore } from 'react';
import { cleanCaption } from '../game/captions.ts';
import type { Kill } from './kill.ts';

/** Something to share, and an address to show it from. */
export interface Made {
  file: File;
  url: string;
}

export interface Clip {
  kill: Kill;
  /** It won the match, so it says FINAL KILL. */
  final: boolean;
  /** What the clip and the sticker say, '' for nothing. */
  caption: string;
  /** 'none': this phone didn't record it, so there's only the photo. */
  state: 'none' | 'waiting' | 'making' | 'ready' | 'failed';
  /** 0 to 1 while it's being made. */
  progress: number;
  video: Made | null;
  /** 'none' until it's opened. `progress` is the cut-out AI's download, the first time. */
  sticker: { state: 'none' | 'making' | 'failed'; progress: number } | ({ state: 'ready' } & Made);
}

const KEEP = 10;

const made = (file: File): Made => ({ file, url: URL.createObjectURL(file) });

/** Frees what was made. */
function forget({ video, sticker }: Clip) {
  if (video) URL.revokeObjectURL(video.url);
  if (sticker.state === 'ready') URL.revokeObjectURL(sticker.url);
}

class Clips {
  /** Newest first. */
  private list: Clip[] = [];
  private listeners = new Set<() => void>();
  private making: AbortController | null = null;

  all = () => this.list;

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  };

  add(kill: Kill) {
    const clip: Clip = { kill, final: false, caption: kill.captions[0] ?? '', state: kill.footage ? 'waiting' : 'none', progress: 0, video: null, sticker: { state: 'none', progress: 0 } };
    const list = [clip, ...this.list].sort((a, b) => b.kill.at - a.kill.at);
    list.slice(KEEP).forEach(forget);
    this.set(list.slice(0, KEEP));
  }

  /**
   * Gets the code for clips and stickers before the match, not after it: a release in between
   * would take it away, and with it the kills.
   */
  prepare() {
    import('./compose.ts').then((m) => m.loadEncoder()).catch(() => {});
    import('./sticker.ts').catch(() => {});
  }

  /** Makes this clip, unless it's made or another one is on the way. */
  async make(id: string) {
    const clip = this.list.find((c) => c.kill.id === id), footage = clip?.kill.footage;
    if (!clip || !footage || this.making || clip.state === 'ready') return;
    const stop = (this.making = new AbortController());
    this.update(id, { state: 'making', progress: 0 });
    try {
      const { compose } = await import('./compose.ts');
      const file = await compose({ ...clip.kill, footage }, { final: clip.final, caption: clip.caption, signal: stop.signal, onProgress: (progress) => this.update(id, { progress }) });
      stop.signal.throwIfAborted();
      this.update(id, { state: 'ready', progress: 1, video: made(file) });
    } catch (e) {
      if (!stop.signal.aborted) console.warn('The clip could not be made', e);
      this.update(id, { state: stop.signal.aborted ? 'waiting' : 'failed', progress: 0 });
    } finally {
      this.making = null;
      this.set([...this.list]);
    }
  }

  /** Makes this kill's sticker, unless it's made or on the way. */
  async stick(id: string) {
    const clip = this.list.find((c) => c.kill.id === id), portrait = clip?.kill.portrait;
    if (!clip || !portrait || clip.sticker.state === 'making' || clip.sticker.state === 'ready') return;
    this.update(id, { sticker: { state: 'making', progress: 0 } });
    try {
      const { makeSticker } = await import('./sticker.ts');
      const { file } = await makeSticker(clip.kill, portrait, clip.caption, (progress) => this.update(id, { sticker: { state: 'making', progress } }));
      // The caption changed meanwhile: this one is out of date.
      const now = this.list.find((c) => c.kill.id === id);
      this.update(id, { sticker: now?.caption === clip.caption ? { state: 'ready', ...made(file) } : { state: 'none', progress: 0 } });
    } catch (e) {
      console.warn('The sticker could not be made', e);
      this.update(id, { sticker: { state: 'failed', progress: 0 } });
    }
  }

  /** Changes what it says. The clip and the sticker are made again with it. */
  setCaption(id: string, text: string) {
    const clip = this.list.find((c) => c.kill.id === id), caption = cleanCaption(text);
    if (!clip || clip.caption === caption) return;
    if (clip.state === 'making') this.making?.abort();
    forget(clip);
    const { sticker } = clip;
    this.update(id, { caption, state: clip.state === 'none' ? 'none' : 'waiting', progress: 0, video: null, sticker: sticker.state === 'making' ? sticker : { state: 'none', progress: 0 } });
  }

  /** Marks the kill that won the match. Only before its clip is made: the banner is part of it. */
  markFinal(id: string) {
    const clip = this.list.find((c) => c.kill.id === id);
    if (clip && !clip.final && (clip.state === 'waiting' || clip.state === 'none')) this.update(id, { final: true });
  }

  get busy(): boolean {
    return !!this.making;
  }

  /** A match is starting: whatever is being made can wait, and the cut-out AI can go. */
  pause() {
    this.making?.abort();
    if (this.list.some((c) => c.sticker.state !== 'none')) import('../detect/cutter.ts').then((m) => m.closeCutter(), () => {});
  }

  private update(id: string, change: Partial<Clip>) {
    this.set(this.list.map((c) => (c.kill.id === id ? { ...c, ...change } : c)));
  }

  private set(list: Clip[]) {
    this.list = list;
    for (const fn of this.listeners) fn();
  }
}

export const clips = new Clips();

/** Your clips, newest first. */
export function useClips(): Clip[] {
  return useSyncExternalStore(clips.subscribe, clips.all);
}
