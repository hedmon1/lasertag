// The picture check: Google Cloud Vision says how likely each picture is to show nudity or
// something sexual. Its violence check isn't used, because there's a gun in every clip.
import { applicationDefault } from 'firebase-admin/app';
import { logger } from 'firebase-functions';

/** unsure: the owner looks at it first. */
export type Verdict = 'clear' | 'unsure' | 'bad';

const LIKELIHOOD = ['UNKNOWN', 'VERY_UNLIKELY', 'UNLIKELY', 'POSSIBLE', 'LIKELY', 'VERY_LIKELY'] as const;
export interface SafeSearch {
  adult?: (typeof LIKELIHOOD)[number];
  racy?: (typeof LIKELIHOOD)[number];
}

/** One picture. No answer for it counts as unsure. */
export function verdictOf(found: SafeSearch | undefined): Verdict {
  const adult = LIKELIHOOD.indexOf(found?.adult ?? 'UNKNOWN'), racy = LIKELIHOOD.indexOf(found?.racy ?? 'UNKNOWN');
  if (adult >= 4) return 'bad';
  return adult <= 0 || racy <= 0 || adult === 3 || racy >= 4 ? 'unsure' : 'clear';
}

/** The worst of them counts. */
export const worst = (all: Verdict[]): Verdict => (all.includes('bad') ? 'bad' : all.length === 0 || all.includes('unsure') ? 'unsure' : 'clear');

const GOOGLE = 'https://vision.googleapis.com/v1/images:annotate';

/** If the check itself fails, the clip waits for the owner. It never goes up unchecked. */
export async function look(pictures: Buffer[]): Promise<Verdict> {
  // The tests answer for Google. In the emulators without them there's nothing to ask.
  const pretend = process.env.FUNCTIONS_EMULATOR === 'true' ? (process.env.VISION_URL ?? '') : null;
  if (pretend === '') {
    logger.warn('Emulator: the picture check is skipped');
    return 'clear';
  }
  const body = JSON.stringify({ requests: pictures.map((p) => ({ image: { content: p.toString('base64') }, features: [{ type: 'SAFE_SEARCH_DETECTION' }] })) });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const token = pretend ? 'emulator' : (await applicationDefault().getAccessToken()).access_token;
      const r = await fetch(pretend ?? GOOGLE, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) throw new Error(`Vision answered ${r.status}: ${(await r.text()).slice(0, 300)}`);
      const { responses = [] } = (await r.json()) as { responses?: { safeSearchAnnotation?: SafeSearch; error?: { message: string } }[] };
      const verdict = worst(pictures.map((_, i) => verdictOf(responses[i]?.safeSearchAnnotation)));
      logger.info('Pictures checked', { verdict, found: responses.map((x) => x.safeSearchAnnotation ?? x.error?.message) });
      return verdict;
    } catch (e) {
      logger.error('The picture check failed', { attempt, error: String(e) });
    }
  }
  return 'unsure';
}
