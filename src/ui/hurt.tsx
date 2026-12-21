// The red screen when you are shot, and the red edges while your health is low. Both sit under
// the HUD, so the buttons and the crosshair stay readable. Taps go through.
import { useCallback, useEffect, useRef, useState } from 'react';
import { HURT, NO_RED, redness, takeHit, type Red } from '../game/hurt.ts';

export interface Hurt {
  red: { current: Red };
  /** Goes up by one per hit taken. */
  hits: number;
  hit: (heavy: boolean) => void;
}

export function useHurt(): Hurt {
  const red = useRef<Red>(NO_RED);
  const [hits, setHits] = useState(0);
  const hit = useCallback((heavy: boolean) => {
    red.current = takeHit(red.current, performance.now(), heavy);
    setHits((n) => n + 1);
  }, []);
  return { red, hits, hit };
}

export function HurtScreen({ hurt, hp, alive }: { hurt: Hurt; hp: number; alive: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!hurt.hits) return;
    const steady = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const step = () => {
      const r = redness(hurt.red.current, performance.now(), steady);
      if (el.current) el.current.style.opacity = String(r);
      if (r > 0) raf = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(raf);
  }, [hurt.hits, hurt.red]);
  return (
    <>
      {alive && hp > 0 && hp <= HURT.lowHp && <div className="low-health" data-testid="low-health" />}
      <div ref={el} className="hurt-red" data-testid="hurt-red" style={{ opacity: 0 }} />
    </>
  );
}
