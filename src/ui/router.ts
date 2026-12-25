import { useEffect, useState } from 'react';

export interface Route {
  path: string[];
  query: URLSearchParams;
}

function parse(): Route {
  const hash = location.hash.replace(/^#\/?/, '');
  const [p, q = ''] = hash.split('?');
  return { path: p.split('/').filter(Boolean), query: new URLSearchParams(q) };
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

export function go(path: string) {
  location.hash = path.startsWith('#') ? path : `#/${path.replace(/^\//, '')}`;
}

const link = (path: string) => `${location.origin}${location.pathname}#/${path}`;

/** Joins this game. */
export const gameLink = (code: string) => link(`g/${code}`);

/** "Ann wants a match". */
export const challengeLink = (name: string) => link(`vs/${encodeURIComponent(name)}`);

/** The name in a challenge link, '' if there's none worth showing. */
export function challenger(part: string | undefined): string {
  try {
    return decodeURIComponent(part ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16);
  } catch {
    return '';
  }
}
