// The buttons under your thumbs, shared by the match and Practice. The styles place them.
//   Upright: Grenade, Flash, Scope and Reload on the left, Fire on the right.
//   Sideways: a Fire button under each thumb, Grenade and Flash above the left one, Scope and
//   Reload above the right one. So you can hold Scope with one thumb and fire with the other.
import { useEffect, useRef, type PointerEvent } from 'react';
import { Crosshair, RotateCw, ZoomIn } from 'lucide-react';
import type { Gun } from '../game/guns.ts';
import { FlashButton } from './flashbang.tsx';
import { GrenadeButton, type Throwable } from './throwables.tsx';
import type { Weapon } from './useWeapon.ts';

interface Scope {
  scoped: boolean;
  set: (on: boolean) => void;
}

/** Hold to zoom in. */
export function ScopeButton({ scope }: { scope: Scope }) {
  const off = () => scope.set(false);
  return (
    <button
      className="hud-btn"
      aria-pressed={scope.scoped}
      onPointerDown={(e) => { e.preventDefault(); scope.set(true); }}
      onPointerUp={off}
      onPointerCancel={off}
      onPointerLeave={() => scope.scoped && off()}
    >
      <ZoomIn />
      SCOPE
    </button>
  );
}

export function Controls(p: {
  gun: Gun;
  weapon: Weapon;
  scope: Scope;
  grenade: Throwable;
  flash: Throwable;
  /** Someone is in range of a grenade, or in view of a flashbang. */
  grenadeArmed: boolean;
  flashArmed: boolean;
  /** A duel has nothing but the trigger. */
  duel?: boolean;
  /** Nothing can be fired or thrown: down, counting down, or no camera yet. */
  disabled: boolean;
}) {
  const { gun, weapon, disabled } = p;

  // Both Fire buttons are one trigger. It stays pulled until the last finger lets go, so an
  // automatic gun keeps firing while either thumb is down.
  const fingers = useRef(new Set<number>());
  const pull = (e: PointerEvent) => {
    e.preventDefault();
    fingers.current.add(e.pointerId);
    weapon.triggerDown();
  };
  const letGo = (e: PointerEvent) => {
    if (fingers.current.delete(e.pointerId) && !fingers.current.size) weapon.triggerUp();
  };
  // A disabled button might never hear the finger lift, so going down lets go of the trigger.
  const { triggerUp } = weapon;
  useEffect(() => {
    if (!disabled) return;
    fingers.current.clear();
    triggerUp();
  }, [disabled, triggerUp]);

  const fire = { disabled, onPointerDown: pull, onPointerUp: letGo, onPointerCancel: letGo, onPointerLeave: letGo };
  return (
    <div className="hud-bottom">
      {!p.duel && <div className="throw-row">
        <GrenadeButton t={p.grenade} disabled={disabled} armed={p.grenadeArmed} />
        <FlashButton f={p.flash} disabled={disabled} armed={p.flashArmed} />
      </div>}
      {!p.duel && <div className="tools">
        <ScopeButton scope={p.scope} />
        <button className="hud-btn" disabled={weapon.reloading || weapon.ammo === gun.magazine} onPointerDown={(e) => { e.preventDefault(); weapon.reload(); }}>
          <RotateCw />
          {weapon.reloading ? '…' : 'RELOAD'}
        </button>
      </div>}
      <button className="fire left" data-testid="fire-left" aria-label="Fire, left thumb" {...fire}>
        <Crosshair />
        FIRE
      </button>
      <button className="fire" data-testid="fire" {...fire}>
        <Crosshair />
        FIRE
        {!p.duel && <span className="ammo num">{weapon.reloading ? 'RELOADING' : `${weapon.ammo} / ${gun.magazine}`}</span>}
      </button>
    </div>
  );
}
