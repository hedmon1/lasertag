// The game's name and address, in one place: they're on every clip that leaves the phone.
// The page's title and link preview use it too (vite.config.ts). After a change, run
// `npm run preview-image` to draw the preview picture again.
export const BRAND = {
  /** Two words: the second one is in lime. */
  name: ['Laser', 'Tag'] as const,
  address: 'phone-laser-tag-vyck.web.app',
  /** Shown on the rules and privacy pages, for reports and questions. Everyone can see it. '' leaves it out. */
  contact: '',
  about: 'Laser tag with your phone cameras. 2 players, nothing to install.',
};

export const GAME_NAME = BRAND.name.join(' ');
/** What the videos and pictures it makes are called. */
export const FILE_NAME = BRAND.name.join('-').toLowerCase();
