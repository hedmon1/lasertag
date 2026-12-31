// Opens recorded video and hands out its pictures in order. Phones can only keep a few opened
// pictures at once, so it opens the next one only when it's needed.
import type { Footage } from './kill.ts';

/** What the camera saw at a moment: the picture before it, the one after, and how far between (0 to 1). */
export interface Moment {
  before: VideoFrame;
  after: VideoFrame | null;
  part: number;
}

export class Film {
  private footage: Footage;
  private decoder: VideoDecoder;
  private opened: VideoFrame[] = [];
  private fed = 0;
  private ended = false;
  private failed: Error | null = null;
  private wake: () => void = () => {};
  private before: VideoFrame | null = null;
  private after: VideoFrame | null = null;

  /** `from`: nothing before this will be asked for (ms), so it needn't be opened. */
  constructor(footage: Footage, from = -Infinity) {
    this.footage = footage;
    this.fed = Math.max(0, footage.chunks.findLastIndex((c) => c.key && c.at <= from));
    this.decoder = new VideoDecoder({
      output: (frame) => {
        this.opened.push(frame);
        this.wake();
      },
      error: (e) => {
        this.failed = e;
        this.wake();
      },
    });
    this.decoder.configure({ ...footage.config, optimizeForLatency: true });
  }

  /** The moment at `now` (ms). Ask for later and later ones: it can't go back. */
  async at(now: number): Promise<Moment> {
    this.before ??= await this.next();
    if (!this.before) throw this.failed ?? new Error('The recording is empty');
    this.after ??= await this.next();
    while (this.after && this.after.timestamp / 1000 <= now) {
      this.before.close();
      this.before = this.after;
      this.after = await this.next();
    }
    const from = this.before.timestamp / 1000, to = this.after ? this.after.timestamp / 1000 : from;
    return { before: this.before, after: this.after, part: to > from ? Math.min(1, Math.max(0, (now - from) / (to - from))) : 0 };
  }

  private async next(): Promise<VideoFrame | null> {
    const { chunks } = this.footage;
    while (!this.opened.length) {
      if (this.failed) throw this.failed;
      if (this.fed < chunks.length) this.decoder.decode(chunks[this.fed++].data);
      else if (this.ended) return null;
      else {
        // Whatever the decoder was still holding back.
        this.ended = true;
        await this.decoder.flush();
        continue;
      }
      // Some decoders want several pictures before they give the first one, so don't wait long.
      await new Promise<void>((done) => {
        const timer = setTimeout(done, 30);
        this.wake = () => {
          clearTimeout(timer);
          done();
        };
      });
    }
    return this.opened.shift()!;
  }

  close() {
    for (const f of [this.before, this.after, ...this.opened]) f?.close();
    this.before = this.after = null;
    this.opened = [];
    if (this.decoder.state !== 'closed') this.decoder.close();
  }
}
