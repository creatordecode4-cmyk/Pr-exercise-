// Run: node apps/mobile/scripts/icons.js (uses the pre-installed Playwright). Renders the brand mark (badge text from brand.ts) to every PNG app.json points at.
const { chromium } = require('playwright');
const path = require('path');
const root = path.resolve(__dirname, '../../..');
const font = 'data:font/ttf;base64,' + require('fs').readFileSync(root + '/node_modules/@expo-google-fonts/barlow-condensed/800ExtraBold/BarlowCondensed_800ExtraBold.ttf').toString('base64');
// Badge text from packages/core/brand.ts, so a rename regenerates the icons.
const badge = require('fs').readFileSync(root + '/packages/core/brand.ts', 'utf8').match(/badge: '([^']+)'/)[1];
const out = (f) => path.join(root, 'apps/mobile/assets', f);
// kind: full (bg + badge), fg (badge only, adaptive safe zone), bg (solid), mono (white glyph), splash (badge, transparent)
const page = (size, kind) => {
  const bg = kind === 'full' || kind === 'bg' ? '#070B16' : 'transparent';
  const scale = kind === 'fg' || kind === 'mono' ? 0.5 : kind === 'splash' ? 0.62 : 0.64;
  const b = Math.round(size * scale);
  const fill = kind === 'mono' ? '#FFFFFF' : '#FFC400';
  const ink = kind === 'mono' ? 'transparent' : '#070B16';
  const glyph = kind === 'bg' ? '' : kind === 'mono'
    ? `<div style="font:800 ${Math.round(b * 0.62)}px B;color:#fff;letter-spacing:-0.02em">${badge}</div>`
    : `<div style="width:${b}px;height:${b}px;border-radius:${Math.round(b * 0.24)}px;background:${fill};display:flex;align-items:center;justify-content:center;
        box-shadow:0 0 ${Math.round(b * 0.18)}px rgba(255,196,0,${kind === 'full' ? 0.35 : 0})">
        <span style="font:800 ${Math.round(b * 0.56)}px B;color:${ink};letter-spacing:-0.02em;transform:skewX(-8deg)">${badge}</span></div>`;
  return `<html><head><style>@font-face{font-family:B;src:url(${font})}html,body{margin:0;background:${bg}}</style></head>
    <body><div style="width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center">${glyph}</div></body></html>`;
};
(async () => {
  const browser = await chromium.launch();
  const jobs = [['icon.png', 1024, 'full'], ['android-icon-foreground.png', 512, 'fg'], ['android-icon-background.png', 512, 'bg'],
    ['android-icon-monochrome.png', 432, 'mono'], ['splash-icon.png', 1024, 'splash'], ['favicon.png', 48, 'full'],
    ['notification-icon.png', 96, 'mono']];
  for (const [file, size, kind] of jobs) {
    const p = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    await p.setContent(page(size, kind));
    await p.evaluate(async () => { await document.fonts.load('800 40px B'); await document.fonts.ready; });
    await p.screenshot({ path: out(file), omitBackground: kind !== 'full' && kind !== 'bg' });
    await p.close();
  }
  await browser.close();
  console.log('done');
})();
