import { expect, test, type Page } from '@playwright/test';

const STUDIES = ['qr-payments', 'card-management', 'qris-tap', 'qris-transfer', 'cross-border-qr', 'cardless'];

const FEATURES = ['qr', 'cards', 'tap', 'transfer', 'xb', 'cardless'];

const story = (page: Page) => page.locator('[data-story]');
const canvas = (page: Page) => page.locator('[data-scene-host] canvas');
const toggle3D = (page: Page) => page.locator('[data-3d-toggle]');
const message = (page: Page) => page.locator('[data-message]');
/** One feature's chapter on the homepage. */
const chapter = (page: Page, id: string) => page.locator(`section#${id}`);
const step = (page: Page, id: string, n: number) => chapter(page, id).locator('[data-step-btn]').nth(n);
const shot = (page: Page, id: string) => chapter(page, id).locator('[data-shot][data-active]');
const panel = (page: Page, id: string) => chapter(page, id).locator('[data-panel][data-active]');

function trackErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function waitFor3D(page: Page) {
  await expect(story(page)).toHaveAttribute('data-mode', '3d', { timeout: 20_000 });
  await expect(canvas(page)).toBeAttached();
}

/** Tests draw 3D on the processor, which the site spares its visitors. This makes the browser name a graphics card. */
async function pretendGraphicsCard(page: Page) {
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getParameter;
    const RENDERER_NAMES = [0x1f01, 0x9246]; // RENDERER, UNMASKED_RENDERER_WEBGL
    WebGL2RenderingContext.prototype.getParameter = function (name: number): unknown {
      return RENDERER_NAMES.includes(name) ? 'Test graphics card' : original.call(this, name);
    };
  });
}

type Scene = { inspect(): { turn: number; frames: number } };
const inspect = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('[data-story]') as HTMLElement & { __story: { getScene(): Scene | null } };
    return root.__story.getScene()?.inspect() ?? null;
  });

test.describe('navigation', () => {
  test('home renders hero, sections and study links', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await expect(page.getByRole('heading', { level: 1, name: 'Rio Wirawan' })).toBeVisible();
    for (const id of ['work', 'capabilities', 'experience', 'contact']) await expect(page.locator(`#${id}`)).toBeAttached();
    await page.getByRole('link', { name: 'Read the QR payments study' }).click();
    await expect(page).toHaveURL(/\/android-portfolio\/work\/qr-payments\/$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('QR payments and receipt feedback');
    expect(errors).toEqual([]);
  });

  for (const slug of STUDIES) {
    test(`direct study URL and refresh: ${slug}`, async ({ page }) => {
      const res = await page.goto(`work/${slug}/`);
      expect(res?.status()).toBe(200);
      await page.reload();
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('Illustration, synthetic data')).toBeVisible();
      await expect(page.locator('.chapter:not(.hero) .shot img')).toHaveCount(3);
    });
  }

  test('homepage links every study, and study pages chain previous/next', async ({ page }) => {
    await page.goto('./');
    for (const slug of STUDIES) await expect(page.locator(`#work a[href$="/work/${slug}/"]`)).toHaveCount(1);
    await page.goto('work/qris-tap/');
    await expect(page.locator('a[rel="prev"]')).toHaveAttribute('href', /work\/card-management\/$/);
    await expect(page.locator('a[rel="next"]')).toHaveAttribute('href', /work\/qris-transfer\/$/);
    await page.goto('work/cardless/');
    await expect(page.locator('a[rel="next"]')).toHaveAttribute('href', /work\/qr-payments\/$/);
  });

  test('the wall has one chapter per feature, in study order', async ({ page }) => {
    await page.goto('./');
    await expect(page.locator('#work h2')).toHaveText([
      'QR payments',
      'Card management',
      'QRIS Tap',
      'QRIS Transfer',
      'Cross-border QR',
      'Cardless',
    ]);
    expect(await page.locator('[data-jump]').evaluateAll((links) => links.map((a) => a.getAttribute('href')))).toEqual(
      FEATURES.map((f) => `#${f}`),
    );
  });

  test('the feature rail jumps to a chapter and marks it', async ({ page }) => {
    await page.goto('./');
    await page.getByRole('link', { name: 'QRIS Tap', exact: true }).click();
    await expect.poll(async () => Math.abs((await chapter(page, 'tap').boundingBox())!.y)).toBeLessThan(5);
    await expect(page.locator('[data-jump][href="#tap"]')).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('[data-jump][aria-current]')).toHaveCount(1);
  });

  test('unknown URL shows recovery links', async ({ page }) => {
    await page.goto('does-not-exist/');
    await expect(page.getByRole('heading', { name: "This page isn't here." })).toBeVisible();
    for (const slug of STUDIES) await expect(page.locator(`a[href$="/work/${slug}/"]`)).toHaveCount(1);
    await page.getByRole('link', { name: 'Card management under partial failure' }).click();
    await expect(page).toHaveURL(/work\/card-management\/$/);
  });

  test('skip link moves focus to main content', async ({ page }) => {
    await page.goto('./');
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Skip to content' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main$/);
  });

  test('every image has alternative text', async ({ page }) => {
    for (const path of ['./', ...STUDIES.map((s) => `work/${s}/`)]) {
      await page.goto(path);
      expect(await page.locator('img:not([alt])').count(), path).toBe(0);
      // Only the opening phone is decoration: its screen is described in the next chapter.
      expect(await page.locator('.chapter:not(.hero) img[alt=""], .diagram img[alt=""]').count(), path).toBe(0);
    }
  });
});

