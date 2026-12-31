// Photographs the 3D wall without the phone, for the stills that stand in for it (src/assets/wall/).
// Run after changing anything in src/scene/: npm run build && npm run stills
import { writeFileSync } from 'node:fs';
import { preview } from 'astro';
import { launchBrowser } from './lib/browser.mjs';

const VIEWS = { wide: { width: 1600, height: 1000 }, tall: { width: 860, height: 1720 } };

const server = await preview({ root: '.', server: { port: 4399 }, logLevel: 'error' });
const browser = await launchBrowser();
try {
  for (const [shape, viewport] of Object.entries(VIEWS))
    for (const theme of ['light', 'dark']) {
      const page = await browser.newPage({ viewport, colorScheme: theme, reducedMotion: 'reduce' });
      // Drawn on the processor, the scene would pick its fastest quality. Naming a graphics card gives the sharpest.
      await page.addInitScript(() => {
        const original = WebGL2RenderingContext.prototype.getParameter;
        WebGL2RenderingContext.prototype.getParameter = function (name) {
          return name === 0x9246 ? 'Stills' : original.call(this, name);
        };
      });
      await page.goto(`http://localhost:${server.port}/android-portfolio/`);
      await page.locator('[data-3d-toggle]').click();
      await page.locator('[data-story][data-mode="3d"]').waitFor({ timeout: 60_000 });
      const picture = await page.evaluate(() => document.querySelector('[data-story]').__story.getScene().still());
      const file = `src/assets/wall/${shape}-${theme}.webp`;
      const bytes = Buffer.from(picture.split(',')[1], 'base64');
      writeFileSync(file, bytes);
      console.log(`Wrote ${file} (${(bytes.length / 1024).toFixed(0)}KB)`);
      await page.close();
    }
} finally {
  await browser.close();
  await server.stop();
}
