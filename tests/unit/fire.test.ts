import { afterEach, describe, expect, it, vi } from 'vitest';
import { throwFlash } from '../../src/game/fire.ts';
import type { PeoplePipeline } from '../../src/detect/peoplePipeline.ts';
import type { PeopleFrame } from '../../src/game/personHit.ts';

const person = (x: number, y: number, w: number, h: number): PeopleFrame['boxes'] => [{ x, y, w, h, score: 0.9 }];

/** A camera filming upright (1080x1920) that may be turned sideways while the AI is still looking. */
function camera(o: { atPress: PeopleFrame['boxes']; after: PeopleFrame['boxes']; turns: boolean }) {
  const video = { videoWidth: 1080, videoHeight: 1920 };
  const pipeline = {
    frames: [] as PeopleFrame[],
    detectNow() {
      const f: PeopleFrame = { time: performance.now(), pass: 0, boxes: o.atPress };
      this.frames.push(f);
      return f;
    },
    async waitForFrameAfter() {
      if (o.turns) {
        Object.assign(video, { videoWidth: 1920, videoHeight: 1080 });
        this.frames = []; // what the pipeline does when the video reports its new shape
      }
      this.frames.push({ time: performance.now(), pass: 1, boxes: o.after });
    },
  };
  return { pipeline: pipeline as unknown as PeoplePipeline, video: video as unknown as HTMLVideoElement, frameZoom: 1 };
}

describe('turning the phone just after a throw', () => {
  afterEach(() => vi.restoreAllMocks());
  const near = person(300, 400, 400, 1100);

  it('still counts who was in view when it was thrown', async () => {
    expect((await throwFlash(camera({ atPress: near, after: [], turns: true }))).kind).toBe('hit');
  });

  it("ignores frames filmed in the new shape, which don't line up with the throw", async () => {
    expect((await throwFlash(camera({ atPress: [], after: near, turns: true }))).kind).toBe('miss');
  });

  it('counts frames just after the throw when the phone was not turned', async () => {
    expect((await throwFlash(camera({ atPress: [], after: near, turns: false }))).kind).toBe('hit');
  });
});
