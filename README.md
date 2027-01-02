# Laser Tag

Two-player laser tag played with phones. Your phone camera is the blaster: put the crosshair on the other player and press Fire. An AI running on the phone checks that the crosshair is actually on a person. It runs as a web link, so there's nothing to install, and it works on iPhone and Android. The same game also builds as an iPhone app (see The iPhone app).

## How a shot is decided

1. **The AI watches the camera continuously.** Google's MediaPipe Object Detector (EfficientDet-Lite0, trained to find people) runs on the phone about 15 times a second and puts a box around every person in view.
2. **The crosshair locks on** (turns red and shows the other player's name) whenever it's inside a person's box.
3. **Fire:** the shot is a hit if a person was under the crosshair at any moment from 150 ms before the press to 120 ms after it. This lag forgiveness means a fast trigger finger on a moving target still counts.
4. **Two players, so no identification is needed:** whoever is under your crosshair is your opponent. The hit is sent to their phone.

Details that make it reliable:

- **The center is checked closely.** Each frame the AI alternates between the middle half of the image (enlarged, so far players look twice as big) and the full width (close players who fill the view). Only people under the crosshair matter, so nothing else needs checking.
- **Not the whole box counts.** A person's box includes air beside their arms, so only the middle 80% of its width counts as a hit (wider for the shotgun's spread, narrower for the sniper). Head to feet all counts, and the head counts double (see Headshots).
- **A slow phone can't cost a hit.** The frames from before the press are kept, and the press frame itself is checked straight away.

**Who shot them and how:** the victim sees *"Hit by Ann's Boomstick. 6 m"*. The distance is estimated from how tall they looked, assuming a standing 1.7 m adult. When eliminated, they see a **kill cam** photo from the shooter's camera at the moment of the shot.

**What the shooter sees:** a hit marker on a hit, red on the kill, and nothing else. A miss shows nothing on screen (sometimes a ricochet sound). A shot at a player who is down or just respawned doesn't count, so it gets no marker either. That includes the split second before the finishing hit shows on your screen.

**What you see when you're shot:** the whole screen turns red at once, clears enough to aim within 150 ms, and is back to normal in under a second. Headshots, grenades and big guns are stronger and last longer. At 30 HP or less the edges pulse red until you respawn, and the elimination screen stays red. Fast guns hold the red instead of blinking, so it never flashes more than three times a second (faster flashing can trigger seizures). With reduced motion on, it's one even tint. The numbers are in `src/game/hurt.ts`.

**Server rules:** the database (`database.rules.json`) accepts a hit only if the game is live, both players are alive, the shooter isn't the target, the damage is exactly the shooter's gun damage (or exactly double for a headshot), that gun's cooldown has passed and spawn protection is over. Each player's gun must match the table in `src/game/guns.ts` and can't change while a game is live. A hit is one atomic write, so it can never apply twice.

The rules file is generated. `scripts/build-rules.mjs` builds it from named pieces and the numbers in `src/game/guns.ts`, `rules.ts`, `flash.ts` and `grenade.ts`, so a change to a gun or the grenade can't leave the rules behind. After changing any of those, run `npm run rules`. A unit test fails if the checked-in file doesn't match what the script writes.

## Headshots

The head is the top 16% of a person's box and the middle half of its width. A shot there does **double damage**: two pistol or revolver headshots take someone out, and one from the shotgun or sniper. The shotgun's spread doesn't widen the head, so a headshot always takes aim.

- **Aiming:** the crosshair turns yellow and the name tag reads *"Bob HEAD"* while it's on the head.
- **You:** a yellow hit marker with a pixel crown (red on the kill) and a helmet ping. Still no popup.
- **Them:** *"Headshot by Ann's Longshot. 14 m"*, a sharper hurt sound, and *"Longshot headshot"* on the elimination screen.

The AI decides head or body on the shooter's phone, the same as a hit. The shot record says `head: true`, and the database only accepts double damage when it does.

## The flashbang

Every player also carries a flashbang: the **Flash** button above Scope, beside Grenade (or the F key). Throw it with the other player **anywhere in view**, within 15 m. The crosshair doesn't need to be on them. The button lights up yellow when someone is in range.

- **Them:** their screen goes pure white for 1.5 s, then fades back over 2.5 s. The bang goes off right beside them, their ears ring, and every other sound is muffled until the white clears. They can still press Fire, but they can't see what they're aiming at. It does no damage.
- **You:** you pull the pin, throw, and see it tumble into the view and pop where it lands. A hit marker shows if it caught them. If it missed, they hear it go off somewhere else.
- **Recharge:** 20 s after every throw, hit or miss. The button counts down.

Server rules hold it to the same limits as a shot. A catch is accepted only if the game is live, both players are alive, the target isn't spawn-protected and is no further than 15 m, and 20 s have passed since the thrower's last throw. The catch and the recharge stamp go in one write, so the recharge can't be skipped. `src/game/flash.ts` has the numbers, and the rules are generated from them.

## Frag grenades

The **Grenade** button sits beside Flash (or the G key). It lights up red when someone is in view within 12 m.

- **You:** you pull the pin and throw. It tumbles into the view, lands, blinks through its fuse and blows up orange **1.5 s** after the throw. The AI checks your camera at that moment: if the other player is still in view within 12 m, they take **60 damage within 5 m, 35 up to 12 m**. You see the hit marker (red on a kill), and a grenade kill sends a kill cam too. Headshots don't apply.
- **Them:** the moment you throw, their phone beeps 7 times, faster and faster, with a blinking GRENADE warning. They can't tell whether it's coming at them, so they move out of your view. If it catches them: a close explosion, the screen shakes and turns red, and *"Grenade from Ann. 4 m"*. If it misses, they hear it go off nearby.
- **Recharge:** 25 s after every throw, hit or miss. The button counts down.

