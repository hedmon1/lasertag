import type { CSSProperties } from 'react';
import { GunPreview } from './GunPreview.tsx';
import type { Gun } from '../game/guns.ts';

/** The gun you have equipped, in one row that opens the Armory (home screen and lobby). */
export function GunTile({ gun, action, href }: { gun: Gun; action: string; href: string }) {
  return (
    <a className="tile" href={href} aria-label={`${action}: ${gun.name}`} style={{ '--accent': gun.color } as CSSProperties}>
      <GunPreview id={gun.id} w={84} h={52} />
      <span className="tile-text">
        <span className="tile-name">{gun.name}</span>
        <span className="muted">{gun.kind}</span>
      </span>
      <span className="tile-action">{action}</span>
    </a>
  );
}
