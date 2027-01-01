import cloudflare from '@cloudflare/oxlint-config';
import { defineConfig } from 'oxlint';

export default defineConfig({
  extends: [cloudflare],
  env: cloudflare.env,
  ignorePatterns: cloudflare.ignorePatterns,
  options: {
    // tsc checks the types in `npm run typecheck`.
    typeCheck: false,
  },
  categories: {
    correctness: 'error',
  },
  rules: {
    // jsx-dom builds each element once, so there is no list to match keys in.
    'react/jsx-key': 'off',
    // What Crack and PostHog answer is read as the types declared for it, without checks.
    'typescript/no-unsafe-type-assertion': 'off',
  },
});