Server rules: the throw stamps the time (the recharge, and the other phone's warning). A grenade hit is accepted only from 1 s to 4 s after your last throw, with the damage matching the distance (60 up to 5 m, 35 up to 12 m, refused beyond), on a live, alive, unprotected opponent. It marks that throw as used in the same write, so one grenade can hit only once, and it doesn't touch your gun's cooldown. `src/game/grenade.ts` has the numbers.

## The match

This is the normal game. Whoever is eliminated sees who got them and the photo, and **is back after 3 seconds** (5 or 8 in Settings) with full health and 2 s of protection. Whoever got them plays on: nothing stops for a replay. First to 10 kills wins, or whoever has the most after 10 minutes. **The replays of your kills are on the scoreboard** at the end, all of them (see Kill replays).

## Rounds

Another way to play, picked by the host in the lobby (**Change game**). **One kill ends the round,** and the first to win 5 rounds wins (3, 7 or 10 in Settings).

1. You see the hit land, and 0.7 s later **the replay plays by itself**, full screen: the run-up and the shot, then the shot again from close up and slower, ending on the ELIMINATED freeze frame. It has the match's sounds, slowed down with the picture. The other player sees who got them, and the photo.
2. **Save** keeps the replay on your phone. **Continue** says you're done.
3. After a 10 second break (or 15 or 20), both phones count down from 3 and the next round starts, with full health, a full magazine, and the flashbang and grenade recharged. If you both tap Continue, the count starts straight away.

The replay of the kill that wins the match plays before the scoreboard. **Scoreboard** skips it.

**How it works:** the replay isn't a finished video. The phone plays its own recording and draws the gun over it live (`src/ui/Killcam.tsx`), with the same drawing code the clip is made with, so it starts within a second of the kill. While it plays, the AI and the recorder rest. The two parts and their speeds are `KILLCAM` in `src/replay/timeline.ts`.

**Server rules:** the next round is one write that gives both players full health at once, so nobody can heal alone. It's accepted only when someone is down and the break and its count are over, or both said Continue at least 3 seconds ago. Both phones send it, in case one is offline, and the second is refused. `src/game/rounds.ts` has the numbers.

## Quick Draw

A shorter game for the same two players, picked by the host in the lobby (**Change game**):

1. Stand back to back in a clear space and both tap **Ready**. The first tap doesn't start anything.
2. Walk ten steps while both phones count them aloud, then stop. The screen says WAIT.
3. After a random 1.5 to 6 seconds a horn sounds, the phone buzzes and DRAW appears. Turn and fire.
4. One hit wins the round, with any gun. A miss costs you a second before you can fire again.

**Firing before DRAW loses the round.** During the walk the trigger does nothing, so only the wait counts. First to 1, 2, 3 or 5 rounds wins. There are no grenades, flashbangs, scope, reloads or range limits, and every gun has the same hit width.

After each round both phones show who won, how long after DRAW the shot was ("0.41 s after DRAW") and the score, the winner sees the replay, and the loser sees the shot that got them. The time is also on the clip and the scoreboard. It's measured on the shooter's phone, from the moment its own horn sounded to the press.

**The same moment on both phones:** the host's phone picks the time of DRAW, and each phone sounds its own horn when the server's clock gets there. Firebase reads that clock once, while the page is loading, and in tests that put the phones a quarter of a second apart. So before every round each phone times five round trips to the server and keeps the quickest (`measureClock` in `src/net/firebase.ts`). In the browser tests they're now within a few milliseconds.

**If both hit,** the first hit to reach the server wins, like in a match. The server rules check that both were ready, that the walk and the wait have the right length, that no hit counts before DRAW, that a round ends once, and that a false start can only be reported by the person who made it. `src/game/duel.ts` has the numbers and the logic. A game with no mode, from before Quick Draw, is a match.

## The menus

Every menu works upright and sideways, and its important buttons are on the first screen, so you never scroll to start a game. Upright is one column, sideways is two. Anything that doesn't fit opens from a button: **Help** on the home screen (how to play and the Range test), **Settings** in the lobby, **Stats** on the scoreboard.

### How many play

Above your name, the home page shows how many phones have played, how many games there have been, and how many have it open now, all live. From ten thousand up they're short (12k).

- **Players:** a phone is counted the first time it has a seat in a match that starts. Opening the page, waiting in a lobby and Practice don't count, and nobody is counted twice.
- **Games:** every match, Rounds or Quick Draw that starts, and Play again makes it another one. The host's phone counts it, and reloading doesn't count it twice.
- **Online:** every open page of the game, until it closes or loses its connection. A page says it's there every 10 minutes, and one that hasn't for 25 is left out.

Server rules: each total only goes up by one. For a player, that's in the same write that says which live match the phone is in. For a game, it's in the write that says which live match it is and when it started, and each start counts once. Nobody can read whose phones were counted or are online. `src/net/crowd.ts` has the code. To add the players and games from before the counters, see `scripts/count-players.mjs`. It only finds the last match of each game code, because Play again writes over the one before.

### Under the home page

Scroll down, and an arcade cabinet flies together out of blocks, with a replay playing on its screen. Scroll on, and it flies apart into a tower with a billboard, then a castle gate (`src/ui/showcase/`). What's on the screens:

1. **The top clips of the day,** once the clips page is open: the three with the most upvotes, with **Upvote**, **Watch** and **Share** right there. A day starts at 10:00 UTC, when it's night in North America. If nobody has posted today, it's the last day that had clips, and the title says Top clips instead of Top clips today.
2. **The replays you saved,** if there are no posted clips. **Replays** at the top opens all of them.
3. **Three examples** if there's nothing else, marked Example. They're small block scenes, filmed and turned into clips by the game's own replay maker (`npm run examples`).

The clip itself is an ordinary video behind the 3D picture, which has a hole where the building's screen is. So it can come from any server, and blocks still fly in front of it. With reduced motion the buildings are just there and nothing plays by itself. On a phone without 3D, the clip plays in a plain frame.

## The match screen

Upright, Grenade, Flash, Scope and Reload are on the left and **Fire** is on the right.

Sideways, each thumb gets a **Fire** button, so you can hold Scope with one and shoot with the other:

| Where | What |
|---|---|
| Top left | Menu and health |
| Top middle | Your kills, the clock, their kills (in Rounds, rounds won and how many win it) |
| Under the top bar | Who shot you in the middle, the kill feed on the right |
| Left thumb | Fire, with Grenade and Flash above it |
| Right thumb | Fire with the ammo count, with Scope and Reload above it |

Both Fire buttons are one trigger. An automatic gun keeps firing until both thumbs let go. Practice and the Range test use the same layout, with the gun and Boxes at the top right.

If you lock the phone, take a call or switch apps, the camera starts again when you're back.

If you turn the phone during a match, the AI starts fresh on the camera's new shape. A shot taken as you turn is only checked against frames from before the turn.

## The scoreboard

The first screen shows who won, the score and the replay of your last kill, with a sticker of it. **Stats** opens the full table and the highlights.

Kills, deaths, gun hits, accuracy (gun hits per trigger pull, so grenades don't count), headshots and grenade hits for each player. Under it, the match **highlights**: the longest hit (who, how far, which gun), the most headshots, the best streak (kills in a row without dying, two or more) and the most grenade kills. A tie names both players. Each one only shows if someone earned it.

## Kill replays

Every kill becomes a video of about 8 seconds, upright (720x1280) and ready to post:

1. **The run-up:** 2 seconds of what your camera saw, with your gun, the tracer and the hit marker drawn on top.
2. **Slow motion** (0.3x) through the shot, while the picture moves in on the other player. A grenade kill shows the blast.
3. **A freeze frame** with an ELIMINATED stamp, both names, a caption, the gun and the distance. The words sit low, so their face stays in view.
4. **One second** with the game's name and address.

If you won, your last kill says **FINAL KILL**. The clip plays by itself on the scoreboard, without sound. Tap it to open it big with sound. **Share** opens the phone's share sheet, where Save Video is (a laptop gets a Download button). **Replays** lists every kill of the match (your last 20, across matches) and the ones you saved.

**Saving:** **Save**, in the list of replays or in the break in Rounds, keeps a replay on your phone until you delete it. The others go when you close the page. What's kept is the film and the list of what happened (about 3 MB), so the clip and the sticker can be made any time later, also with another caption. They're in this browser's own storage (`src/replay/saved.ts`): nothing is uploaded, and nothing leaves the phone until you share or post it. Clearing the browser's data for the site deletes them.

**How it works:** during a match the phone keeps the last 4 seconds of camera in memory, compressed by its own video encoder (`src/replay/recorder.ts`), with a list of every shot, hit and turn beside it. Nothing else happens until the match is over, so making a clip never slows the game. Then `src/replay/compose.ts` plays that video along the clip's timeline, draws the gun again for every picture and adds the game's own sounds, slowed down with the picture. There's no music and no microphone. The match stays on screen for one more second after the last kill, to film what happens next.

**Finding people comes first.** If recording costs the AI more than a fifth of its checks for 3 seconds in a row, or the encoder gives nothing for 6 seconds, it drops to 540x960, then stops. If the camera itself stops for 8 seconds while recording, that phone goes without replays for a week. A phone that can't record shows the kill cam photo instead, and can still make a sticker. The photo in the database is deleted a few seconds after the game ends, also if the host's phone drops out. The scoreboard uses the copy on your phone.

## Kill stickers

**Sticker**, under Share on the scoreboard and in the list of kills, cuts your friend out of the photo: a white rim around them, an ELIMINATED stamp over their knees, their name and the caption. It's a 512x512 PNG with nothing behind it, so it sits on top of any chat or photo. **Share** opens the share sheet, where Save Image is (a laptop gets a Download button).

**How it works:** when you hit someone, the phone keeps a close-up of them from the camera at its sharpest (`src/replay/portrait.ts`), at most four a second. If it was a kill, the close-up is kept with it. When you open the sticker, the person finder looks once more, because someone running is already out of their box. Then a second AI model cuts them out, on the phone (`src/detect/cutter.ts`). Nothing is uploaded. Dark photos are brightened.

**The first sticker downloads 16 MB.** There's also a 0.25 MB model, and it was tried first. On nine photos it lost an arm or a leg twice, took a cabinet along once and left ragged edges once. The big one kept everyone whole; its worst mistake was a small dark patch beside someone's hip. It only loads when someone opens a sticker, and its memory is freed when the next match starts.

**If the cut-out is poor** (no head, half a body, or the AI was mostly guessing), you get a framed photo with the same stamp. `isClean` in `src/replay/cutout.ts` decides.

## Captions

Every clip and sticker gets a caption from what really happened: "Lasted 4 seconds", "Never fired back", "Got you from 14 m", "Fired 12 times, hit nothing", "I had 7 HP left". **Caption** offers the three best, or you write your own (up to 40 characters, or none). The clip and the sticker are made again with the new words.

Each one is only offered when it's true (`src/game/captions.ts`). "Never fired back" needs someone who was up for at least 5 seconds and threw nothing either. If your phone reloaded the page mid-match and missed some of their shots, it doesn't guess. Captions are the only jokes in the game; its own labels stay plain.

## Sharing links

- **QR code:** while you wait in the lobby, **QR code** shows one that opens the game's join link. The other phone's camera scans it. It closes by itself when they join.
- **Challenge:** in the list of kills, **Challenge** sends a link such as `#/vs/Ann`. It opens a page that says "Ann wants a match" with one **Play** button. They may not be near you, so Play makes a new game for them and whoever they play with.
- **Link previews:** a link in a chat shows the game's name, a line about it and a picture (`public/preview.png`). Chats only see the site's address, not what's after the `#`, so every link has the same preview. A clip's link is `/c/...` instead, so it shows the clip's own picture and caption.

**The name and address are in one place,** `src/ui/brand.ts`: the page title, the home screen, the end of every clip, file names and link previews all use it. After changing it, run `npm run preview-image` to draw the picture again, in Chrome, with the game's own gun and crosshair.

## The clips page

People can post their kill clips, and others watch, upvote and comment on them (`#/clips`). **It's off until you set it up and open it** (see Setting up the clips page): until then there's no Clips button and no Post button, and the rest of the game is the same.

- **Only kills the game filmed can be posted.** There's no upload button. Post is on your own clips, and the server checks that the kill really happened, was yours, was in the last day and wasn't posted before. Someone determined could still send a video of something else, which is what the filter and reports are for.
- **An account is only for posting, commenting and upvoting.** It's Google sign-in, asked for at that moment, with a nickname, "I'm 13 or older" and the rules. Playing, watching and saving clips never need one. It's separate from the game's own nameless sign-in, so it can't throw anyone out of a match.
- **The player in the clip is told**, on their home screen, lobby or scoreboard, and can remove it without a reason. Anyone else in it can use Report, then "I'm in this clip", which hides it straight away without an account. In the lobby's Settings, **Clips of you** stops others from posting any.
- **The feed:** Top is this week's most upvoted, then the weeks before. New is by time. The day's top three are also under the home page. Clips play without sound until you tap the speaker.

**The filter for bad stuff:**

| What | How it's checked | What happens |
|---|---|---|
| The video | Google Cloud Vision looks at 4 random frames for nudity and sexual content | Clear goes up. Unsure waits for you. Bad is deleted |
| Captions, comments, nicknames | A word list on the server, which also catches spaced out letters and links | Refused, with the reason |
| What's already up | 3 reports hide it until you've looked | You approve or delete it |

If Google's check can't be reached, the clip waits for you. The violence check isn't used, because the game's gun is in every clip.

**Limits:** 10 clips a day, a comment every 10 seconds, one upvote per account and clip.

**For you:** `#/review` lists what's waiting, with Approve, Delete and Ban, and has the switch that opens and closes the page. Closing it hides the page and stops posting within seconds. It doesn't delete anything.

**What it costs:** 5 GB of storage, 100 GB of watching and 1,000 checked frames (about 250 posts) are free each month. A clip is 1 to 2 MB. After that, a post costs about half a cent. A budget alert only sends an email. It doesn't stop the spending, so if something goes wrong, close the page on `#/review`.

**Where the numbers are:** `src/clips/api.ts` has the limits, `functions/src/words.ts` the words, and `src/screens/Legal.tsx` the rules and privacy pages. If you change the rules in a way people should agree to again, raise `RULES_VERSION`.

## The guns

Pick one in the **Armory** (on the home screen, in the lobby, and from Practice). It shows each gun in a display case with its stats, a Test fire button, and an Equip button. Your pick stays on your phone, the other player sees it next to your name in the lobby, and it locks when the game starts.

| Gun | Kind | Damage | Hits to eliminate | Firing | Magazine | Reload | Range | Scope |
|---|---|---|---|---|---|---|---|---|
| Blip | Pistol | 25 | 4 | one shot per pull, up to 2.9 a second | 12 | 1.8 s | any | 2x |
| Stinger | SMG | 13 | 8 | hold Fire for automatic, 9 a second | 30 | 2.1 s | 25 m | 1.5x |
| Triplet | Burst rifle | 20 | 5 | 3-round burst per pull | 24 | 2.3 s | any | 2.5x |
| Thumper | Revolver | 34 | 3 | one shot per pull | 6 | 2.6 s | any | 2x |
| Boomstick | Shotgun | 50 | 2 | one shot per pull, wide spread | 5 | 2.8 s | 12 m | 1.5x |
| Longshot | Sniper | 80 | 2 | one shot per pull, needs aim | 4 | 3.0 s | any | 3x |

Range uses the distance estimate, so a shotgun hit on someone 15 m away doesn't count. The database only sees hits, so each gun's time between hits there is a little shorter than its fire rate.

**In your hands:** each gun is a 3D model built from boxes (`src/ui/gunShapes.ts`) and drawn with three.js (`src/ui/viewmodel/`), in the same blocky style: shaded faces, ink outlines and glowing parts in the gun's colour. It sits low in the bottom right quarter and points into the scene, with the muzzle just right of the middle and the barrel turned toward the crosshair. Held upright, the phone also shows your gloved hand and sleeve. The gun is the same share of the screen's width on every phone, a bit closer upright, where the screen is narrow. It never covers the crosshair, and it stays behind the buttons.

Each shot kicks the gun back (harder for the shotgun and sniper), flashes the muzzle, sends a tracer from the end of the barrel into the crosshair (three pellets for the shotgun) and cycles its action: the slide, the SMG and rifle charging handles, the revolver hammer, the shotgun pump or the sniper bolt, which also throws out the casing. The kick is a spring: the gun slams back, the muzzle climbs just after it, and automatic fire builds up because each round lands before the last one has settled. A reload dips the gun and brings it back up to work the action, timed to that gun's reload.

The gun comes up from below when the round starts and after a respawn, and it's out of view while you're down. **Scope** drops it out of the way. In between it breathes a little, always drifting away from the crosshair, never toward it. It also **sways**: turn the phone and the gun is left behind for a moment, then catches up. That uses the phone's motion sensors. Android has them ready. An iPhone asks once, on the tap that creates or joins a game or opens Practice, before it asks for the camera; after a no it doesn't ask again, and the gun just breathes. With Reduce Motion on, the gun stays put and only the scope hides it.

The gun's pose is worked out from the time and a list of what happened (`src/ui/viewmodel/pose.ts`), never stepped from frame to frame, so any moment can be drawn again at any speed. To save battery it's drawn 30 times a second while it only breathes and sways, at full speed while something happens, and not at all while it's out of view. three.js is a separate download (135 KB) that starts when you reach a screen with a gun, so the menus don't wait for it. If a phone can't draw 3D, the game works without the gun.

## Sounds

**Gunshots are real recordings**, from [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) (CC0: free to use, no credit required, though we credit it here). Each gun uses a real gun recorded right next to the shooter, and the same gun recorded from further away for what the other player hears:

| Gun | Recording |
|---|---|
| Blip | Walther PPQ 9 mm pistol, 3 takes |
| Stinger | PPSh submachine gun, 5 takes |
| Triplet | AK-47 rifle, 4 takes |
| Thumper | Smith & Wesson 642 .38 revolver, 2 takes (played a little deeper) |
| Boomstick | Benelli Nova 12-gauge pump shotgun, 2 takes |
| Longshot | Mosin Nagant 7.62x54 bolt-action rifle, 4 takes |

`scripts/build-gun-sounds.mjs` cuts these out of the library into one small MP3 per gun in `public/sounds/guns` (65 to 113 KB each), from a single microphone (summing the library's two spaced mics smears the crack). Only your gun and your opponent's are downloaded. Every shot picks a different take from last time and plays it a little faster or slower, so even automatic fire never repeats. Takes are evened out in loudness when they load, then each gun has its own level (the shotgun is the loudest).

Everything else is synthesized in the browser. Phone speakers can't play bass, so every sound carries its weight in the midrange (the gunshots get a boost around 2.2 kHz), and a soft clipper makes them loud without harsh distortion. It never goes past full scale, so even a whole magazine of automatic fire can't clip.

- **Your gunshot:** the recording with a room reverb and an outdoor echo, then the action: the slide cycling, the revolver hammer, the shotgun pump racked, or the sniper bolt worked. Then the casing bouncing on the ground (a plastic hull for the shotgun; a revolver keeps its brass). If a recording hasn't loaded, a synthesized shot plays instead.
- **The other player's shots:** you hear every shot they fire with their gun, quieter and duller, as if from across the field.
- **Hits:** a bullet impact and a hit-marker tick on a hit, a heavier impact and confirm tone on a kill, and sometimes a ricochet on a miss.
- **Reloads,** timed to each gun: magazine out, in, and the slide or charging handle (pistol, SMG, rifle); cylinder out, empties dumped, six rounds in, cylinder shut and hammer back (revolver); four shells pushed in and the pump racked (shotgun); bolt open, magazine swap, bolt closed (sniper). A dry click on empty.
- **Getting hit:** a thud for a hit, a sharper one with a ring for a headshot, and a heavier one when eliminated. Android phones also vibrate.
- **Headshots:** a high helmet ping on top of the hit sound.
- **Grenades:** the pin and the throw, then two clinks as it lands. The other phone hears the fuse: 7 square-wave beeps at 2.2 kHz, closer and closer together. Caught by the blast: a full explosion (crack, boom, punch, low thump and debris) as loud as the loudest gunshot, with a ring after it. A blast that misses you is a smaller version of the same explosion, about 5 dB quieter.
- **Flashbangs:** the pin, the spoon flying off and a whoosh, then a distant bang as it lands. Caught by one: a deafening bang, two close high tones beating against each other for the ringing, and everything else crossfaded to a copy through a low-pass filter (after the clipper, so the clipper's distortion can't put the top end back) until the white fades.
- **iPhone:** sounds play even with the silent switch on (iOS 17 and later), which also pauses music from other apps while you play. Audio starts on your first tap anywhere in the app.

## The look

Retro arcade, after [stakeupapp.com](https://stakeupapp.com/): pixel type (Press Start 2P for labels and buttons, VT323 for text), deep navy-purple with flat lime, cyan, yellow and magenta, thick black outlines with hard offset shadows, and CRT scanlines on the menu screens and on every button. The camera view itself stays clean. Menu screens add the starfield and the moving grid floor, and the home screen is an arcade cabinet: chasing marquee lights, a screen running a demo match (1P sweeps the reticle onto 2P, fires, and knocks out a health block), and a joystick deck. The fonts are bundled with the app, so they also work offline on `npm run phones`.

## Play it

```bash
npm install
npm install --prefix functions   # the clips page's server
```

### On phones (same Wi-Fi as this Mac)

```bash
npm run phones
```

Then on both phones open `https://<this Mac's Wi-Fi address>:4630` (for example `https://10.0.0.139:4630`). The page uses a self-signed certificate, so the browser warns the first time:

- **iPhone (Safari):** tap Show Details, then visit this website.
- **Android (Chrome):** tap Advanced, then Proceed.

Everything runs on this Mac: the game server is the Firebase emulator, so no internet is needed. The clips page is open here, with three sample clips to vote on, a pretend Google account for every browser, and clips aren't checked for nudity. It must be https because phones only allow the camera on secure pages.

### On a laptop

```bash
npm run laptop
```

Then open `http://localhost:4634`. Press the space bar to fire.

### Over the internet

The game is hosted at **https://phone-laser-tag-vyck.web.app** (Firebase project `phone-laser-tag-vyck`). It has a real certificate, so there are no warnings, on any network. To release a new version, run every check under Tests, then:

```bash
npm run deploy
```

**People who have the page open** when you release keep the version they loaded. Screens load from their own files, and those files are renamed in every release, so an old page can ask for one that's gone. It then reloads itself once, lands on the screen they tapped, and carries on with the new version. A match goes on where it was. The clip maker is loaded in the lobby, so a release during a match doesn't cost anyone their clips. If a file doesn't load for another reason, like no connection, there's a **Try again** button (`src/ui/Load.tsx`).

`npm run deploy` builds with `.env.production.local` (the project's web config) and deploys the site, the database rules and the sign-in settings. Local play never reads that file, so it always stays on the emulators.

The free plan allows 100 players connected at once and about 360 MB of site downloads a day. The AI runtime (14 MB) and model (7 MB) load from the jsDelivr CDN and Google's model storage, not from Firebase Hosting, so each new player uses Hosting for about 0.6 MB (the site, the 3D gun, the clip maker and two gun recordings), or 0.8 MB on a phone older than iOS 26. That's room for about 450 new players a day.

### Setting up the clips page

Once, in this order. Everything before step 5 is in your own Google account.

1. **Pay as you go.** In the [Firebase console](https://console.firebase.google.com/project/phone-laser-tag-vyck/overview), click Upgrade and pick Blaze. Set a budget alert, for example 5 dollars.
2. **Google sign-in.** Authentication, Sign-in method, Add new provider, Google. Turn it on, pick a support email (people see it) and save.
3. **Storage.** Storage, Get started, production mode, location `us-central1`.
4. **The picture check.** Open [Cloud Vision API](https://console.cloud.google.com/apis/library/vision.googleapis.com?project=phone-laser-tag-vyck) and click Enable.
5. **A contact address.** Put an email you're fine with everyone seeing in `contact` in `src/ui/brand.ts`, and read the rules and privacy pages (`src/screens/Legal.tsx`). They're a draft, not legal advice.
6. **The server.** `npm install --prefix functions`, then `npm run deploy:clips`. If it asks how long to keep container images, press Enter for the default.
7. **The website.** `npm run deploy`. Do this after step 6 even if you released the website before, or links to clips won't open.
8. **Make yourself the owner.** Open `#/review` on the website, sign in with Google and copy the account id it shows. In the Firebase console, open Realtime Database, Data, and add `clips` / `admins` / your id with the value `true`.
9. **Open it.** On `#/review`, tap Open.

Then post a clip and look at it from another phone. If clips always wait for you on `#/review`, the picture check isn't working: look at `npx firebase functions:log --project prod`. (Without `--project prod`, Firebase commands use the test project.)

`npm run deploy` releases the website and the database rules, and `npm run deploy:clips` the server. If you changed both, release the server first.

## The iPhone app

The app is the same game with the same players: someone in the app can play someone on the website. [Capacitor](https://capacitorjs.com) puts the build in a small iOS app (`ios/`). It needs iOS 16 or later.

**What's different in the app** (`src/native.ts`):

- The AI is inside it (about 41 MB in all), so nothing downloads before the first game.
- iOS asks for the camera once, not on every visit.
- Sharing a clip or a sticker goes straight to the iPhone's share sheet. Links and QR codes carry the website's address.
- A swipe from the bottom edge has to be done twice to leave the game, so a thumb on Fire doesn't.
- **Clips opens the website, and there's no Post button,** because Google doesn't let people sign in inside an app. Save the clip, or play on the website to post it. The app still tells you about a clip of you, and can remove it.

**There's no Xcode on this Mac,** so GitHub builds it (`.github/workflows/ios.yml`). Every push to `main` that touches the app builds it and opens it in a simulated iPhone, with a picture of it on the run's page. A tag sends it to TestFlight. If a run says it ran out of time but every step has a tick, the build was fine: GitHub sometimes [misses the end of a job](https://github.com/actions/runner/issues/4767). Run it again.

### Setting up TestFlight

1. **The app's id.** [Identifiers](https://developer.apple.com/account/resources/identifiers/list), +, App IDs, App. Description `Laser Tag`, Bundle ID explicit: `com.hedmon1.lasertag`. Register.
2. **The app.** [App Store Connect](https://appstoreconnect.apple.com/apps), +, New App. iOS, a name nobody else has, that Bundle ID, and any SKU, such as `lasertag`.
3. **A key.** Users and Access, Integrations, App Store Connect API, Team Keys, +. Access has to be **Admin**: with less, Apple refuses to sign the app. Download the `.p8` file (it can only be downloaded once) and note the Key ID and the Issuer ID. Keep the file out of this folder.
4. **Four secrets.** On GitHub: Settings, Secrets and variables, Actions, New repository secret.

| Name | What |
|---|---|
| `APPLE_TEAM_ID` | 10 characters, under Membership details on developer.apple.com/account |
| `ASC_KEY_ID` | The Key ID |
| `ASC_ISSUER_ID` | The Issuer ID |
| `ASC_KEY_P8` | Everything in the `.p8` file, with the BEGIN and END lines |

5. **Send it.**

```bash
git tag ios-v0.1.0
git push origin ios-v0.1.0
```

It takes GitHub and then Apple a while. When the build shows up in App Store Connect under TestFlight, make a group under Internal Testing, add yourself, and install it with the TestFlight app. People on your team need no review. For friends, use External Testing: the first build gets a short review by Apple. For the next version, use a higher number.

The secrets can't leak through someone else's pull request: the workflow never runs on them.

To build the app's files here: `npm run build:app`. `npm run icon` draws the icon.

## How to play

1. One player creates a game. The other joins with its 4-letter code (or the shared link). A third person is turned away.
2. The host picks a match, Rounds or Quick Draw, and how many kills or rounds win it, then starts.
3. After a 5-second countdown, put the crosshair on the other player and fire. Enough hits for your gun (four with the pistol, or two headshots) eliminate them, and 3 seconds later they're back. Throw a grenade to flush them out or a flashbang to white out their screen (see Frag grenades and The flashbang).
4. First to 10 kills wins, or most kills when time runs out. The scoreboard has the replays of your kills and the highlights. Play again keeps the same two players.

Each player picks a gun in the Armory before the game (see The guns). **Scope** (hold): real camera zoom on Android Chrome, by the gun's scope factor; a magnified view on iPhone (Safari doesn't let web pages zoom the camera).

**Play where only the two of you are in view.** The AI finds people, not specific people, so anyone under the crosshair counts as a hit on your opponent.

## Tools

- **Practice:** no server. Aim at a friend and fire with your equipped gun (the gun button at the top opens the Armory), or throw a grenade or flashbang. It logs every hit, headshot or miss, how sure the AI was, and the distance, the grenade's damage, and whether a flashbang caught anyone. "Boxes" draws what the AI sees: the dashed box is the person, the solid box is the part that counts.
- **Range test:** have a friend walk away from you and watch where the AI stops seeing them. Shows the camera resolution, checks per second and the time per check. You can switch between 1080p and 4K.

## Tests

```bash
npm run typecheck
npm test            # 513 unit tests: hit area, headshots, gun width and range, lag window, distance, crosshair lock, health rules, scoreboard and highlights, gun catalog, every gun's model, where each gun sits on seven screens and how it moves, the motion sensors with the phone held each way, the flashbang, the grenade, the red screen, turning the phone mid-throw, the replay's timing and what the recorder does when a phone can't keep up, captions that are true, names in challenge links, a duel's rounds, times and score, the generated rules file
npm run test:rules  # 135 database rules tests on the emulator, with two separate signed-in players
npm run test:clips  # 42 tests of the clips page's server on the emulators, with real videos and a stand-in for Google's picture check
npm run rules       # regenerates database.rules.json after a change to a gun, the flashbang or the grenade
npm run test:e2e    # pairs of Chrome browsers with fake cameras play full games on the emulators (about four minutes)
npm run test:release # what a release does to someone with the page open, and whether the real AI runs in the release build
npm run test:app    # the iPhone app's build in Chrome, with a stand-in for iOS on the other end
npm run test:sounds # renders every sound and checks it (no emulators needed)
```

`test:sounds` renders each sound offline in Chrome and checks that nothing is silent or clips (including 36 randomised shots from all six guns, 18 rounds of automatic fire and a burst), that every gun's recording loads, that each gunshot is loud through a simulated phone speaker (nothing below about 350 Hz), that the other player's shot is clearly quieter but still heard, that each reload ends on its last step inside that gun's reload time, and that a gun whose recording fails to load still fires. For the flashbang it checks that being caught is as loud as the loudest gunshot and one that misses you is clearly quieter, that your ears ring and then stop, that a gunshot during the white loses its top end and sounds normal again once it fades, and that a thrown one bangs as it lands. For headshots it checks the ping and the hurt sound. For grenades it checks that being caught is as loud as the loudest gunshot, that a blast that misses you is at least 4 dB quieter, and that the fuse beeps 7 times, faster and faster, all before the blast. It also checks that the first tap starts audio, and that shots fired while audio is blocked are dropped rather than all playing at once later. It writes a WAV of every sound to `tests/sound/out` so you can listen.

The E2E test runs a dev build with `?testdetector=1`, which swaps the AI for a stand-in that treats a magenta rectangle as a person. This test switch only exists in dev builds. Ann's fake camera films the rectangle and Bob's films an empty room. For the headshot match, a third feed films the rectangle further back and lower, so the crosshair is on its head.

It checks a full game. A third player is turned away, and Bob picks the shotgun in the Armory, which Ann then sees next to his name. Ann's crosshair locks on and Bob's doesn't, and Bob's shot at an empty room misses with nothing on screen, but both phones hear his shotgun. Bob's flashbang at the empty room catches nobody and starts recharging, while Ann hears it go off. Ann's Flash button lights up with Bob in view, and her flashbang turns Bob's screen white ("Flashed by Ann") with the bang beside him; the white fades and wears off, and he loses no health. Ann's gun recoils and fires a tracer, Bob's is out of view while he is down and comes back up when he respawns, and each phone plays the right sounds: its own shots, the other player's shots, the hits, the kill and the elimination. Ann's four pistol hits drop Bob's health step by step while Ann sees only hit markers (red on the kill), Bob's screen turns red and clears, he sees "Hit by Ann's Blip", his screen edges turn red at 25 HP, then he gets the kill cam, and he can't be hit while down. After that: respawn, spawn protection, a correct scoreboard, and Play again. In a second round Ann switches to the SMG and holds Fire: it fires automatically, and its eight hits go through the database and take Bob out, holding his screen red without strobing.

Then grenades. Bob respawns and throws one at the empty room: Ann gets the warning and hears the fuse and the blast, loses no health, and Bob's grenade starts recharging. Ann's Grenade button lights up with Bob in range, and her grenade warns Bob first, then lands over a second later and takes 60 ("Grenade from Ann. 4 m"), with the right sounds on both phones. The scoreboard records the grenade apart from the 8 gun hits, names Ann's longest hit and gun in the highlights, and shows Ann the photo of her last kill, because her phone in this match can't record video (and Bob, with no kills, nothing). She can still make a sticker of it.

At the same time, a second match runs with two fresh players and the head feed: Ann's crosshair turns to HEAD, one pistol headshot takes Bob to 50 ("Headshot by Ann's Blip") with a crowned hit marker, the second, fired sideways with her left thumb, takes him out ("Blip headshot"), and the scoreboard and highlights count both headshots.

In another they play a match with nothing changed. Ann gets Bob three times: he has to be back after 3 seconds each time, and nothing may cover her camera or stop her firing. At the end the scoreboard has a button for all three replays, and each one plays.

Another is played in rounds, first to 3, and both cameras film the other player. Ann gets Bob: the replay has to start within 2.5 seconds, move, and end on ELIMINATED while nobody can fire. Bob taps Continue, Ann saves hers and does too, and round 2 has to start on both phones together with full health and ammo. Bob wins that one and nobody taps anything: the next round starts by itself 13 seconds after the kill. Ann wins the match, and the saved replay is still there after a reload, on the scoreboard and under the home page, where it's deleted.

Another match checks the kill replays. Ann wins on her first kill: Bob still sees the photo of it, the match stays on screen a second longer, and the clip is made and plays by itself. The saved file is opened with `ffprobe` and `ffmpeg`: H.264 Baseline and AAC, 720x1280, the right length, no missing pictures, sound that doesn't clip, and the right things on screen at the start, the freeze frame and the end. The kill's photo has to be gone from the database. Then she wins a second round with a grenade, and both clips are there. It also makes a sticker and looks at the saved PNG: the size, the right person with nothing around them, the stamp, the name, and a white rim that never touches the edge. A second one, where the cut-out goes wrong on purpose, has to be a framed photo. The captions have to match the match, and writing your own has to change the words on the clip and nothing above them, and make a new sticker. Challenge has to share the right link.

In another they play a Quick Draw duel, first to 2. Nothing starts until both are ready, and both phones count ten steps. Ann fires before DRAW and loses round 1: both hear the buzzer and nobody hears the gun or the horn. Then both phones must have the server's time, sound the horn at the same moment, and agree on who won and how fast. Bob's miss doesn't end the round, and a second pull straight away does nothing. Ann wins the next two, the clip shows DRAW and her time, and Play again starts clean. Every one of its screens is checked at the six sizes too.

In the "turn" match both cameras film the other player, and their picture is tall upright and wide sideways, like a phone's. Ann hits Bob both ways, and he has to be the same distance away. Bob takes her out sideways, holding the left Fire button. Her page reloads while she's down: she has to be back in the match, respawn on time and still see the score. Her camera stops, as when a phone is locked, and has to start again by itself. She turns her phone and takes him out, so the turn is in her clip, and nobody may look stretched on either side of it. Bob turns his phone with his thumb on the left Fire button, which upright doesn't have, and the gun has to stop when he lets go. They finish 1 to 1. Then both fire at the same moment in a Quick Draw: one of them wins, and both phones agree who.

A third game checks the menus. It opens a challenge link and plays from it, tries a broken one, and reads the lobby's QR code off the screen with Chrome's own scanner: it has to be the join link. With the longest names allowed, every important button on Home, the join screen, the lobby, Settings, the Armory (all six guns) and the scoreboard must be fully visible without scrolling, uncovered, clear of the notch and at least 40 px in size. The match screen, Practice (all six guns) and the Range test are checked the same way, with every message showing: nothing may cover the crosshair, a button or the top bar. The gun is checked from the pixels it really paints: it has to be there, inside the bottom right quarter and off the crosshair. It does this at six sizes: a small and a normal iPhone upright and sideways with Safari's bars showing, one as a full-screen app, and a laptop. Screenshots go to `tests/e2e/out/screens`. In Practice it also holds both Fire buttons on the SMG and lets go of them one at a time, and checks how the gun moves: it drops out of view for the scope (and nothing is drawn), falls behind when the phone turns and catches up, and stays put with reduced motion. A stand-in for an iPhone's question about motion has to come on the Practice tap, before the camera's, and never again after a no. To run one game on its own: `E2E=screens npm run test:e2e` (or `main`, `headshots`, `clips`, `practice`).

When those are done, the clips page is opened and one more match runs by itself. Ann wins and posts her clip: she's asked to sign in, and it goes up. Bob is told on his scoreboard, watches it, upvotes, has a comment with a link refused and a normal one accepted, and then removes the clip, which has to disappear from Ann's screen too. Then the feed with 20 clips: both orders, loading more, blocking someone, "I'm in this clip", the owner's review page, and closing the whole page. Every new screen is checked at the six sizes.

After that, the buildings under the home page: each has to go up with its own replay playing on it, scrolling forwards and back. With three sample clips, Ann signs in, upvotes the second, and it has to be first the next time. It also runs with clips from two days ago, with reduced motion, and without 3D.

Three matches run at a time. More than that and the browsers are too busy to keep up, so checks that time something fail. If one does, close what else is running, or play them one by one with `AT_ONCE=1 npm run test:e2e`.

`test:release` builds the site twice, without the project's settings so it can't reach the real game, and serves it with the hosting settings from `firebase.json`. It swaps the second build in while a page from the first is open and taps Practice. It also checks that the browser never keeps an old page, that a missing file is "not found", and that the real AI loads and runs in the build.

`test:clips` posts real videos to the real functions. It checks what's refused (someone else's kill, an old one, a second post, the wrong shape or length, a file that isn't a video), what the picture check does to a clip, the words, the limits, who may remove what, and that a hidden clip's old address stops working.

`test:app` plays the app's build in Chrome with Capacitor's own bridge script. It checks that the AI runs without the internet, that the game signs in by itself once a lost connection is back, that links go to the website, that a clip reaches iOS as a real MP4, that the screen stays on during a match, and that the Xcode project has what Apple asks for. It can't show how the app feels on an iPhone.

The real AI model was checked separately in Chrome. It loads, runs on the GPU at about 15 checks a second, and finds no one in an empty room. Whether it reliably finds real players can only be checked with real people (see below). The browser tests use a stand-in for the cut-out AI too. The real one was checked separately on ten openly licensed photos, near, as small as someone 14 m away, and blurred in dim light.

The rules, clips, app and E2E tests need Java (`brew install openjdk`) and share the same ports, so run them one after another. `test:release` shares one with the clips tests. If `npm run phones` is already using the emulator ports, run the tests with `VITE_EMU_DB_PORT` / `VITE_EMU_AUTH_PORT` and a config on other ports.

## Playtest checklist (real phones)

**Before a release, do at least these:** 5 (a full game), 14 (the 3D gun and heat), 16 (kill replays), 12 (turning the phone), 20 (Quick Draw) and 21 (a long session). They cover what no test on this Mac can: a phone's speed, its camera and its speaker. Before opening the clips page, do 22. Before inviting anyone to the app, do 23.

1. **Practice, close:** a friend stands 3 m away. Fire at their chest, head, legs, and just beside them. Turn on Show boxes to see what counts.
2. **Range test:** the friend walks away slowly. Note where the AI stops boxing them, at 1080p and at 4K, indoors and outdoors.
3. **Hard poses:** sideways, crouching, running, arms up, partly behind a tree or a doorway.
4. **Light:** dim rooms and backlit (sun behind the player) are where person detectors struggle most.
5. **Two-player game:** a full round. Check that hits feel instant, the "Hit by" message is right, and the kill cam shows the moment.
6. **Sound:** shots should be loud on the phone speaker, also with the iPhone silent switch on, and you should hear the other player's shots.
7. **Guns:** a round with the SMG (hold Fire) and one with the shotgun up close and from beyond 12 m.
8. **Flashbang:** throw one with the other player at the edge of the view, and one from beyond 15 m. Check the white feels long enough to matter but not unfair, and the ringing isn't too loud.
9. **Headshots:** in Practice with Boxes on, aim at a friend's head at 3 m, 10 m and 20 m. Check that HEAD shows when the crosshair is on their head, and not on their neck or shoulders.
10. **Grenades:** throw one at a friend who is ready for it. Check they can get out of view on the warning if they move straight away, and can't if they don't. Check 60 up close and 35 from about 8 m.
11. **Red screen:** get shot by the pistol, then the SMG. It should be impossible to miss, but you should still be able to shoot back. If it's too much or too little, change `peak` and `settle` in `src/game/hurt.ts`.
12. **Turning the phone:** go through every menu upright and sideways, with Safari's bars showing. In a match, turn the phone and check the crosshair locks on again within a second.
13. **Playing sideways:** hold the phone in both hands. Check your thumbs reach every button, that you can hold Scope and fire at the same time, and that no button is under the notch.
14. **The 3D gun:** play a full round with it upright and sideways. Check it looks big without hiding the other player at long range, that firing the SMG stays smooth, and that the phone doesn't get hotter than before. To move it, change `AT` in `src/ui/viewmodel/layout.ts`; for its size upright, `UPRIGHT_ZOOM`.
15. **How the gun moves:** on an iPhone, tap Practice and allow motion. Check the motion question comes first, then the camera's, and that both work. Turn left, right, up and down, upright and sideways: the gun should lag behind the turn, never run ahead of it. Fire each gun, reload and hold Scope. For more or less sway, change `SWAY` in `src/ui/viewmodel/pose.ts`; for the kick, `FEEL`.
16. **Kill replays:** play a full match. Check that 3 seconds is long enough to get away before they're after you again (Respawn time in the lobby, `RULES_FOR` in `src/game/rules.ts` for what a game starts with), and that every kill's replay is on the scoreboard. Play one in Rounds too: the replay should start within a second or two of the kill and run smoothly. Save one, close the page and look for it under the home page. Then look at the clip on the scoreboard. Check it's smooth, the sound matches, and Share offers Save Video. Try it on an iPhone with iOS 26 or later and on an older one. If you get a photo instead of a video, that phone couldn't keep up. Also check the crosshair locks on as fast as before and the phone doesn't get hotter. To change the timing, edit `CLIP` in `src/replay/timeline.ts`.
17. **Stickers:** make one of a kill up close, one from far away, one of a friend who was running and one in a dim room. Check the whole head and both arms are there, and that Share offers Save Image. If good ones come out framed, or bad ones cut out, change `isClean` in `src/replay/cutout.ts`.
18. **Links:** scan the lobby's QR code with the other phone's camera, in a bright and a dark room. After a release, send a join link and a challenge link in the chats you use, and check the picture shows and the link still opens the right page.
19. **Captions:** check the ones it offers were true, and that a long one of your own can be read on the clip.
20. **Quick Draw:** play one outdoors in a clear space. Check that both horns sound together, that you can hear yours with your back turned, that DRAW feels fair on both phones, and that nobody loses a round by brushing Fire. To change the walk or the wait, edit `DUEL` in `src/game/duel.ts` (then `npm run rules`).
21. **A long session:** play three matches in a row on both phones without reloading. Check the crosshair locks on as fast in the last one as in the first, clips are still made, and how warm the phones get and how much battery it takes. In the middle of one, lock the phone for ten seconds and unlock it, then reload the page. You should be back in the match both times.
22. **The clips page:** first scroll down the home page on both phones, upright and sideways, and check the buildings move smoothly. Then, on two phones, get a kill, post it and sign in with Google. Check the other phone is told and can remove it. Post another, send its link to a chat and check it shows the clip's picture. Look at the page on mobile data. Try it from a link opened inside Instagram or another app: it should say to open Safari or Chrome before signing in. Report a clip, and approve it on `#/review`.
23. **The app:** the camera is asked for once and not on the next start, the AI starts, sounds play, and the screen stays on. Play a match against someone on the website. Share a clip and a sticker, and use Save Video and Save Image. Hold Fire near the bottom edge and check the game doesn't close. Turn the phone in a match.

If moving shots miss too often, widen the lag window in `src/game/constants.ts`. If shots beside people count, lower `HIT_WIDTH` in `src/game/personHit.ts`. If headshots land on necks, lower `HEAD.top` there. If the grenade is too easy or too hard to escape, change `GRENADE.fuseMs` in `src/game/grenade.ts` (then `npm run rules`).

## Layout

```
src/
  detect/people.ts          person detector: MediaPipe Object Detector loader (and the E2E stand-in)
  detect/peoplePipeline.ts  camera frames to the detector: center and full passes, results kept 0.7 s
  game/personHit.ts         hit area, the head, gun width and range, lag window, distance, crosshair lock, flashbang and blast catch (pure, unit tested)
  game/fire.ts              one shot, flashbang or grenade blast: kill cam grab, press-frame check, lag window
  game/flash.ts             the flashbang: range, recharge, how long the white lasts (written into database.rules.json)
  game/grenade.ts           the frag grenade: fuse, damage by distance, recharge, the fuse beeps (written into database.rules.json)
  game/hurt.ts              the red screen when you're shot: how strong, how long, and the limit on flashing (pure, unit tested)
  game/score.ts             the scoreboard and the match highlights (pure, unit tested)
  game/captions.ts          three captions from what really happened, and tidying your own (pure, unit tested)
  game/rounds.ts            Rounds: the break after a kill, Continue and the count (pure, unit tested; written into database.rules.json)
  game/duel.ts              Quick Draw: the walk, the wait, rounds and results (pure, unit tested; written into database.rules.json)
  game/guns.ts              the six guns: damage, firing, magazine, reload, range, sound (written into database.rules.json)
  game/rules.ts             health, headshot damage, respawn and protection (written into database.rules.json)
  net/game.ts               every database write the game makes, and the ordered hit sender
  ui/sound.ts               recorded gunshots per gun, synthesized actions, reloads, hits, headshots, flashbangs and grenades; starts audio on the first tap
  ui/useWeapon.ts           trigger, magazine and reload: semi, automatic and burst
  ui/Controls.tsx           the buttons under your thumbs, upright and sideways, for the match and Practice
  ui/gunModel.ts            what a box and a gun are, and the Armory's side view (pure, unit tested)
  ui/gunShapes.ts           the six guns' boxes
  ui/Gun.tsx                the gun in your hand: loads the 3D view, keeps the list of what happened to it, draws the tracer
  ui/viewmodel/layout.ts    where the gun is held and how the screen sees it (pure, unit tested)
  ui/viewmodel/pose.ts      the gun at any moment, from what happened to it: coming up, recoil, reload, scope, sway (pure, unit tested)
  ui/viewmodel/motion.ts    the phone's motion sensors, and asking an iPhone for them (unit tested)
  ui/viewmodel/mesh.ts      boxes to three.js meshes, and the flat shading with ink outlines
  ui/viewmodel/hand.ts      the glove and sleeve
  ui/viewmodel/viewmodel.ts puts one gun together and draws it
  replay/recorder.ts        the last 4 seconds of camera, compressed in memory, and when to step down (unit tested)
  replay/ring.ts            those seconds, always starting where a video can be opened (pure, unit tested)
  replay/replay.ts          everything drawn or heard over the camera, and what's kept when a kill lands
  replay/clips.ts           your last 20 kills and the ones you saved, and making their clips and stickers (unit tested)
  replay/saved.ts           keeping kills in this browser
  replay/scene.ts           draws one moment of a kill, for the clip and for the replay right after it
  replay/timeline.ts        the clip's speed, zoom and cuts (pure, unit tested)
  replay/kill.ts            what a kill keeps, how it was done in words, and its sounds (pure, unit tested)
  replay/compose.ts         makes the MP4; film.ts opens the recording, paint.ts draws over it, clipSound.ts mixes the sound
  replay/portrait.ts        the close-up of the last person you hit (unit tested)
  replay/cutout.ts          the cut-out: the right person, whether it's good enough, and the white rim (pure, unit tested)
  replay/sticker.ts         makes the PNG, cut out or framed
  detect/cutter.ts          the cut-out AI: its download, and its stand-in for tests
  ui/Clips.tsx              the clip on the scoreboard, Your replays, the sticker, the captions, and Share or Save
  ui/brand.ts               the game's name and address, for the page, link previews, clips and stickers
  ui/Load.tsx               loading a screen: a new release while the page is open, and Try again
  ui/router.ts              the pages after the #, and making the join and challenge links
  ui/LinkButton.tsx         sends a link: the share sheet, or a copy
  ui/Qr.tsx                 a QR code
  ui/useNewGame.ts          your name, and making a game with it (home screen and challenge)
  ui/throwables.tsx         what you throw: the shared recharge, button and throw; the grenade's icon and the warning
  ui/flashbang.tsx          the Flash button, the throw, and the white screen
  ui/duel.tsx               a duel on screen: the count, the horn, false starts, the result and Ready
  ui/rounds.tsx             the break on screen: the replay, Save, Continue and the count
  ui/Killcam.tsx            plays a kill's replay live, without making a video first
  ui/hurt.tsx               the red screen and the low health edges
  ui/Sheet.tsx              what opens over a menu: Settings, Stats, Help
  ui/GunTile.tsx            your gun in one row that opens the Armory (home screen and lobby)
  ui/GunPreview.tsx         a gun side-on, for the Armory, home screen and lobby
  ui/Arcade.tsx             the home screen's cabinet art: the demo match and the control deck
  ui/showcase/blocks.ts     the cabinet, the tower and the castle, block by block, and how each block flies (pure, unit tested)
  ui/showcase/stage.ts      draws them with three.js, with a hole where the clip shows through
  ui/showcase/corners.ts    lays a video onto a tilted screen (pure, unit tested)
  ui/showcase/pace.ts       what scrolling does to them (pure, unit tested)
  ui/showcase/Showcase.tsx  what's on their screens, and voting
  ui/theme.css              the arcade look: colours, pixel fonts, panels, HUD, CRT scanlines
  clips/api.ts              what the clips page and its server agree on: requests, limits, the order of the list
  clips/server.ts           asking the server, uploading, and whether the page is open
  clips/account.ts          the Google account, beside the game's own sign-in
  clips/feed.ts             the list, comments, your upvotes, clips of you, and who you blocked
  clips/text.ts             "3 h", "1.2k", and browsers where Google doesn't sign anyone in (pure, unit tested)
  ui/PostSheet.tsx          the Post button and what it opens
  ui/AccountSheet.tsx       signing in, the nickname, and deleting the account
  ui/Starring.tsx           "Annie posted a clip of you"
  native.ts                 what's different in the iPhone app
  screens/                  Home, Challenge, Armory, Lobby, Live, Scoreboard, Practice, RangeTest, ClipsPage, Review, Legal
functions/src/              the clips page's server: index.ts (the three functions), post.ts (a new clip), video.ts (checks and shrinks it),
                            look.ts (Google's picture check), words.ts, limits.ts, people.ts, actions.ts (everything else), share.ts (a clip's link)
storage.rules               the clips' files: anyone with the address can read one, and only the server writes
ios/                        the Xcode project. capacitor.config.json and `npx cap sync` fill it in
.github/workflows/ios.yml   builds the app, and sends it to TestFlight
public/sounds/guns/         one MP3 per gun (built by scripts/build-gun-sounds.mjs)
scripts/build-rules.mjs     writes database.rules.json from named pieces and the game's numbers (npm run rules)
scripts/build-app.mjs       builds the game for the app, with the AI inside (npm run build:app)
scripts/build-icon.mjs      draws the app's icon and launch picture (npm run icon)
scripts/open-clips.mjs      opens the clips page on the emulators, with sample clips (npm run phones and laptop do it)
scripts/build-examples.mjs  makes public/examples, with scripts/examples.ts (npm run examples; needs ffmpeg)
scripts/build-preview.mjs   draws public/preview.png, with scripts/preview.ts (npm run preview-image)
tests/unit  tests/rules  tests/clips  tests/e2e  tests/app  tests/sound  tests/release
```

The earlier version that identified players by printed codes is saved in `../laser-tag-codes-version.zip`.

## Known limits

- Anyone in view counts as a person. Play in a space with just the two of you.
- The detector finds people in normal poses and light. Very dark scenes, heavy backlight, or someone mostly hidden can be missed.
- Distance is an estimate based on a standing adult's height. Crouching players read as farther away.
- iPhone browsers don't allow vibration or camera zoom.
- On iPhones older than iOS 17, the silent switch mutes the game. Flip it off to hear the shots.
- Kill replays need iOS 16.4 or later, or a recent Chrome. Otherwise you get the photo.
- First visit downloads about 21 MB of AI (runtime and model), cached after that. The lobby starts loading it early. Your first sticker downloads 16 MB more.
- If someone stands right behind or beside your friend, part of them can end up in the sticker.
- Replays you haven't saved live in the page: reloading it loses them, but not the match. Saved ones are in this browser only. An iPhone can clear a website's storage if you don't open it for a week, so share the ones you really want to keep.
- The clips page's picture check looks at 4 frames, so something bad can still get through. Reports are there for that.
- In the iPhone app you can't post clips, and a shared link opens the website, not the app.
- If the host leaves mid-game, the game still ends on time, but only the host can start another round.
