// Tells you when someone posted a clip of you, on the menus and never in the middle of a match.
import { useState } from 'react';
import { ref, set } from 'firebase/database';
import { Clapperboard, Eye, Trash2 } from 'lucide-react';
import { useStarring } from '../clips/feed.ts';
import { ask, useClipsOpen } from '../clips/server.ts';
import { IN_APP, webPage } from '../native.ts';
import { currentUser, database } from '../net/firebase.ts';
import { Sure } from './AccountSheet.tsx';
import { go } from './router.ts';
import { Sheet } from './Sheet.tsx';

export function StarringNotice() {
  const open = useClipsOpen();
  const list = useStarring(open);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [id, clip] = Object.entries(list).find(([, c]) => !c.seen) ?? [];
  if (!open || !id || !clip) return null;

  const seen = async () => {
    const { uid } = await currentUser();
    await set(ref(database(), `clips/starring/${uid}/${id}/seen`), true).catch(() => {});
  };
  return (
    <Sheet key={id} title="Clip of you" tone="magenta" icon={<Clapperboard />} onClose={seen}>
      <p>{clip.name} posted a clip of you. Anyone can watch it.</p>
      {error && <div className="error">{error}</div>}
      <div className="clip-actions">
        {IN_APP ? (
          <a className="btn btn-cyan" href={webPage(`clips/${id}`)}><Eye />Watch</a>
        ) : (
          <button className="btn btn-cyan" onClick={() => void seen().then(() => go(`clips/${id}`))}><Eye />Watch</button>
        )}
        <Sure
          icon={<Trash2 />}
          sure="Remove it?"
          disabled={busy}
          onSure={() => {
            setBusy(true);
            // The server takes it off the list too, which closes this.
            ask({ do: 'remove', id }, 'game').catch((e) => setError((e as Error).message)).finally(() => setBusy(false));
          }}
        >
          Remove
        </Sure>
      </div>
      <p className="small muted">{IN_APP ? 'After you close this, use Report on the clip to have it hidden.' : 'You can still remove it later, from More on the clip.'} To stop others posting clips of you, open Settings in a lobby.</p>
    </Sheet>
  );
}
