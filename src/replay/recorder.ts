// Records the camera during a match, so a kill can be played back. It keeps only the last few
// seconds, compressed on the phone and in memory; nothing is saved or sent.
//
// Finding people comes first. If recording slows the AI down, or this phone's video encoder
// doesn't deliver, it drops to a smaller picture, then stops. The game never notices.
import type { PeoplePipeline } from '../detect/peoplePipeline.ts';
import type { Footage } from './kill.ts';
import { load, save } from '../ui/storage.ts';
import { Ring } from './ring.ts';
import { CLIP, cropOf } from './timeline.ts';

/**
 * H.264 Baseline: the simplest kind, which every phone can make and play. Safari could stall on
 * the others until version 27.2.
 */
export const H264 = 'avc1.42E01F';

const SIZES = [
  { width: CLIP.width, height: CLIP.height, bitrate: 6_000_000 },
  { width: 540, height: 960, bitrate: 3_500_000 },
];
/** Enough for a clip, and for the news of the kill to come back from the database. */
const KEEP_MS = 4000;
const KEY_EVERY_MS = 1000;
/** At most 30 pictures a second: a little under, so it takes every one from a 30 fps camera. */
const MIN_GAP_MS = 28;
/** The encoder has this long to deliver its first picture. Starting one cold took 4 s in Chrome on a Mac. */
const FIRST_MS = 6000;
/** No picture from the camera for this long means it's jammed. A cold encoder can hold it up for a few seconds. */
const JAMMED_MS = 8000;
/** Then this phone goes without replays for a week. */
const REST_MS = 7 * 24 * 3600 * 1000;
/** More than this many waiting: the encoder is behind, so skip some. */
const MAX_WAITING = 4;

/** Whether recording costs the AI too much: more than a fifth of the checks it managed without. */
export function slowsTheAI(before: number, now: number): boolean {
  return now < before * 0.8;
}

type State = 'waiting' | 'recording' | 'off';

export class Recorder {
  state: State = 'waiting';
  /** Which of SIZES it's recording at. */
  size = 0;
  /** Between rounds there's nothing to film, and the phone is busy with the replay. */
  resting = false;
  private video: HTMLVideoElement;
  private pipeline: PeoplePipeline;
  private zoom: () => number;
  private ring = new Ring<EncodedVideoChunk>(KEEP_MS);
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d', { alpha: false })!;
  private encoder: VideoEncoder | null = null;
  private config: VideoDecoderConfig | null = null;
  private stopped = false;
  private lastAt = -Infinity;
  private lastKey = -Infinity;
  private firstSent = 0;
  /** When the camera's last picture came, and the last look at it (`watch`). */
  private cameraAt = 0;
  private lookedAt = 0;
  /** Checks a second before recording began, and how many seconds in a row were too slow since. */
  private before = 0;
  private looks = 0;
  private slow = 0;
  private timer = 0;
  private waiters: { at: number; done: () => void }[] = [];

  /** `zoom` is how much closer the player sees the camera than it films (the scope on iPhone). */
  constructor(video: HTMLVideoElement, pipeline: PeoplePipeline, zoom: () => number) {
    this.video = video;
    this.pipeline = pipeline;
    this.zoom = zoom;
    if (!('VideoEncoder' in window) || !('VideoDecoder' in window) || Date.now() < Number(load('replayRests', '0'))) {
      this.state = 'off';
      return;
    }
    this.timer = window.setInterval(this.watch, 1000);
    this.loop();
  }

  /** The video of the time from `from` to `to`, once it has all been recorded (or can't be). */
  async footage(from: number, to: number): Promise<Footage | null> {
    if (this.state === 'recording' && !this.stopped && this.ring.newest < to) {
      await new Promise<void>((done) => {
        this.waiters.push({ at: to, done });
        // The camera can stop without a word (a call, another app).
        setTimeout(done, Math.max(0, to - performance.now()) + 1000);
      });
    }
    const chunks = this.ring.between(from, to);
    return this.config && chunks.length ? { config: this.config, chunks } : null;
  }

  /** The match is over. What was filmed until now can still be asked for. */
  async stop() {
    if (this.stopped) return;
    this.stopped = true;
    clearInterval(this.timer);
    await this.encoder?.flush().catch(() => {});
    this.close();
    this.answer(Infinity);
  }

  private loop = () => {
    if (this.stopped || this.state === 'off') return;
    const v = this.video as HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
    const next = () => {
      this.cameraAt = performance.now();
      this.capture();
      this.loop();
    };
    if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(next);
    else requestAnimationFrame(next);
  };

