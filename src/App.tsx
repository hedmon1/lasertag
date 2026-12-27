import { Suspense } from 'react';
import { CatchCrash, lazyScreen } from './ui/Load.tsx';
import { challenger, useRoute } from './ui/router.ts';
import { Home } from './screens/Home.tsx';
import { Armory } from './screens/Armory.tsx';
import { Challenge } from './screens/Challenge.tsx';
import { isGameCode, normalizeCode } from './net/game.ts';

// Camera screens pull in the AI runtime; load them only when needed.
const GameRoute = lazyScreen(() => import('./screens/GameRoute.tsx').then((m) => m.GameRoute));
const Practice = lazyScreen(() => import('./screens/Practice.tsx').then((m) => m.Practice));
const RangeTest = lazyScreen(() => import('./screens/RangeTest.tsx').then((m) => m.RangeTest));
const ClipsPage = lazyScreen(() => import('./screens/ClipsPage.tsx').then((m) => m.ClipsPage));
const Review = lazyScreen(() => import('./screens/Review.tsx').then((m) => m.Review));
const Rules = lazyScreen(() => import('./screens/Legal.tsx').then((m) => m.Rules));
const Privacy = lazyScreen(() => import('./screens/Legal.tsx').then((m) => m.Privacy));

export function App() {
  const { path } = useRoute();
  const [first, second] = path;
  let screen = <Home />;
  if (first === 'g' && second && isGameCode(normalizeCode(second))) screen = <GameRoute code={normalizeCode(second)} />;
  else if (first === 'vs') screen = <Challenge from={challenger(second)} />;
  else if (first === 'practice') screen = <Practice />;
  else if (first === 'armory') screen = <Armory />;
  else if (first === 'range') screen = <RangeTest />;
  else if (first === 'clips') screen = <ClipsPage first={second} />;
  else if (first === 'review') screen = <Review />;
  else if (first === 'rules') screen = <Rules />;
  else if (first === 'privacy') screen = <Privacy />;
  return (
    <>
      <div className="backdrop" aria-hidden><div className="stars" /><div className="grid-floor" /></div>
      <CatchCrash key={first}>
        <Suspense fallback={<main className="page"><p className="muted">Loading</p></main>}>{screen}</Suspense>
      </CatchCrash>
      <div className="crt" aria-hidden><div className="crt-beam" /></div>
    </>
  );
}
