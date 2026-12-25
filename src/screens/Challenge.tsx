// What a challenge link opens: who sent it, what this is, and one button to play. They may not be
// anywhere near, so it makes a new game for you and whoever you play with.
import { House, Play } from 'lucide-react';
import { GAME_NAME } from '../ui/brand.ts';
import { go } from '../ui/router.ts';
import { useNewGame } from '../ui/useNewGame.ts';

export function Challenge({ from }: { from: string }) {
  const g = useNewGame();
  return (
    <main className="page fit join">
      <div className="col">
        <div className="bar">
          <div className="brand">{GAME_NAME}</div>
          <button className="btn btn-quiet btn-small" onClick={() => go('')}><House />Home</button>
        </div>
        <h1>{from || 'Someone'} wants a match</h1>
        <p className="muted">Laser tag with your phone cameras. You need two phones in the same place, and nothing to install.</p>
      </div>

      <div className="col">
        <label>
          <span className="label">
            Your name
            {!g.nameOk && <span className="label-hint">Enter it to play</span>}
          </span>
          <input className="input" value={g.name} maxLength={16} autoComplete="nickname" placeholder="Name" onChange={(e) => g.setName(e.target.value)} />
        </label>
        <button className="btn btn-primary btn-block" disabled={!g.uid || !g.nameOk || g.creating} onClick={g.create}>
          <Play />
          {g.creating ? 'Creating…' : 'Play'}
        </button>
        {g.error && <div className="error">{g.error}</div>}
      </div>
    </main>
  );
}
