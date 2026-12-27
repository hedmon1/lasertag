import { useEffect, useState } from 'react';
import { IN_APP, site } from '../native.ts';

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

const link = (path: string) => `${site()}${IN_APP ? '/' : location.pathname}#/${path}`;

/** Joins this game. */
export const gameLink = (code: string) => link(`g/${code}`);

/** "Ann wants a match". */
export const challengeLink = (name: string) => link(`vs/${encodeURIComponent(name)}`);

/** Someone's clip. This address has its picture and caption in it for chats, and then opens the page (functions/src/share.ts). */
export const clipLink = (id: string) => `${site()}/c/${id}`;

/** The name in a challenge link, '' if there's none worth showing. */
export function challenger(part: string | undefined): string {
  try {
    return decodeURIComponent(part ?? '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 16);
  } catch {
    return '';
  }
}
