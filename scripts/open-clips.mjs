// Opens the clips page on the emulators, so it can be tried on this computer and on phones
// (npm run phones). On the website the owner does it, on #/review.
const HOST = process.env.FIREBASE_DATABASE_EMULATOR_HOST ?? '127.0.0.1:9000';
const r = await fetch(`http://${HOST}/clips/open.json?ns=demo-laser-tag-default-rtdb`, { method: 'PUT', headers: { authorization: 'Bearer owner' }, body: 'true' });
if (!r.ok) throw new Error(`The emulator said ${r.status}`);
console.log('The clips page is open');
