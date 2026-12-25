// Your last ten kills and their clips, in memory until the page closes. A clip is made after the
// match, one at a time, so it never slows the game down.
import { useSyncExternalStore } from 'react';
import type { Kill } from './kill.ts';

export interface Clip {
  kill: Kill;
  /** It won the match, so it says FINAL KILL. */
  final: boolean;
  state: 'waiting' | 'making' | 'ready' | 'failed';
  /** 0 to 1 while it's being made. */
  progress: number;
  /** The finished MP4, and an address to play it from. */
  file: File | null;
  url: string | null;
}

const KEEP = 10;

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
    const clip: Clip = { kill, final: false, state: 'waiting', progress: 0, file: null, url: null };
    const list = [clip, ...this.list].sort((a, b) => b.kill.at - a.kill.at);
    for (const old of list.slice(KEEP)) if (old.url) URL.revokeObjectURL(old.url);
    this.set(list.slice(0, KEEP));
  }

  /** Makes this clip, unless it's made or another one is on the way. */
  async make(id: string) {
    const clip = this.list.find((c) => c.kill.id === id);
    if (!clip || this.making || clip.state === 'ready') return;
    const stop = (this.making = new AbortController());
    this.update(id, { state: 'making', progress: 0 });
    try {
      const { compose } = await import('./compose.ts');
      const file = await compose(clip.kill, { final: clip.final, signal: stop.signal, onProgress: (progress) => this.update(id, { progress }) });
      this.update(id, { state: 'ready', progress: 1, file, url: URL.createObjectURL(file) });
    } catch (e) {
      if (!stop.signal.aborted) console.warn('The clip could not be made', e);
      this.update(id, { state: stop.signal.aborted ? 'waiting' : 'failed', progress: 0 });
    } finally {
      this.making = null;
      this.set([...this.list]);
    }
  }

  /** Marks the kill that won the match. Only before its clip is made: the banner is part of it. */
  markFinal(id: string) {
    const clip = this.list.find((c) => c.kill.id === id);
    if (clip && !clip.final && clip.state === 'waiting') this.update(id, { final: true });
  }

  get busy(): boolean {
    return !!this.making;
  }

  /** A match is starting: whatever is being made can wait. */
  pause() {
    this.making?.abort();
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
