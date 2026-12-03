// One-off helper: renders icons/*.svg to PNG with Playwright (installed in the dev environment).
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const browser = await chromium.launch();
  for (const [svg, out, size] of [['icon.svg', 'icon-192.png', 192], ['icon.svg', 'icon-512.png', 512], ['maskable.svg', 'icon-maskable-512.png', 512]]) {
    const page = await browser.newPage({ viewport: { width: size, height: size } });
    const data = fs.readFileSync(path.join(__dirname, '../icons', svg));
    await page.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${data.toString('base64')}" width="${size}" height="${size}"></body>`);
    await page.screenshot({ path: path.join(__dirname, '../icons', out), omitBackground: true });
    await page.close();
  }
  await browser.close();
})();