  private capture() {
    const now = performance.now(), { video, encoder, canvas } = this;
    if (this.stopped || this.resting || !encoder || encoder.state !== 'configured' || now - this.lastAt < MIN_GAP_MS || encoder.encodeQueueSize > MAX_WAITING) return;
    if (!video.videoWidth || video.readyState < 2) return;
    this.lastAt = now;
    const c = cropOf(video.videoWidth, video.videoHeight, this.zoom());
    const keyFrame = now - this.lastKey >= KEY_EVERY_MS;
    if (keyFrame) this.lastKey = now;
    try {
      this.ctx.drawImage(video, c.x, c.y, c.w, c.h, 0, 0, canvas.width, canvas.height);
      const frame = new VideoFrame(canvas, { timestamp: Math.round(now * 1000) });
      encoder.encode(frame, { keyFrame });
      frame.close();
      this.firstSent ||= now;
    } catch {
      this.smaller();
    }
  }

  /** Once a second: start when the AI is up to speed, then see that recording doesn't slow it down. */
  private watch = () => {
    const { fps } = this.pipeline.stats;
    if (this.state === 'waiting') {
      // Two seconds at about the same speed: that's what it manages without us. A speed that
      // never settles isn't worth missing the kills for.
      if (fps > 0 && (Math.abs(fps - this.before) <= 2 || ++this.looks >= 4)) this.start(0);
      this.before = fps;
      return;
    }
    if (this.state !== 'recording') return;
    if (this.jammed()) {
      // Without the camera there's no game. One match lost to that is enough.
      save('replayRests', String(Date.now() + REST_MS));
      return this.giveUp();
    }
    if (!this.firstSent) return;
    if (!this.ring.length && performance.now() - this.firstSent > FIRST_MS) return this.smaller();
    // The page was in the background: no pictures, so nothing to judge.
    if (performance.now() - this.lastAt > 500) return;
    this.slow = slowsTheAI(this.before, fps) ? this.slow + 1 : 0;
    if (this.slow >= 3) this.smaller();
  };

  private async start(size: number) {
    this.state = 'recording';
    this.size = size;
    this.slow = this.firstSent = 0;
    this.lastKey = -Infinity;
    const { width, height, bitrate } = SIZES[size];
    const config: VideoEncoderConfig = { codec: H264, width, height, bitrate, framerate: CLIP.fps, latencyMode: 'realtime', avc: { format: 'avc' } };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config);
      if (this.stopped) return;
      if (!supported) return this.smaller();
      this.canvas.width = width;
      this.canvas.height = height;
      const encoder = new VideoEncoder({
        output: (chunk, meta) => {
          if (this.encoder !== encoder) return;
          if (meta?.decoderConfig) this.config = meta.decoderConfig;
          const at = chunk.timestamp / 1000;
          this.ring.push({ at, key: chunk.type === 'key', data: chunk });
          this.answer(at);
        },
        error: () => this.encoder === encoder && this.smaller(),
      });
      encoder.configure(config);
      this.encoder = encoder;
    } catch {
      this.smaller();
    }
  }

  /** Something is wrong, or too slow: try the next size down, or give up. */
  private smaller() {
    if (this.state !== 'recording' || this.stopped) return;
    this.close();
    // Two sizes don't go in one video.
    this.ring.clear();
    this.config = null;
    if (this.size + 1 < SIZES.length) this.start(this.size + 1);
    else this.giveUp();
  }

  private giveUp() {
    this.state = 'off';
    this.close();
    clearInterval(this.timer);
    this.answer(Infinity);
  }

  /** The camera should be running, and no pictures come. */
  private jammed(): boolean {
    const now = performance.now(), awake = now - this.lookedAt < 1500;
    this.lookedAt = now;
    const track = (this.video.srcObject as MediaStream | null)?.getVideoTracks()[0];
    // In the background, on a call or in another app, the camera rests, and so do timers.
    if (!awake || document.visibilityState !== 'visible' || this.video.paused || track?.muted || track?.readyState === 'ended') {
      this.cameraAt = now;
      return false;
    }
    return now - this.cameraAt > JAMMED_MS;
  }

  private close() {
    const { encoder } = this;
    this.encoder = null;
    if (encoder && encoder.state !== 'closed') encoder.close();
  }

  private answer(at: number) {
    const ready = this.waiters.filter((w) => w.at <= at);
    this.waiters = this.waiters.filter((w) => w.at > at);
    for (const w of ready) w.done();
  }
}
