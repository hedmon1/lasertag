// Screens and the clip maker load when they're first needed, each from its own file, and every
// release renames those files. A page that's been open since before a release asks for ones that
// are gone, so it reloads itself, once. If that doesn't help (no connection), or a screen crashes,
// there's a button instead of a blank page. A match carries on where it was after a reload.
import { Component, lazy, type ComponentType, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';

const KEY = 'lt.reloadedAt';
/** A second failure this soon after a reload isn't an old page. */
export const RETRY_MS = 30_000;

/** Whether to reload for a file that didn't load, going by when that was last tried. */
export function worthReloading(last: string | null, now: number): boolean {
  const at = Number(last);
  return !at || now - at > RETRY_MS;
}

export async function orReload<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (e) {
    try {
      if (!worthReloading(sessionStorage.getItem(KEY), Date.now())) throw e;
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch {
      throw e; // tried already, or this phone can't remember that it did
    }
    location.reload();
    return new Promise(() => {}); // still loading, until the page goes
  }
}

export const lazyScreen = <P extends object>(load: () => Promise<ComponentType<P>>) =>
  lazy(() => orReload(async () => ({ default: await load() })));

export class CatchCrash extends Component<{ children: ReactNode }, { crashed: boolean }> {
  state = { crashed: false };

  static getDerivedStateFromError() {
    return { crashed: true };
  }

  render() {
    if (!this.state.crashed) return this.props.children;
    return (
      <main className="page fit message">
        <h1>Something went wrong</h1>
        <p className="muted">Check your connection, then try again. If you're in a game, you'll go straight back to it.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}><RotateCcw />Try again</button>
      </main>
    );
  }
}