test.describe('header', () => {
  test('phone menu opens, closes with Escape and after a choice', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    const menu = page.getByRole('button', { name: 'Menu' });
    const link = page.locator('#site-nav').getByRole('link', { name: 'Experience' });
    await expect(link).toBeHidden();
    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(link).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(link).toBeHidden();
    await expect(menu).toBeFocused();
    await menu.click();
    await link.click();
    await expect(link).toBeHidden();
    await expect(page).toHaveURL(/#experience$/);
  });
});

test.describe('a feature’s steps', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } }); // keep the still for these checks

  test('step buttons change the screen and its explanation', async ({ page }) => {
    await page.goto('./');
    await expect(step(page, 'qr', 0)).toHaveAttribute('aria-pressed', 'true');
    await expect(shot(page, 'qr')).toHaveAttribute('data-shot', '0');
    await step(page, 'qr', 1).click();
    await expect(step(page, 'qr', 1)).toHaveAttribute('aria-pressed', 'true');
    await expect(step(page, 'qr', 0)).toHaveAttribute('aria-pressed', 'false');
    await expect(panel(page, 'qr')).toContainText('explicit waiting state');
    await expect(panel(page, 'qr').locator('li')).toHaveCount(2);
    await expect(shot(page, 'qr')).toHaveAttribute('data-shot', '1');
    await expect(shot(page, 'qr').locator('img')).toBeVisible();
    // Other chapters keep their own step.
    await expect(step(page, 'cards', 0)).toHaveAttribute('aria-pressed', 'true');
  });

  test('arrow keys walk the steps and stop at the ends', async ({ page }) => {
    await page.goto('./');
    await step(page, 'qr', 0).focus();
    await page.keyboard.press('ArrowRight');
    await expect(step(page, 'qr', 1)).toBeFocused();
    await expect(shot(page, 'qr')).toHaveAttribute('data-shot', '1');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await expect(step(page, 'qr', 2)).toBeFocused();
    await expect(shot(page, 'qr')).toHaveAttribute('data-shot', '2');
    await page.keyboard.press('ArrowLeft');
    await expect(shot(page, 'qr')).toHaveAttribute('data-shot', '1');
  });

  test('every feature shows its screens, notes and study link', async ({ page }) => {
    await page.goto('./');
    for (const [i, id] of FEATURES.entries()) {
      await expect(chapter(page, id).locator('[data-step-btn]')).toHaveCount(3);
      for (const n of [0, 1, 2]) {
        await step(page, id, n).click();
        await expect(shot(page, id).locator('img')).toBeVisible();
        await expect(panel(page, id).locator('li').first()).toBeVisible();
      }
      await expect(chapter(page, id).getByRole('link')).toHaveAttribute('href', new RegExp(`/work/${STUDIES[i]}/$`));
    }
  });
});

