import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const libraries = Object.keys(JSON.parse(readFileSync(new URL('./functions/package.json', import.meta.url), 'utf8')).dependencies);

// Turns functions/src into the one file Firebase runs, with the code it shares with the game in
// it. Its libraries stay outside: Firebase installs them from functions/package.json.
export default defineConfig({
  publicDir: false,
  build: {
    ssr: 'functions/src/index.ts',
    outDir: 'functions/lib',
    emptyOutDir: true,
    target: 'node24',
    minify: false,
    sourcemap: true,
    rolldownOptions: {
      external: (id) => libraries.some((name) => id === name || id.startsWith(`${name}/`)),
      output: { entryFileNames: 'index.js' },
    },
  },
});
