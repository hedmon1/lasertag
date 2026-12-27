// What a clip's link opens: /c/{id}. Chats and social sites read the picture and the caption from
// it. A person goes straight on to the clips page.
import { getStorage } from 'firebase-admin/storage';
import type { ClipCard } from '../../src/clips/api.ts';
import { BRAND, GAME_NAME } from '../../src/ui/brand.ts';
import { isId, read } from './store.ts';

const SITE = `https://${BRAND.address}`;
const safe = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fileUrl = (name: string) => `https://firebasestorage.googleapis.com/v0/b/${getStorage().bucket().name}/o/${encodeURIComponent(`clips/${name}`)}?alt=media`;

/** The page for `id`. A clip that's gone, or while the page is closed, gets the game's own preview. */
export async function sharePage(id: string): Promise<string> {
  const card = isId(id) && (await read<boolean>('open')) === true ? await read<ClipCard>(`public/${id}`) : null;
  const title = card ? card.caption || `A kill by ${card.name}` : GAME_NAME;
  const about = card ? `Posted by ${card.name}. ${BRAND.about}` : BRAND.about;
  const meta: [string, string][] = [
    ['og:type', card ? 'video.other' : 'website'], ['og:site_name', GAME_NAME], ['og:title', title], ['og:description', about],
    ['og:image', card ? fileUrl(`${card.file}-wide.jpg`) : `${SITE}/preview.png`], ['og:image:width', '1200'], ['og:image:height', '630'],
    ...(card ? ([['og:video', fileUrl(`${card.file}.mp4`)], ['og:video:type', 'video/mp4'], ['og:video:width', '540'], ['og:video:height', '960']] as [string, string][]) : []),
  ];
  const to = `/#/clips/${isId(id) ? id : ''}`;
  // Some chats run the page before they read it, and would be sent on too. They say who they are.
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safe(title)}</title>
<meta name="description" content="${safe(about)}">
${meta.map(([k, v]) => `<meta property="${k}" content="${safe(v)}">`).join('\n')}
<meta name="twitter:card" content="summary_large_image">
<style>body{margin:0;background:#0b0a1f}a{color:#26e0ff}</style>
<script>if(!/bot|crawl|spider|preview|facebookexternalhit|whatsapp|slurp/i.test(navigator.userAgent))location.replace(${JSON.stringify(to)})</script>
</head>
<body><noscript><a href="${to}">Watch the clip</a></noscript></body>
</html>
`;
}
