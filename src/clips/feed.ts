// The list of clips, a few at a time, and what this phone keeps about it.
import { endBefore, get, limitToLast, onValue, orderByChild, query, ref } from 'firebase/database';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { clipsConnection, database } from '../net/firebase.ts';
import { useUid } from '../net/useGame.ts';
import { load, save } from '../ui/storage.ts';
import type { ClipCard, ClipComment, Starring } from './api.ts';

export type Tab = 'top' | 'new';
export interface FeedClip extends ClipCard {
  id: string;
}

const PAGE = 8;
const SORT = { top: 'rank', new: 'at', day: 'day' } as const;

async function loadPage(tab: keyof typeof SORT, after?: FeedClip): Promise<FeedClip[]> {
  const by = SORT[tab];
  const s = await get(query(ref(clipsConnection().db, 'clips/public'), orderByChild(by), ...(after ? [endBefore(after[by], after.id)] : []), limitToLast(PAGE)));
  const list: FeedClip[] = [];
  s.forEach((c) => void list.unshift({ id: c.key!, ...(c.val() as ClipCard) }));
  return list;
}

export interface Feed {
  clips: FeedClip[];
  state: 'loading' | 'ready' | 'closed';
  /** There are no more after these. */
  end: boolean;
  /** The one the link was for is gone. */
  gone: boolean;
  more: () => void;
  drop: (test: (c: FeedClip) => boolean) => void;
}

/** The clips of a tab. The one in the link, if there is one, comes first. */
export function useFeed(tab: Tab, first: string | undefined): Feed {
  const [s, setS] = useState<Omit<Feed, 'more' | 'drop'>>({ clips: [], state: 'loading', end: false, gone: false });
  const run = useRef(0), busy = useRef(false), last = useRef<FeedClip | undefined>(undefined);

  useEffect(() => {
    const mine = ++run.current;
    busy.current = true;
    last.current = undefined;
    setS({ clips: [], state: 'loading', end: false, gone: false });
    (async () => {
      const linked = first ? await get(ref(clipsConnection().db, `clips/public/${first}`)) : null;
      const page = await loadPage(tab);
      if (run.current !== mine) return;
      last.current = page.at(-1);
      const top = linked?.exists() ? [{ id: first!, ...(linked.val() as ClipCard) }] : [];
      setS({ clips: [...top, ...page.filter((c) => c.id !== first)], state: 'ready', end: page.length < PAGE, gone: !!first && !top.length });
    })()
      .catch(() => run.current === mine && setS((x) => ({ ...x, state: 'closed' })))
      .finally(() => run.current === mine && (busy.current = false));
  }, [tab, first]);

  const more = useCallback(() => {
    const mine = run.current;
    if (busy.current || !last.current) return;
    busy.current = true;
    loadPage(tab, last.current)
      .then((page) => {
        if (run.current !== mine) return;
        last.current = page.at(-1) ?? last.current;
        setS((x) => ({ ...x, clips: [...x.clips, ...page.filter((c) => !x.clips.some((y) => y.id === c.id))], end: page.length < PAGE }));
      })
      .catch(() => {})
      .finally(() => run.current === mine && (busy.current = false));
  }, [tab]);

  const drop = useCallback((test: (c: FeedClip) => boolean) => setS((x) => ({ ...x, clips: x.clips.filter((c) => !test(c)) })), []);
  return { ...s, more, drop };
}

/** The clips with the most upvotes today, or on the last day that had any. Null until they're here. */
export function useTopClips(on: boolean, n: number): FeedClip[] | null {
  const [list, setList] = useState<FeedClip[] | null>(null);
  const blocked = useBlocked();
  useEffect(() => {
    if (!on) return setList(null);
    let gone = false;
    loadPage('day').then((page) => !gone && setList(page), () => !gone && setList([]));
    return () => void (gone = true);
  }, [on]);
  return useMemo(() => list && list.filter((c) => !(c.by in blocked)).slice(0, n), [list, blocked, n]);
}

/** Follows one clip's numbers while it's on screen. Null once it's gone. */
export function useLiveCard(clip: FeedClip, on: boolean): ClipCard | null {
  const [card, setCard] = useState<ClipCard | null>(clip);
  useEffect(() => {
    if (on) return onValue(ref(clipsConnection().db, `clips/public/${clip.id}`), (s) => setCard(s.val() as ClipCard | null), () => {});
  }, [clip.id, on]);
  return card;
}

export function useComments(id: string): (ClipComment & { id: string })[] | null {
  const [list, setList] = useState<(ClipComment & { id: string })[] | null>(null);
  useEffect(
    () =>
      onValue(query(ref(clipsConnection().db, `clips/comments/${id}`), limitToLast(50)), (s) => {
        const all: (ClipComment & { id: string })[] = [];
        s.forEach((c) => void all.unshift({ id: c.key!, ...(c.val() as ClipComment) }));
        setList(all);
      }, () => setList([])),
    [id],
  );
  return list;
}

/** Which clips you upvoted. */
export function useVotes(uid: string | null): Record<string, true> {
  const [votes, setVotes] = useState<Record<string, true>>({});
  useEffect(() => {
    if (!uid) return setVotes({});
    return onValue(ref(clipsConnection().db, `clips/votes/${uid}`), (s) => setVotes((s.val() as Record<string, true>) ?? {}), () => {});
  }, [uid]);
  return votes;
}

/** The clips others posted of whoever plays on this phone. */
export function useStarring(on = true): Record<string, Starring> {
  const { uid } = useUid();
  const [list, setList] = useState<Record<string, Starring>>({});
  useEffect(() => {
    if (uid && on) return onValue(ref(database(), `clips/starring/${uid}`), (s) => setList((s.val() as Record<string, Starring>) ?? {}), () => {});
  }, [uid, on]);
  return list;
}

// ---------- blocked people ----------

export type Blocked = Record<string, string>;
let blocked: Blocked = {};
try {
  blocked = JSON.parse(load('blocked', '{}')) as Blocked;
} catch {
  /* start over */
}
const watchers = new Set<() => void>();

/** Hides everything by someone, on this phone. Undefined takes them off the list. */
export function block(uid: string, name: string | undefined) {
  const { [uid]: _, ...rest } = blocked;
  blocked = name === undefined ? rest : { ...rest, [uid]: name };
  save('blocked', JSON.stringify(blocked));
  for (const fn of watchers) fn();
}

export const useBlocked = (): Blocked =>
  useSyncExternalStore((fn) => {
    watchers.add(fn);
    return () => void watchers.delete(fn);
  }, () => blocked);
