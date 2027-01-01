import { defineConfig } from 'rolldown';
import pkg from './package.json' with { type: 'json' };
import { POSTHOG_TOKEN } from './src/config.ts';

if (!POSTHOG_TOKEN.startsWith('phc_')) {
  throw new Error('Set POSTHOG_TOKEN in src/config.ts to your PostHog project token (phc_…).');
}

const fileName = `${pkg.name}.user.js`;
const releaseUrl = `https://github.com/hexain99/crack-original-thumbnails/releases/latest/download/${fileName}`;

const metadata: Array<[key: string, value?: string]> = [
  ['name', '크랙 오리지널 썸네일 수집'],
  ['namespace', pkg.name],
  ['version', pkg.version],
  ['description', pkg.description],
  ['updateURL', releaseUrl],
  ['downloadURL', releaseUrl],
  ['match', 'https://crack.wrtn.ai/*'],
  ['run-at', 'document-idle'],
  ['noframes'],
  ['grant', 'GM_getValue'],
  ['grant', 'GM_setValue'],
  ['grant', 'GM_registerMenuCommand'],
  ['grant', 'GM_xmlhttpRequest'],
  ['connect', 'cloudfront.net'],
  ['connect', 'wrtn.ai'],
];

const banner = [
  '// ==UserScript==',
  ...metadata.map(([key, value = '']) => `// @${key.padEnd(12)} ${value}`.trimEnd()),
  '// ==/UserScript==',
  '',
].join('\n');

export default defineConfig({
  input: 'src/main.tsx',
  platform: 'browser',
  output: { file: `dist/${fileName}`, format: 'iife', minify: true, postBanner: banner },
});
