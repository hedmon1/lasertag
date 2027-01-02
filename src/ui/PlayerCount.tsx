// On the home page: how many people have played, and how many have the game open right now.
import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { watchCrowd, type Crowd } from '../net/crowd.ts';
import { onlineText, playedText } from '../net/crowdCount.ts';

export function PlayerCount({ uid }: { uid: string | null }) {
  const [{ played, online }, setCrowd] = useState<Crowd>({ played: null, online: null });
  useEffect(() => (uid ? watchCrowd(setCrowd) : undefined), [uid]);
  // The line keeps its place while the numbers load, so nothing below it jumps.
  return (
    <p className="crowd" data-testid="crowd">
      {!!played && <span><Users aria-hidden />{playedText(played)}</span>}
      {!!online && <span className="crowd-on"><i aria-hidden />{onlineText(online)}</span>}
    </p>
  );
}
