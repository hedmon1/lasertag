// The kills you saved, on this phone (IndexedDB), until you delete them. The film is kept apart
// from the rest: it's a few megabytes, and only needed once the clip is watched or made.
import type { Footage, Kill } from './kill.ts';
import type { Shown } from './ring.ts';

export interface SavedKill {
  kill: Kill;
  final: boolean;
  caption: string;
  /** There's film of it, not only a photo. */
  filmed: boolean;
}

type Plain = Omit<Footage, 'chunks'> & { chunks: Shown<{ type: EncodedVideoChunkType; timestamp: number; bytes: ArrayBuffer }>[] };

const NAME = 'laser-tag', KILLS = 'kills', FILMS = 'films';
let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore(KILLS, { keyPath: 'kill.id' });
      r.result.createObjectStore(FILMS);
    };
    r.onsuccess = () => {
      // The browser can close it by itself (storage cleared, a newer page). Then it's opened again.
      r.result.onclose = r.result.onversionchange = () => {
        r.result.close();
        opening = null;
      };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  });
  opening.catch(() => (opening = null));
  return opening;
}

/** Does something to both stores at once, and resolves when it's really written. */
async function run<T>(mode: IDBTransactionMode, work: (kills: IDBObjectStore, films: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction([KILLS, FILMS], mode), r = work(t.objectStore(KILLS), t.objectStore(FILMS));
    t.oncomplete = () => resolve(r ? r.result : undefined);
    t.onerror = t.onabort = () => reject(t.error);
  });
}

/** Compressed pictures can't be stored as they are, only what's in them. */
export function pack({ config, chunks }: Footage): Plain {
  return {
    config,
    chunks: chunks.map(({ at, key, data }) => {
      const bytes = new ArrayBuffer(data.byteLength);
      data.copyTo(bytes);
      return { at, key, data: { type: data.type, timestamp: data.timestamp, bytes } };
    }),
  };
}
export const unpack = ({ config, chunks }: Plain): Footage => ({
  config,
  chunks: chunks.map(({ at, key, data: { type, timestamp, bytes } }) => ({ at, key, data: new EncodedVideoChunk({ type, timestamp, data: bytes }) })),
});

export async function saveKill({ kill, final, caption }: Omit<SavedKill, 'filmed'>) {
  const { footage, ...rest } = kill;
  await run('readwrite', (kills, films) => {
    kills.put({ kill: { ...rest, footage: null }, final, caption, filmed: !!footage } satisfies SavedKill);
    if (footage) films.put(pack(footage), kill.id);
  });
  // Asks the browser not to clear it when space runs low. It decides without asking anyone.
  navigator.storage?.persist?.().catch(() => {});
}

/** Only what it says changed. */
export async function updateSaved(id: string, change: Partial<Pick<SavedKill, 'final' | 'caption'>>) {
  const known = (await run('readonly', (kills) => kills.get(id) as IDBRequest<SavedKill | undefined>)) as SavedKill | undefined;
  if (known) await run('readwrite', (kills) => void kills.put({ ...known, ...change }));
}

export const deleteSaved = (id: string) =>
  run('readwrite', (kills, films) => {
    kills.delete(id);
    films.delete(id);
  });

/** All of them, without their films. None if this browser doesn't store anything. */
export async function loadSaved(): Promise<SavedKill[]> {
  try {
    return ((await run('readonly', (kills) => kills.getAll() as IDBRequest<SavedKill[]>)) ?? []) as SavedKill[];
  } catch {
    return [];
  }
}

export async function filmOf(id: string): Promise<Footage | null> {
  const plain = (await run('readonly', (_, films) => films.get(id) as IDBRequest<Plain | undefined>)) as Plain | undefined;
  return plain ? unpack(plain) : null;
}
