// Your name, and making a game with it: for the home screen and a challenge.
import { useState } from 'react';
import { cleanName, createGame } from '../net/game.ts';
import { useUid } from '../net/useGame.ts';
import { savedGun } from './loadout.ts';
import { go } from './router.ts';
import { load, save } from './storage.ts';
import { askForMotion } from './viewmodel/motion.ts';

export function useNewGame() {
  const { uid, error: authError } = useUid();
  const [name, setName] = useState(() => load('name'));
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOk = cleanName(name).length > 0;

  async function create() {
    if (!uid || !nameOk) return;
    askForMotion();
    setCreating(true);
    setError(null);
    save('name', cleanName(name));
    try {
      go(`g/${await createGame(uid, name, savedGun())}`);
    } catch (e) {
      setError((e as Error).message);
      setCreating(false);
    }
  }

  return { uid, name, setName, nameOk, creating, create, error: error ?? authError, setError };
}