test.describe('3D enhancement', () => {
  // Drawing on the processor takes about half a second a frame, so these keep the window small and the motion short.
  test.use({ viewport: { width: 900, height: 600 }, contextOptions: { reducedMotion: 'reduce' } });
  test.describe.configure({ timeout: 60_000 });

  test('starts by itself on desktop, and can be turned off and on', async ({ page }) => {
    await pretendGraphicsCard(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const errors = trackErrors(page);
    await page.goto('./');
    await waitFor3D(page);
    await expect(toggle3D(page)).toHaveText('Turn off 3D');
    await toggle3D(page).click();
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.locator('.hero .shot img')).toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await toggle3D(page).click();
    await waitFor3D(page);
    expect(errors).toEqual([]);
  });

  test('the chosen step stays when 3D turns on and off', async ({ page }) => {
    await page.goto('./');
    await step(page, 'cards', 1).click();
    await toggle3D(page).click();
    await waitFor3D(page);
    await expect(shot(page, 'cards')).toHaveAttribute('data-shot', '1');
    await toggle3D(page).click();
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(shot(page, 'cards')).toHaveAttribute('data-shot', '1');
    await expect(shot(page, 'cards').locator('img')).toBeVisible();
  });

  test('waits for the visitor where 3D would be drawn without a graphics card', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('./');
    await page.waitForTimeout(3500);
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(page.locator('[data-hint]')).toContainText('draws 3D slowly');
    await toggle3D(page).click();
    await waitFor3D(page);
  });

  test('missing WebGL 2 keeps the still and offers no 3D', async ({ page }) => {
    await page.addInitScript(() => {
      const proto = HTMLCanvasElement.prototype as unknown as { getContext: (type: string, ...rest: unknown[]) => unknown };
      const orig = proto.getContext;
      proto.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        return type === 'webgl2' ? null : orig.call(this, type, ...rest);
      };
    });
    const errors = trackErrors(page);
    await page.goto('./');
    await page.waitForTimeout(3500);
    await expect(toggle3D(page)).toBeHidden();
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(page.locator('.hero .shot img')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('a screen that fails to load falls back to the still, and trying again recovers', async ({ page }) => {
    await page.route('**/showcase/*.svg', (route) => (route.request().resourceType() === 'fetch' ? route.abort() : route.continue()));
    await page.goto('./');
    await toggle3D(page).click();
    await expect(story(page)).toHaveAttribute('data-status', 'error', { timeout: 20_000 });
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(message(page)).toContainText('couldn’t start');
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.locator('.hero .shot img')).toBeVisible();
    await expect(toggle3D(page)).toHaveText('Try 3D again');

    await page.unroute('**/showcase/*.svg');
    await toggle3D(page).click();
    await waitFor3D(page);
    await expect(message(page)).toBeHidden();
  });

  test('a scene script that fails to load falls back to the still', async ({ page }) => {
    await page.route('**/_astro/glaze-scene.*.js', (route) => route.abort());
    await page.goto('./');
    await toggle3D(page).click();
    await expect(story(page)).toHaveAttribute('data-status', 'error', { timeout: 20_000 });
    await expect(page.locator('.hero .shot img')).toBeVisible();
  });

  test('one feature’s failing 3D screens fall back to the still on that feature', async ({ page }) => {
    await page.route('**/showcase/cards-*.svg', (route) => (route.request().resourceType() === 'fetch' ? route.abort() : route.continue()));
    await page.goto('./');
    await toggle3D(page).click();
    await waitFor3D(page);
    await step(page, 'cards', 1).click();
    await expect(story(page)).toHaveAttribute('data-mode', '2d', { timeout: 15_000 });
    await expect(message(page)).toContainText('couldn’t load');
    await expect(shot(page, 'cards')).toHaveAttribute('data-shot', '1');
    await expect(shot(page, 'cards').locator('img')).toBeVisible();
  });

  test('a lost graphics context returns to the still', async ({ page }) => {
    await page.goto('./');
    await toggle3D(page).click();
    await waitFor3D(page);
    await canvas(page).evaluate((c: HTMLCanvasElement) => c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(message(page)).toContainText('stopped working');
    await expect(canvas(page)).toHaveCount(0);
    await expect(page.locator('.hero .shot img')).toBeVisible();
  });

  test('screens load as the story reaches them', async ({ page }) => {
    const errors = trackErrors(page);
    const fetched: string[] = [];
    page.on('request', (r) => {
      if (r.resourceType() === 'fetch' && r.url().includes('/showcase/')) fetched.push(r.url().split('/').pop()!);
    });
    await page.goto('./');
    await toggle3D(page).click();
    await waitFor3D(page);
    expect(fetched).toEqual(['qr-present.svg']);
    for (const id of ['cardless', 'xb']) {
      await chapter(page, id).evaluate((el) => el.scrollIntoView({ behavior: 'instant' }));
      await expect.poll(() => fetched.some((f) => f.startsWith(`${id}-`))).toBe(true);
    }
    await expect(story(page)).toHaveAttribute('data-mode', '3d');
    expect(errors).toEqual([]);
  });

  test('reduced motion waits for the visitor', async ({ page }) => {
    await pretendGraphicsCard(page);
    await page.goto('./');
    await page.waitForTimeout(3500);
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(page.locator('[data-hint]')).toContainText('Reduced motion');
    await toggle3D(page).click();
    await waitFor3D(page);
  });

  test('data saver waits for the visitor', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await pretendGraphicsCard(page);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', { configurable: true, get: () => ({ saveData: true }) });
    });
    await page.goto('./');
    await page.waitForTimeout(3500);
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await expect(page.locator('[data-hint]')).toContainText('Data saver');
  });

  test('phones wait for "Turn on 3D" and keep vertical scrolling over the phone', async ({ browser }) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const page = await context.newPage();
    await pretendGraphicsCard(page);
    const errors = trackErrors(page);
    await page.goto('./');
    await page.waitForTimeout(3500);
    await expect(story(page)).toHaveAttribute('data-mode', '2d');
    await toggle3D(page).tap();
    await waitFor3D(page);
    expect(await page.locator('.handle').evaluate((h) => getComputedStyle(h).touchAction)).toBe('pan-y');
    const before = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 600);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
    expect(errors).toEqual([]);
    await context.close();
  });

  test('resizing redraws the wall without errors', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('./');
    await toggle3D(page).click();
    await waitFor3D(page);
    const width = () => canvas(page).evaluate((c: HTMLCanvasElement) => c.width);
    const before = await width();
    await page.setViewportSize({ width: 700, height: 900 });
    await expect.poll(width).not.toBe(before);
    expect(errors).toEqual([]);
  });

  test('dragging turns the phone, which then faces forward again and stops drawing', async ({ page }) => {
    await page.goto('./');
    await toggle3D(page).click();
    await waitFor3D(page);
    const box = (await page.locator('.handle').boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y, { steps: 6 });
    expect((await inspect(page))!.turn).toBeGreaterThan(0.8);
    await page.mouse.up();
    await expect.poll(async () => (await inspect(page))!.turn, { timeout: 20_000 }).toBe(0);
    await page.waitForTimeout(500);
    const { frames } = (await inspect(page))!;
    await page.waitForTimeout(500);
    expect((await inspect(page))!.frames).toBe(frames);
  });
});

