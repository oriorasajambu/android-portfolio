// Renders the 1200x630 social image to public/og.png. Run: node scripts/build-og.mjs
import { readFileSync } from 'node:fs';
import { launchBrowser } from './lib/browser.mjs';

const [profile] = JSON.parse(readFileSync('src/content/profile.json', 'utf8'));
const data = (file, type) => `url(data:${type};base64,${readFileSync(file).toString('base64')})`;
const font = (name) => data(`src/assets/fonts/${name}.woff2`, 'font/woff2');
const logo = readFileSync('src/components/Logo.astro', 'utf8').match(/<svg[\s\S]*<\/svg>/)[0];
const screen = readFileSync('public/showcase/qr-receipt.svg', 'utf8');

const html = `<!doctype html><html><head><style>
@font-face{font-family:Figtree;src:${font('Figtree')};font-weight:300 900}
@font-face{font-family:Fraunces;src:${font('Fraunces')};font-weight:500}
body{margin:0;width:1200px;height:630px;overflow:hidden;position:relative;color:#20211D;font-family:Figtree;background:${data('src/assets/wall/wide-light.webp', 'image/webp')} right center/cover}
.ink{fill:#20211D}.core{fill:#4F7769}
.copy{position:absolute;left:72px;top:0;bottom:0;width:520px;display:grid;align-content:center}
.logo{position:absolute;left:72px;top:52px}
h1{font:500 92px/1 Fraunces;margin:0;letter-spacing:-.03em}
.role{font-size:32px;font-weight:500;margin:18px 0 0}
.tag{font-size:26px;color:#4B4A42;margin:14px 0 0;line-height:1.35}
.phone{position:absolute;left:792px;top:64px;padding:10px;border-radius:42px;rotate:3deg;background:linear-gradient(120deg,#EEF6F3,#A7CDBF 22%,#86B1A2 60%,#C4DED5);box-shadow:inset 0 0 0 1px #ffffff80,12px 26px 36px #20211d4d}
.phone svg{display:block;width:250px;height:auto;border-radius:33px}
</style></head><body>${logo}<div class="copy"><h1>${profile.name}</h1><p class="role">${profile.title}</p><p class="tag">${profile.tagline}</p></div><div class="phone">${screen}</div></body></html>`;

const browser = await launchBrowser();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: 'public/og.png' });
await browser.close();
console.log('Wrote public/og.png');
