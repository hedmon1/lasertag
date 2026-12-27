// The functions behind the clips page. Playing never touches them.
import { initializeApp } from 'firebase-admin/app';
import { logger, setGlobalOptions } from 'firebase-functions';
import { HttpsError, onCall, onRequest } from 'firebase-functions/https';
import { UPLOAD } from '../../src/clips/api.ts';
import { act } from './actions.ts';
import { addressKey } from './limits.ts';
import { isGoogle } from './people.ts';
import { post } from './post.ts';
import { Refused } from './refused.ts';
import { sharePage } from './share.ts';

// The emulator gives functions another database name than the game uses.
const { FUNCTIONS_EMULATOR, FIREBASE_DATABASE_EMULATOR_HOST: emulator, GCLOUD_PROJECT } = process.env;
if (FUNCTIONS_EMULATOR === 'true') initializeApp({ projectId: GCLOUD_PROJECT, storageBucket: `${GCLOUD_PROJECT}.appspot.com`, databaseURL: `http://${emulator}/?ns=${GCLOUD_PROJECT}-default-rtdb` });
else initializeApp();
// The same place as the database. The maximums are there so a flood can't run up the bill.
setGlobalOptions({ region: 'us-central1', maxInstances: 5 });

const FAULT = 'Something went wrong. Try again.';

/** Upvotes, comments, reports and the rest: one function, so it's rarely asleep. */
export const clips = onCall({ memory: '256MiB', timeoutSeconds: 60, cors: true }, async (r) => {
  try {
    return await act({ uid: r.auth?.uid, google: isGoogle(r.auth?.token), address: addressKey(r.rawRequest.headers['x-forwarded-for']) }, r.data);
  } catch (e) {
    if (e instanceof Refused) throw new HttpsError(e.code, e.message, e.need && { need: e.need });
    logger.error('clips failed', { do: (r.data as { do?: unknown } | null)?.do, error: e instanceof Error ? e.stack : String(e) });
    throw new HttpsError('internal', FAULT);
  }
});

const STATUS: Partial<Record<Refused['code'], number>> = { unauthenticated: 401, 'permission-denied': 403, 'not-found': 404, 'already-exists': 409, 'resource-exhausted': 429, unavailable: 503 };

function parsed(header: string | undefined): unknown {
  try {
    return JSON.parse(decodeURIComponent(header ?? ''));
  } catch {
    return null;
  }
}

/** Takes a clip: the video as the body, what goes with it in the headers. One at a time each, since making the video takes all of it. */
export const postClip = onRequest({ memory: '1GiB', cpu: 1, concurrency: 1, timeoutSeconds: 120, maxInstances: 3, cors: true }, async (req, res) => {
  try {
    if (req.method !== 'POST') throw new Refused('invalid-argument', 'Only for posting clips.');
    if (Number(req.get('content-length') ?? 0) > UPLOAD.maxBytes) throw new Refused('invalid-argument', 'This clip is too big to post.');
    const account = req.get('authorization')?.replace(/^Bearer /, '');
    res.json(await post({ account, game: req.get('x-game-token'), request: parsed(req.get('x-clip')), video: req.rawBody }));
  } catch (e) {
    if (e instanceof Refused) return void res.status(STATUS[e.code] ?? 400).json({ error: { code: e.code, message: e.message, need: e.need } });
    logger.error('postClip failed', { error: e instanceof Error ? e.stack : String(e) });
    res.status(500).json({ error: { code: 'internal', message: FAULT } });
  }
});

/** A clip's link, /c/{id} (firebase.json sends it here). */
export const clipPage = onRequest({ memory: '256MiB', timeoutSeconds: 20 }, async (req, res) => {
  const id = req.path.split('/').filter(Boolean).at(-1) ?? '';
  try {
    // Kept by the website for a few minutes, so a link that goes round doesn't wake this up every time.
    res.set('Cache-Control', 'public, max-age=0, s-maxage=300').type('html').send(await sharePage(id));
  } catch (e) {
    logger.error('clipPage failed', { error: String(e) });
    res.redirect(302, '/#/clips');
  }
});
