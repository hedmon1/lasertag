// The rules people accept before they post, and what happens to their data. If either changes in a
// way that matters, raise RULES_VERSION (src/clips/api.ts) and everyone is asked again.
import type { ReactNode } from 'react';
import { House } from 'lucide-react';
import { LIMITS } from '../clips/api.ts';
import { BRAND, GAME_NAME } from '../ui/brand.ts';

const CHANGED = 'January 2, 2027';

function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="page legal">
      <div className="bar">
        <div className="brand">{GAME_NAME}</div>
        <a className="btn btn-quiet btn-small" href="#/"><House />Home</a>
      </div>
      <h1>{title}</h1>
      <p className="muted">Last changed {CHANGED}.</p>
      {children}
      <Contact />
    </main>
  );
}

const Contact = () => (
  <>
    <h2>Contact</h2>
    {BRAND.contact ? <p>Write to <a href={`mailto:${BRAND.contact}`}>{BRAND.contact}</a>.</p> : <p>Use Report, under More on any clip.</p>}
  </>
);

export function Rules() {
  return (
    <Page title="Rules">
      <h2>Playing</h2>
      <ul>
        <li>Play where it's safe: no roads, stairs, water or crowds. Look up from the phone when you move.</li>
        <li>Only film people who agreed to play. Don't play where filming isn't allowed, or where someone could take it for something real.</li>
        <li>You're responsible for yourself and for what you break.</li>
      </ul>
      <h2>Posting clips</h2>
      <ul>
        <li>You have to be 13 or older to have an account.</li>
        <li>Only clips the game made from a real kill can be posted. Post them only if the people in them are fine with it.</li>
        <li>The player in a clip is told, and can remove it at any time without a reason. Anyone else who's in it can have it hidden with Report, then "I'm in this clip".</li>
        <li>No nudity or anything sexual, no hate, bullying or threats, nothing dangerous or illegal, no private details about anyone, no links or ads. This goes for captions, comments and nicknames too.</li>
        <li>Clips are checked by a computer before they go up. Something that gets {LIMITS.reportsToHide} reports is hidden until a person has looked at it.</li>
        <li>What breaks the rules is deleted, and accounts that keep doing it are banned.</li>
        <li>A clip stays yours. By posting it you let us show it on this site and in link previews until it's removed.</li>
      </ul>
      <h2>No promises</h2>
      <p>This is a free game. It can break, change or stop, and posted clips can be lost. Save the ones you want to keep.</p>
    </Page>
  );
}

export function Privacy() {
  return (
    <Page title="Privacy">
      <p>No ads, no tracking, and nothing is sold.</p>
      <h2>When you play</h2>
      <ul>
        <li>Your camera picture stays on your phone. The AI that finds the other player runs on the phone too.</li>
        <li>When you get a kill, one photo of it is sent to the other player. It's deleted when the match ends.</li>
        <li>The name you type, your scores and shots, and a random id for your phone are kept in our database, so the game can work on both phones. Phones in the same game can see them.</li>
        <li>We count how many phones have played, how many games have been started and how many phones have the game open, and show those numbers on the home page. To count each phone once, we keep its random id. Other players can't see it.</li>
        <li>Clips and stickers are made on your phone and stay there until you share or post them. The replays you save are kept in this browser until you delete them.</li>
      </ul>
      <h2>When you post, comment or upvote</h2>
      <ul>
        <li>You sign in with Google, which gives us your name, email and photo. Nobody else sees them, and we only use them to tell accounts apart.</li>
        <li>Everyone can see your nickname, your clips with their captions, and your comments.</li>
        <li>Four pictures from each clip are sent to Google Cloud Vision, which checks them for nudity. The clip is kept on Google's servers in the United States.</li>
        <li>We remember which player is in a clip, so they can be told and remove it.</li>
        <li>When you report something, your internet address is scrambled and kept for a few days, to stop people from reporting hundreds of times.</li>
      </ul>
      <h2>Deleting it</h2>
      <ul>
        <li>Remove one clip or comment with More, then Remove.</li>
        <li>Delete everything on the clips page, with the account: open Clips, then your account, then Delete.</li>
        <li>After a clip is deleted we keep only that its kill was used, so it can't be posted again. Copies people saved or shared elsewhere are out of our hands.</li>
      </ul>
      <h2>Who else is involved</h2>
      <p>Google runs the servers (Firebase), the sign-in and the picture check. The website gets its AI files from Google and jsDelivr, which see your internet address when your phone downloads them.</p>
      <h2>Children</h2>
      <p>Accounts are for people of 13 and older. If a younger child has one, tell us and we'll delete it.</p>
    </Page>
  );
}
