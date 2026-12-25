#!/usr/bin/env node
// Draws the pictures the emails use (art/email/*.png), because Gmail and Outlook do not show SVG.
// Mascots sit in a cream disc and birds on a cream tile, so the ink shapes stay visible when a mail app goes dark.
// Needs the sharp package: SHARP_PATH=/path/to/node_modules/sharp node scripts/build_email_images.mjs
import { readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)(process.env.SHARP_PATH || 'sharp');
const CREAM = '#F6F3EC';
mkdirSync('art/email', { recursive: true });
const place = (file, x, y, size) => readFileSync(file, 'utf8').replace(/<\?xml[^>]*>/, '')
  .replace(/<svg [^>]*viewBox="([^"]+)"[^>]*>/, (_, box) => `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="${box}">`);
const save = (svg, out) => sharp(Buffer.from(svg)).png({ palette: true }).toFile(out);
for (const g of ['go', 'maybe', 'stay']) {
  await save(`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><circle cx="120" cy="120" r="120" fill="${CREAM}"/>${place(`art/mascot-${g}.svg`, 30, 28, 180)}</svg>`, `art/email/${g}.png`);
}
for (const f of readdirSync('art/birds').filter((n) => n.endsWith('.svg'))) {
  await save(`<svg xmlns="http://www.w3.org/2000/svg" width="168" height="168"><rect width="168" height="168" rx="24" fill="${CREAM}"/>${place(`art/birds/${f}`, 14, 14, 140)}</svg>`, `art/email/${f.replace('.svg', '.png')}`);
}
