import type { GlazeScene, Screen } from '../scene/glaze-scene';
import { createViewerStore, type ViewerState } from './viewer-state';

interface Chapter {
  el: HTMLElement;
  glaze: string;
  feature: string;
  fails: boolean;
  /** The step this chapter shows right now. */
  step: number;
}

const matches = (query: string) => window.matchMedia(query).matches;
const reducedMotion = () => matches('(prefers-reduced-motion: reduce)');
const isDark = () => document.documentElement.dataset['theme'] === 'dark';

const savesData = (): boolean => Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

/** Browsers draw WebGL on the processor when there is no usable graphics card. These are the names it goes by. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;

/** Whether WebGL 2 works, and whether a graphics card draws it. */
function webglSupport(): { available: boolean; fast: boolean } {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return { available: false, fast: false };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available: true, fast: !SOFTWARE.test(name) };
  } catch {
    return { available: false, fast: false };
  }
}

const MESSAGES = {
  start: '3D couldn’t start, so you’re seeing the still version.',
  context: '3D stopped working, so you’re seeing the still version.',
  screen: 'A 3D screen couldn’t load, so you’re seeing the still version.',
} as const;

export function initStory(root: HTMLElement): void {
  const configEl = root.querySelector('[data-story-config]');
  if (!configEl) return;
  const screens = JSON.parse(configEl.textContent || '{}') as Record<string, Screen[]>;
  const stage = root.querySelector<HTMLElement>('[data-stage]')!;
  const host = root.querySelector<HTMLElement>('[data-scene-host]')!;
  const toggle = root.querySelector<HTMLButtonElement>('[data-3d-toggle]')!;
  const hint = root.querySelector<HTMLElement>('[data-hint]')!;
  const message = root.querySelector<HTMLElement>('[data-message]')!;
  const jumps = [...root.querySelectorAll<HTMLAnchorElement>('[data-jump]')];

  const chapters = [...root.querySelectorAll<HTMLElement>('[data-chapter]')].map((el): Chapter => ({
    el,
    glaze: el.dataset['glaze'] ?? 'hero',
    feature: el.dataset['feature'] ?? '',
    fails: 'fails' in el.dataset,
    step: Number(el.dataset['step'] ?? 0),
  }));
  const first = chapters[0];
  if (!first) return;

  const store = createViewerStore({ feature: first.feature, step: first.step, mode: '2d', status: 'idle', message: '' });
  const webgl = webglSupport();
  let scene: GlazeScene | null = null;
  let attempt = 0;
  let current = 0;

  // ---------- where the visitor is in the story ----------
  const follow = () => {
    const tops = chapters.map((c) => c.el.getBoundingClientRect().top);
    const last = chapters.length - 1;
    let i = 0;
    while (i < last && tops[i + 1]! <= 0) i++;
    const position = i === last ? last : i + Math.max(0, -tops[i]! / (tops[i + 1]! - tops[i]!));
    scene?.scrollTo(position);

    // The header gets its background once the last chapter is nearly gone.
    document.body.classList.toggle('past', i === last && chapters[last]!.el.getBoundingClientRect().bottom < window.innerHeight * 0.9);

    // The phone changes its screen just before a chapter reaches the middle.
    current = Math.min(last, Math.floor(position + 0.48));
    const chapter = chapters[current]!;
    store.set({ feature: chapter.feature, step: chapter.step });
    jumps.forEach((a) => {
      if (a.hash === `#${chapter.el.id}`) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    });
  };

  // ---------- a chapter's steps ----------
  chapters.forEach((chapter, index) => {
    const buttons = [...chapter.el.querySelectorAll<HTMLButtonElement>('[data-step-btn]')];
    const parts = [...chapter.el.querySelectorAll<HTMLElement>('[data-shot], [data-panel]')];
    if (!buttons.length) return;
    const select = (step: number) => {
      chapter.step = step;
      buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === step)));
      parts.forEach((p) => p.toggleAttribute('data-active', Number(p.dataset['shot'] ?? p.dataset['panel']) === step));
      if (index === current) store.set({ step });
    };
    buttons.forEach((button, i) => {
      button.addEventListener('click', () => select(i));
      // Left and right arrows walk the steps while one of them has focus.
      button.addEventListener('keydown', (e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
        e.preventDefault();
        const next = Math.min(buttons.length - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)));
        buttons[next]!.focus();
        select(next);
      });
    });
  });

  // ---------- 3D ----------
  const stop = (patch: Partial<ViewerState> = {}) => {
    attempt++;
    scene?.dispose();
    scene = null;
    store.set({ mode: '2d', status: 'idle', message: '', ...patch });
  };
  const fail = (message: string) => stop({ status: 'error', message });

  const start = async () => {
    if (scene || store.get().status === 'loading') return;
    const mine = ++attempt;
    store.set({ status: 'loading', message: '' });
    try {
      const { createGlazeScene } = await import('../scene/glaze-scene');
      if (mine !== attempt) return;
      const { feature, step } = store.get();
      const created = await createGlazeScene({
        host,
        pointerArea: root,
        screens,
        chapters: chapters.map(({ glaze, feature: f, fails }) => ({ glaze, feature: f, fails })),
        start: { feature, step },
        dark: isDark(),
        fast: webgl.fast,
        reducedMotion,
        onFailure: (reason) => fail(MESSAGES[reason]),
      });
      if (mine !== attempt) {
        created.dispose();
        return;
      }
      scene = created;
      const now = store.get(); // the visitor may have moved on while the scene loaded
      scene.show(now.feature, now.step);
      scene.setTheme(isDark());
      follow();
      store.set({ mode: '3d', status: 'ready' });
    } catch (error) {
      if (mine !== attempt) return;
      console.warn('[story] 3D unavailable:', error);
      fail(MESSAGES.start);
    }
  };

  /** Why 3D waits for the visitor, or null when it may start by itself. An empty reason needs no explaining. */
  const waitReason = (): string | null => {
    if (reducedMotion()) return 'Reduced motion is on, so 3D waits for you.';
    if (savesData()) return 'Data saver is on, so 3D waits for you.';
    if (!webgl.fast) return 'This device draws 3D slowly, so it waits for you.';
    return matches('(max-width: 860px)') || matches('(pointer: coarse)') ? '' : null;
  };

  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  const render = (s: ViewerState) => {
    root.dataset['mode'] = s.mode;
    root.dataset['status'] = s.status;
    toggle.hidden = !webgl.available;
    toggle.textContent =
      s.status === 'loading' ? 'Loading 3D' : s.status === 'error' ? 'Try 3D again' : s.mode === '3d' ? 'Turn off 3D' : 'Turn on 3D';
    toggle.setAttribute('aria-disabled', String(s.status === 'loading'));
    const reason = webgl.available && s.status === 'idle' ? waitReason() : '';
    hint.textContent = reason;
    hint.hidden = !reason;
    if (message.textContent !== s.message) {
      message.textContent = s.message;
      message.hidden = !s.message;
      clearTimeout(messageTimer);
      if (s.message) messageTimer = setTimeout(() => (message.hidden = true), 10_000);
    }
  };
  store.subscribe((s, previous) => {
    render(s);
    if (s.feature !== previous.feature || s.step !== previous.step) scene?.show(s.feature, s.step);
  });
  toggle.addEventListener('click', () => (store.get().mode === '3d' ? stop() : void start()));

  /** On desktop, 3D starts by itself once the page has settled and the stage is in view. */
  const startWhenIdle = () => {
    if (!webgl.available || waitReason() !== null) return;
    const idle: (fn: () => void) => void =
      'requestIdleCallback' in window ? (fn) => requestIdleCallback(fn, { timeout: 2500 }) : (fn) => setTimeout(fn, 1200);
    idle(() => {
      const views = new IntersectionObserver((entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        views.disconnect();
        if (store.get().status === 'idle' && waitReason() === null) void start();
      });
      views.observe(stage);
    });
  };

  // ---------- page events ----------
  window.addEventListener('scroll', follow, { passive: true });
  window.addEventListener('resize', follow);
  document.addEventListener('themechange', () => scene?.setTheme(isDark()));
  window.addEventListener('pagehide', () => stop()); // free the graphics card
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) startWhenIdle();
  });

  render(store.get());
  follow();
  if (document.readyState === 'complete') startWhenIdle();
  else window.addEventListener('load', startWhenIdle, { once: true });

  // For the browser tests and scripts/build-stills.mjs.
  (root as HTMLElement & { __story?: unknown }).__story = { store, getScene: () => scene };
}
