import { describe, expect, it } from 'vitest';
import { RETRY_MS, worthReloading } from '../../src/ui/Load.tsx';

describe('a file that did not load', () => {
  const now = 1_900_000_000_000;

  it('reloads the page the first time', () => {
    expect(worthReloading(null, now)).toBe(true);
    expect(worthReloading('nonsense', now)).toBe(true);
  });

  it("doesn't go round in circles when that didn't help", () => {
    expect(worthReloading(String(now - 2000), now)).toBe(false);
    expect(worthReloading(String(now - RETRY_MS), now)).toBe(false);
  });

  it('does again for the next release', () => {
    expect(worthReloading(String(now - RETRY_MS - 1), now)).toBe(true);
  });
});
