// What's different inside the iPhone app. It's the same game: `npm run build:app` builds it with
// __APP__ on, and the website's build leaves all of this out.
//
//   - links and QR codes carry the website's address. The app's own is only good on this phone
//   - files and links go to iOS's share sheet through the app, which works on every iOS version
//   - the clips page opens in the browser, because Google doesn't let people sign in inside an app
import { BRAND } from './ui/brand.ts';

export const IN_APP = __APP__;

/** The website, wherever this runs. */
export const site = () => (IN_APP ? `https://${BRAND.address}` : location.origin);

/** A page of the website from inside the app (opens the browser), or just a page of this one. */
export const webPage = (path: string) => `${IN_APP ? `${site()}/` : ''}#/${path}`;

/** Closing the share sheet counts as an error. It isn't one. */
const quietly = (p: Promise<unknown>) => p.then(() => {}, () => {});

export async function shareFile(file: File): Promise<void> {
  if (!__APP__) return quietly(navigator.share({ files: [file] }));
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
  // iOS shares files, not bytes. The cache folder is emptied by iOS when it needs the space, and
  // a second share of the same clip writes over the first.
  const { uri } = await Filesystem.writeFile({ path: file.name, directory: Directory.Cache, data: await base64(file) });
  await quietly(Share.share({ files: [uri] }));
}

export async function shareLink(link: { title: string; text: string; url: string }): Promise<void> {
  if (!__APP__) return navigator.share(link);
  const { Share } = await import('@capacitor/share');
  await quietly(Share.share(link));
}

/** Lets the screen turn off again when the game is over. */
export function keepScreenOn(): () => void {
  if (!__APP__) return () => {};
  // Pass the module along, never the plugin: a plugin answers to any name, `then` too, so a promise
  // would call it as if it were one.
  const module = import('@capacitor-community/keep-awake');
  void module.then((m) => m.KeepAwake.keepAwake()).catch(() => {});
  return () => void module.then((m) => m.KeepAwake.allowSleep()).catch(() => {});
}

const base64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
