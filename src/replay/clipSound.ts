// The sound of a clip or a killcam: everything you heard, played again by the game's own sounds and
// slowed down with the picture. No music and no microphone.
import { renderSounds } from '../ui/sound.ts';
import { soundsFor, type Kill } from './kill.ts';
import { matchTimeAt, speedAt, takesLength, type Take, type Timeline } from './timeline.ts';

const RATE = 48000;

/** For the clip: once through, then the freeze frame and the end card. */
export const clipSound = (kill: Kill, tl: Timeline) => soundOf(kill, tl, [{ from: 0, to: tl.freezeAt, speed: 1, close: false }], tl.duration);

/** For the killcam: both takes, then ELIMINATED. */
export const takesSound = (kill: Kill, tl: Timeline, takes: Take[]) => soundOf(kill, tl, takes, takesLength(takes) + 1.5);

async function soundOf(kill: Kill, tl: Timeline, takes: Take[], duration: number): Promise<AudioBuffer> {
  const heardAt = (t: number) => (matchTimeAt(tl, t) - tl.from) / 1000;
  const [match, confirm] = await Promise.all([renderSounds(soundsFor(kill, tl), heardAt(tl.freezeAt) + 0.1, RATE), renderSounds([['kill', 0]], 1.5, RATE)]);
  const off = new OfflineAudioContext(2, Math.ceil(duration * RATE), RATE);
  // The game plays right up to full scale, and compressing a gunshot pushes its peak a third past that.
  const out = off.createGain();
  out.gain.value = 0.7;
  out.connect(off.destination);

  let at = 0;
  for (const [i, { from, to, speed }] of takes.entries()) {
    const end = at + (to - from) / speed;
    // Changes speed exactly as the picture does.
    const src = off.createBufferSource();
    src.buffer = match;
    src.playbackRate.setValueAtTime(speedAt(tl, from) * speed, at);
    for (const [t] of tl.speeds) if (t > from && t < to) src.playbackRate.linearRampToValueAtTime(speedAt(tl, t) * speed, at + (t - from) / speed);
    src.playbackRate.linearRampToValueAtTime(speedAt(tl, to) * speed, end);
    const fade = off.createGain(), fadeS = i === takes.length - 1 ? 0.2 : 0.06;
    fade.gain.setValueAtTime(1, Math.max(at, end - fadeS));
    fade.gain.linearRampToValueAtTime(0, end);
    src.connect(fade).connect(out);
    src.start(at, heardAt(from));
    src.stop(end);
    at = end;
  }

  // The kill's own sound, as ELIMINATED lands on the freeze frame.
  const stamp = off.createBufferSource();
  stamp.buffer = confirm;
  stamp.connect(out);
  stamp.start(at);
  return off.startRendering();
}
