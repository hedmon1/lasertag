import { useEffect, useMemo, useState } from 'react';
import { onValue, ref } from 'firebase/database';
import { comeOnline, countGame, countPlayer } from './crowd.ts';
import { currentUser, database, watchServerTime } from './firebase.ts';
import { roundsOf, type DuelRound } from '../game/duel.ts';
import type { Onward } from '../game/rounds.ts';
import type { FlashRecord, Meta, Players, ShotRecord } from './game.ts';

export interface GameView {
  uid: string | null;
  meta: Meta | null;
  metaLoaded: boolean;
  players: Players;
  shots: ShotRecord[];
  /** Flashbangs that caught someone, oldest first. */
  flashes: FlashRecord[];
  /** A duel's rounds, in order. */
  rounds: DuelRound[];
  /** Who is done with the break after a kill, by its shot. */
  onward: Record<string, Onward>;
  /** False until the players list loads with this device in it. */
  isMember: boolean;
  membershipKnown: boolean;
  error: string | null;
  /** Call after joining so the member-only lists subscribe. */
  refresh: () => void;
}

export function useUid(): { uid: string | null; error: string | null } {
  const [uid, setUid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    watchServerTime();
    let again = 0, gone = false;
    const signIn = () => currentUser().then((u) => {
      comeOnline(u.uid);
      if (gone) return;
      setUid(u.uid);
      setError(null);
    }, (e) => {
      if (gone) return;
      if (e?.code !== 'auth/network-request-failed') return setError(`Could not sign in: ${e?.message ?? e}`);
      // Keeps trying by itself: the iPhone app has no reload button.
      setError('No internet connection. Trying again.');
      again = window.setTimeout(signIn, 3000);
    });
    signIn();
    return () => {
      gone = true;
      clearTimeout(again);
    };
  }, []);
  return { uid, error };
}

export function useGame(code: string): GameView {
  const { uid, error: authError } = useUid();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaLoaded, setMetaLoaded] = useState(false);
  const [players, setPlayers] = useState<Players>({});
  const [shotsMap, setShotsMap] = useState<Record<string, Omit<ShotRecord, 'id'>>>({});
  const [flashMap, setFlashMap] = useState<Record<string, Omit<FlashRecord, 'id'>>>({});
  const [duelMap, setDuelMap] = useState<unknown>(null);
  const [onward, setOnward] = useState<Record<string, Onward>>({});
  const [isMember, setIsMember] = useState(false);
  const [membershipKnown, setMembershipKnown] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!uid) return;
    return onValue(
      ref(database(), `games/${code}/meta`),
      (s) => {
        setMeta(s.exists() ? (s.val() as Meta) : null);
        setMetaLoaded(true);
      },
      (e) => setError(`Could not load the game: ${e.message}`),
    );
  }, [uid, code]);

  useEffect(() => {
    if (!uid) return;
    setMembershipKnown(false);
    const offPlayers = onValue(
      ref(database(), `games/${code}/players`),
      (s) => {
        const val = (s.val() ?? {}) as Players;
        setPlayers(val);
        setIsMember(!!val[uid]);
        setMembershipKnown(true);
      },
      () => {
        // Reading players is members-only; a refusal means we haven't joined yet.
        setPlayers({});
        setIsMember(false);
        setMembershipKnown(true);
      },
    );
    return offPlayers;
  }, [uid, code, tick]);

  useEffect(() => {
    if (!uid || !isMember) return;
    return onValue(ref(database(), `games/${code}/shots`), (s) => setShotsMap(s.val() ?? {}), () => setShotsMap({}));
  }, [uid, code, isMember, tick]);

  useEffect(() => {
    if (!uid || !isMember) return;
    return onValue(ref(database(), `games/${code}/flashes`), (s) => setFlashMap(s.val() ?? {}), () => setFlashMap({}));
  }, [uid, code, isMember, tick]);

  useEffect(() => {
    if (!uid || !isMember) return;
    return onValue(ref(database(), `games/${code}/duel`), (s) => setDuelMap(s.val()), () => setDuelMap(null));
  }, [uid, code, isMember, tick]);

  useEffect(() => {
    if (!uid || !isMember) return;
    return onValue(ref(database(), `games/${code}/next`), (s) => setOnward((s.val() as Record<string, Onward>) ?? {}), () => setOnward({}));
  }, [uid, code, isMember, tick]);

  const playing = meta?.state === 'live' && !!uid && (players[uid]?.slot ?? -1) >= 0;
  useEffect(() => {
    if (uid && playing) countPlayer(uid, code);
  }, [uid, code, playing]);
  const startedAt = playing && meta.host === uid ? meta.startAt : undefined;
  useEffect(() => {
    if (startedAt) countGame(code, startedAt);
  }, [code, startedAt]);

  const shots = useMemo(
    () => Object.entries(shotsMap).map(([id, s]) => ({ id, ...s })).sort((a, b) => a.at - b.at),
    [shotsMap],
  );

  const flashes = useMemo(
    () => Object.entries(flashMap).map(([id, f]) => ({ id, ...f })).sort((a, b) => a.at - b.at),
    [flashMap],
  );

  const rounds = useMemo(() => roundsOf(duelMap), [duelMap]);

  return {
    uid, meta, metaLoaded, players, shots, flashes, rounds, onward, isMember, membershipKnown,
    error: authError ?? error,
    refresh: () => setTick((t) => t + 1),
  };
}

/** Re-renders every `ms` milliseconds, for countdowns and timers. */
export function useTicker(ms: number): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setN((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return n;
}
