#!/usr/bin/env node
// Draws the home-screen icons (icon-180/192/512.png) and the link preview (art/share.png) from the SVGs.
// Needs the sharp package: SHARP_PATH=/path/to/node_modules/sharp node scripts/build_share_images.mjs
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)(process.env.SHARP_PATH || 'sharp');
const icon = readFileSync('icon.svg', 'utf8').replace(/rx="40"/, 'rx="0"');   // phones round the corners themselves
for (const n of [180, 192, 512]) await sharp(Buffer.from(icon), { density: 72 * n / 192 }).resize(n, n).png().toFile(`icon-${n}.png`);
const bird = readFileSync('art/mascot-go.svg', 'utf8').replace(/<\?xml[^>]*>/, '').replace(/<svg [^>]*>/, '<svg x="700" y="85" width="460" height="460" viewBox="0 0 200 200">');
const card = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FBD38D"/><stop offset=".62" stop-color="#F2A65A"/><stop offset="1" stop-color="#E8833A"/></linearGradient></defs>
  <rect width="1200" height="630" fill="url(#g)"/>${bird}
  <g fill="#1F2A37"><text x="80" y="300" font-family="Georgia,'DejaVu Serif',serif" font-weight="700" font-size="210">GO</text>
  <text x="84" y="385" font-family="Georgia,'DejaVu Serif',serif" font-weight="700" font-size="44">Should you go birding</text>
  <text x="84" y="440" font-family="Georgia,'DejaVu Serif',serif" font-weight="700" font-size="44">this morning?</text>
  <text x="84" y="545" font-family="Helvetica,'DejaVu Sans',sans-serif" font-size="30">day-bird.com</text></g></svg>`;
await sharp(Buffer.from(card)).png().toFile('art/share.png');