test.describe('layout', () => {
  test('no page scrolls sideways, from small phones to desktop', async ({ page }) => {
    for (const width of [320, 390, 768, 1280])
      for (const path of ['./', 'work/cross-border-qr/', 'does-not-exist/']) {
        await page.setViewportSize({ width, height: 800 });
        await page.goto(path);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
          `${path} at ${width}px`,
        ).toBeLessThanOrEqual(0);
      }
  });
});

test.describe('theme', () => {
  test('toggle switches theme and persists across reloads', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('[data-theme-toggle]')).toHaveAttribute('aria-pressed', 'true');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('follows the system preference by default', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('./');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  });

  test('works when browser storage is unavailable', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        configurable: true,
        get() {
          throw new DOMException('blocked', 'SecurityError');
        },
      });
    });
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('./');
    await page.locator('[data-theme-toggle]').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    expect(errors).toEqual([]);
  });
});

test.describe('contact and CV', () => {
  test('CV downloads as a PDF', async ({ page }) => {
    await page.goto('./');
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('link', { name: 'Download CV' }).first().click()]);
    expect(download.suggestedFilename()).toBe('rio-wirawan-cv.pdf');
    const res = await page.request.get('rio-wirawan-cv.pdf');
    expect(res.status()).toBe(200);
    expect((await res.body()).subarray(0, 5).toString()).toBe('%PDF-');
  });

  test('copy email succeeds when clipboard is available', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./');
    await page.getByRole('button', { name: 'Copy email' }).click();
    await expect(page.locator('[data-copy-feedback]')).toHaveText('Email address copied.');
  });

  test('copy email falls back to a selected address when clipboard fails', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        get: () => ({ writeText: () => Promise.reject(new Error('denied')) }),
      });
    });
    await page.goto('./');
    await page.getByRole('button', { name: 'Copy email' }).click();
    await expect(page.locator('[data-copy-feedback]')).toContainText('selected');
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('riowirawan19@gmail.com');
    await expect(page.locator('[data-email-text]')).toHaveAttribute('href', 'mailto:riowirawan19@gmail.com');
  });
});

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false });

  test('home shows the complete ordered screen sequence and content', async ({ page }) => {
    await page.goto('./');
    const shots = page.locator('#work .shot');
    await expect(shots).toHaveCount(18);
    for (let i = 0; i < 18; i++) await expect(shots.nth(i).locator('img')).toBeVisible();
    await expect(shots.first().locator('figcaption')).toContainText('1/3 · Present the code');
    await expect(shots.nth(17).locator('figcaption')).toContainText('3/3 · Active codes');
    await expect(page.locator('#work .panel')).toHaveCount(18);
    for (const text of ['Source account confirmed', 'explicit waiting state']) await expect(page.getByText(text)).toBeVisible();
    for (const control of ['[data-theme-toggle]', '[data-menu]', '.steps >> nth=0', '[data-3d-toggle]'])
      await expect(page.locator(control)).toBeHidden();
    await expect(page.locator('#site-nav').getByRole('link', { name: 'Work' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Experience', exact: true })).toBeVisible();
    await expect(page.getByText('riowirawan19@gmail.com').first()).toBeVisible();
  });

  test('study pages are complete', async ({ page }) => {
    await page.goto('work/card-management/');
    await expect(page.getByRole('heading', { name: 'Loading, partial failure, and recovery' })).toBeVisible();
    await expect(page.locator('.chapter:not(.hero) .shot img')).toHaveCount(3);
  });
});
