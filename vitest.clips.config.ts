import { defineConfig } from 'vitest/config';

// Runs inside `firebase emulators:exec --only auth,database,functions,storage`, against the built
// functions, one file at a time so they never share a database.
export default defineConfig({
  test: {
    include: ['tests/clips/**/*.test.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 30000,
    hookTimeout: 60000,
  },
});
