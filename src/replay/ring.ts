// The last few seconds of video, still compressed. A compressed video can only be opened at a
// key frame, so what's kept (and what's handed out) always starts with one.

/** One compressed picture, and when the camera showed it (performance.now(), ms). */
export interface Shown<T> {
  at: number;
  key: boolean;
  data: T;
}

export class Ring<T> {
  private items: Shown<T>[] = [];
  private keepMs: number;

  constructor(keepMs: number) {
    this.keepMs = keepMs;
  }

  /** Adds the newest picture and lets go of the ones nobody can ask for any more. */
  push(item: Shown<T>) {
    // Nothing before the first key frame can be opened.
    if (!this.items.length && !item.key) return;
    this.items.push(item);
    const from = this.keyBefore(item.at - this.keepMs);
    if (from > 0) this.items.splice(0, from);
  }

  /** Everything needed to show the time from `from` to `to`. */
  between(from: number, to: number): Shown<T>[] {
    const end = this.items.findIndex((x) => x.at > to);
    return this.items.slice(this.keyBefore(from), end < 0 ? undefined : end);
  }

  get newest(): number {
    return this.items.at(-1)?.at ?? -Infinity;
  }

  get length(): number {
    return this.items.length;
  }

  clear() {
    this.items = [];
  }

  /** The last key frame at or before this time, or the oldest one there is. */
  private keyBefore(at: number): number {
    return Math.max(0, this.items.findLastIndex((x) => x.key && x.at <= at));
  }
}
