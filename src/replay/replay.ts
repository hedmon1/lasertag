// One match's recording: the camera, and beside it everything the game drew or played over it.
// When a kill lands, `keep` takes what its clip needs.
import { useEffect, useRef } from 'react';
import type { FireResult } from '../game/fire.ts';
import type { AimLock, PersonBox } from '../game/personHit.ts';
import type { CameraRig } from '../ui/CameraView.tsx';
import type { GunLog } from '../ui/Gun.tsx';
import { heardSince } from '../ui/sound.ts';
import { forget } from '../ui/viewmodel/pose.ts';
import { clips } from './clips.ts';
import type { Kill, KillFacts } from './kill.ts';
import { Recorder } from './recorder.ts';
import { CLIP, cropOf, inCrop } from './timeline.ts';

const LOG_MS = 8000;

export class Replay {
  readonly gun: GunLog = { events: [] };
  recorder: Recorder | null = null;
  private zooms: { at: number; zoom: number }[] = [];
  private hits: Kill['hits'] = [];
  private aims: Kill['aims'] = [];

  /** A shot fired at `at` hit someone. */
  hit(at: number, head: boolean) {
    this.hits = [...this.hits.filter((h) => at - h.at < LOG_MS), { at, head }];
  }

  /** What the crosshair is on. */
  aim(lock: AimLock) {
    const at = performance.now();
    if ((this.aims.at(-1)?.lock ?? false) !== lock) this.aims = [...this.aims.filter((a, i, all) => at - a.at < LOG_MS || i === all.length - 1), { at, lock }];
  }

  /** How much closer the player sees the camera than it films (the scope on iPhone). */
  get zoom(): number {
    return this.zooms.at(-1)?.zoom ?? 1;
  }

  set zoom(zoom: number) {
    if (zoom !== this.zoom) this.zooms = [...this.zooms.slice(-20), { at: performance.now(), zoom }];
  }

  /** Where a box in the camera's picture ends up in the clip's, zoomed in as it was at the shot. */
  areaOf(box: PersonBox, shot: Pick<FireResult, 'fireTime' | 'width' | 'height'>) {
    const zoom = this.zooms.findLast((z) => z.at <= shot.fireTime)?.zoom ?? 1;
    return inCrop(box, cropOf(shot.width, shot.height, zoom));
  }

  async keep(facts: KillFacts) {
    const { recorder } = this;
    if (!recorder) return;
    const from = facts.at - CLIP.before, to = facts.at + CLIP.after;
    const footage = await recorder.footage(from, to);
    if (!footage) return;
    const near = (x: { at: number }) => x.at >= from && x.at <= to;
    // What the crosshair was on as the clip starts was decided before it.
    const aimed = this.aims.findLast((a) => a.at < from);
    clips.add({
      ...facts,
      footage,
      gunEvents: forget(this.gun.events.filter((e) => e.at <= to), from - 1000),
      hits: this.hits.filter(near),
      aims: [...(aimed ? [aimed] : []), ...this.aims.filter(near)],
      sounds: heardSince(from).filter(near),
    });
  }
}

/** Records for as long as the match is on screen. */
export function useReplay(rig: CameraRig | null, viewZoom: number): Replay {
  const ref = useRef<Replay | null>(null);
  const replay = (ref.current ??= new Replay());
  useEffect(() => {
    replay.zoom = viewZoom;
  }, [replay, viewZoom]);
  useEffect(() => {
    if (!rig) return;
    const recorder = new Recorder(rig.video, rig.pipeline, () => replay.zoom);
    replay.recorder = recorder;
    // Dev builds expose it for the E2E test.
    if (import.meta.env.DEV) (window as unknown as { __ltRecorder?: Recorder }).__ltRecorder = recorder;
    return () => void recorder.stop();
  }, [rig, replay]);
  return replay;
}
