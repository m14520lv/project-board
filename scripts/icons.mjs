// App icons (D-169). Usage: npm run icons
// Renders public/icons/icon.svg (macOS shape, transparent margin) and icon-maskable.svg (full bleed) into the PNG sizes
// the web app manifest and Safari's Add to Dock use. Re-run after editing either SVG, and commit the PNGs.
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const dir = new URL('../public/icons/', import.meta.url);
const jobs = [
  { svg: 'icon.svg', out: 'icon-192.png', size: 192, transparent: true },
  { svg: 'icon.svg', out: 'icon-512.png', size: 512, transparent: true },
  { svg: 'icon-maskable.svg', out: 'icon-maskable-192.png', size: 192, transparent: false },
  { svg: 'icon-maskable.svg', out: 'icon-maskable-512.png', size: 512, transparent: false },
  { svg: 'icon-maskable.svg', out: 'apple-touch-icon.png', size: 180, transparent: false },
  // The Mac app's icon (D-172): mac/build.sh scales it into AppIcon.icns.
  { svg: 'icon.svg', out: '../../mac/AppIcon-1024.png', size: 1024, transparent: true },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const job of jobs) {
  const svg = await readFile(new URL(job.svg, dir), 'utf8');
  await page.setViewportSize({ width: job.size, height: job.size });
  await page.setContent(
    `<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${job.size}px;height:${job.size}px}</style>${svg}`,
  );
  await page.screenshot({ path: new URL(job.out, dir).pathname, omitBackground: job.transparent, clip: { x: 0, y: 0, width: job.size, height: job.size } });
  console.log(`public/icons/${job.out}`);
}
await browser.close();
