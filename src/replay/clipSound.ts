// The clip's sound: everything you heard, played again by the game's own sounds and slowed down
// with the picture. No music and no microphone.
import { renderSounds } from '../ui/sound.ts';
import { soundsFor, type Kill } from './kill.ts';
import { matchTimeAt, type Timeline } from './timeline.ts';

const RATE = 48000;
export async function clipSound(kill: Kill, tl: Timeline): Promise<AudioBuffer> {
  const length = (matchTimeAt(tl, tl.freezeAt) - tl.from) / 1000;
  const [match, confirm] = await Promise.all([renderSounds(soundsFor(kill, tl), length + 0.1, RATE), renderSounds([['kill', 0]], 1.5, RATE)]);
  const off = new OfflineAudioContext(2, Math.ceil(tl.duration * RATE), RATE);
  // The game plays right up to full scale, and compressing a gunshot pushes its peak a third past that.
  const out = off.createGain();
  out.gain.value = 0.7;
  out.connect(off.destination);

  // Changes speed exactly as the picture does.
  const src = off.createBufferSource();
  src.buffer = match;
  const [[, first], ...rest] = tl.speeds;
  src.playbackRate.setValueAtTime(first, 0);
  for (const [t, speed] of rest) src.playbackRate.linearRampToValueAtTime(speed, t);
  const fade = off.createGain();
  fade.gain.setValueAtTime(1, Math.max(0, tl.freezeAt - 0.2));
  fade.gain.linearRampToValueAtTime(0, tl.freezeAt);
  src.connect(fade).connect(out);
  src.start(0);
  src.stop(tl.freezeAt);

  // The kill's own sound, as ELIMINATED lands on the freeze frame.
  const stamp = off.createBufferSource();
  stamp.buffer = confirm;
  stamp.connect(out);
  stamp.start(tl.freezeAt);
  return off.startRendering();
}
