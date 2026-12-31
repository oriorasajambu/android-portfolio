# Rio Wirawan — Android Developer Portfolio

Static portfolio site built with Astro and strict TypeScript, in the oriorasajambu brand. A wall of glazed tiles, drawn with WebGL 2, stands behind the feature walkthroughs. It deploys to GitHub Pages:
**https://oriorasajambu.github.io/android-portfolio/**

## Local development

Requires Node 24 (see `.nvmrc`).

```bash
npm ci
npm run dev        # http://localhost:4321/android-portfolio/
npm run verify     # content, type check, build, budgets, links, browser tests
```

Each command:

| Script | Purpose |
|---|---|
| `npm run build` / `npm run preview` | Static build to `dist/` and a local preview served under the Pages base path |
| `npm run check:content` | Checks the jobs and courses files, naming the line and the fix for each mistake |
| `npm run check` | `astro check` (TypeScript + content schemas) |
| `npm run check:budget` | Compressed transfer budgets (initial ≤600KB, JS ≤75KB, 3D ≤1MB, desktop 10s ≤1.6MB) |
| `npm run check:links` | Every internal href/src resolves under `/android-portfolio/`, including `#anchors` |
| `npm test` | Playwright tests (first run: `npx playwright install chromium`) |
| `npm run cv:build` / `npm run check:cv` | Regenerate and verify the public CV (needs Python, and once `python -m pip install -r scripts/requirements.txt`) |
| `npm run stills` | Photographs the 3D wall for the still pictures, after a build |

## Add a job or a course

Each has a short file in `src/content/`. Add an entry anywhere in the list, and push. The site and the CV both update, with the newest entry first.

`experience.json`:

```json
{
  "role": "Senior Android Developer",
  "company": "Company name",
  "start": "2026-06",
  "summary": "One sentence about the job.",
  "highlights": ["One line for each thing you did."]
}
```

- `start` and `end` are a year (`"2026"`) or a month (`"2026-06"`).
- Leave `end` out for a job you still have. The site then shows "Present".
- `highlights` can be left out.

`courses.json`:

```json
{ "title": "Course name", "provider": "Who gave it", "year": 2026 }
```

- `provider` can be left out.

A mistake stops the build before anything goes live, and says where it is:

```
src/content/courses.json needs a fix, so nothing was built:
  line 3: Entry 2 ("Kotlin Programming"): "provder" isn't a field here. Did you mean "provider"?
```

Run `npm run check:content` to check before you push. VS Code suggests the field names as you type, from `schemas/`. After changing the rules in `src/lib/content-lists.ts`, run `npm run check:content -- --write` to update those.

## Other content

All public text comes from `src/content/`. The schemas in `src/content.config.ts` validate it at build time.

- `profile.json` holds the name, title, summary, email, education and links. The homepage, footer and public CV all read from it. Add a profile link only after you have checked that its URL is correct.
- `studies/*.md` holds the feature studies. The frontmatter holds the structured facts (context, contribution, team boundary, responsibilities, technologies). The Markdown body is the narrative. A file's name becomes its URL slug, under `/work/<slug>/`.
- `walkthrough.json` holds the three illustrative screens per feature. Each step also has up to three numbered `pins`; `x` and `y` are percentages of the screen. The pins appear on the phone in 2D and 3D, and their text is listed beside it. A step with `"fails": true` shows something going wrong, and turns one tile on the wall red.

**Content rules.** Only publish claims that have been confirmed. Leave out metrics, test authorship or ownership that have not been verified; don't add placeholders for them. Never copy production code, internal contracts, endpoints, screenshots or confidential diagrams.

### Illustrations and asset labels

Phone screens (`public/showcase/`) and study diagrams (`public/diagrams/`) are original drawings that use synthetic data. They come from `scripts/gen-illustrations.mjs`:

```bash
node scripts/gen-illustrations.mjs
```

They use the brand's colors, and each carries a small copy of its font, because an SVG shown as an image can't use the page's fonts.

Every walkthrough step has a `kind` of either `illustration` or `approved-image`, and the site shows that label next to the image. The feature chapters, the study pages and the diagrams are always labelled as illustrations. Phone screens carry no bank branding.

### Public CV

`public/rio-wirawan-cv.pdf` is generated from `profile.json`, `experience.json` and `courses.json`. **Every deploy makes a new one**, so the live CV always matches the live site. The copy in the repository is for local work and can be behind. It has no phone number, no street address, and no source metadata:

```bash
npm run cv:build && npm run check:cv
```

`check:cv` reads exact private values (the old phone number and address) from `private/cv-forbidden.txt`. That file is gitignored and exists only on the author's machine. On any other clone, and in CI, only the generic checks run. `check:cv` does two things. It extracts the PDF text to confirm the expected content is there and the private details are not. It also confirms that the only metadata keys are Title and Author. After regenerating, check the PDF visually as well. The original CV is kept **outside** this repository.

The social image `public/og.png` comes from `node scripts/build-og.mjs`.

## Architecture

- **Pages:** `/`, one page per study under `/work/`, and `/404.html`. A sitemap is at `/sitemap.xml`.
- **Base path:** `astro.config.mjs` sets `site` and `base: '/android-portfolio'`. Internal URLs are built with `withBase()` (`src/lib/url.ts`), so the routes, textures, fonts, CV, canonical URLs, sitemap and social image all stay consistent.
- **Brand:** `src/styles/tokens.css` is the design system's own token file. `src/styles/global.css` holds the fonts and shared pieces. The logo stays flat; the gloss belongs to the tiles, and it is reflected light, never a glow.
- **Story:** `src/components/Story.astro` is the part of a page where the wall stays in place while chapters scroll past. Every chapter is complete HTML with its own phone screens. `src/scripts/story.ts` runs the step buttons and decides about 3D.
- **3D:** `src/scene/` is loaded only through a dynamic `import()`.
  - `renderer.ts` and `shaders.ts` are a small WebGL 2 renderer made for this site, about 10KB compressed. `wall.ts` lays the tiles, `glazes.ts` holds each feature's colors and `phone.ts` builds the phone.
  - It draws only when something moves, and pauses while offscreen or in a background tab.
  - It lowers its own resolution when frames take too long.
  - It releases every resource on teardown.
  - When it starts on its own: on desktop, after the page loads.
  - When it waits for "Turn on 3D": on narrow viewports, coarse pointers, Save-Data and reduced motion, and where no graphics card draws it.
  - Until then, and whenever 3D fails, visitors see a still picture of the wall with the phones in HTML. The stills are in `src/assets/wall/`; run `npm run stills` after changing the scene.
- **Theme:** an inline head script applies the stored or system theme before first paint. Storage access is wrapped so it can never throw.

## Deployment

The workflow is `.github/workflows/deploy.yml`.

1. Every push to `main` checks the content and types, makes the CV, builds, and runs the budgets, link check and browser tests. Only if all of them pass does it deploy to GitHub Pages.
2. Pages is configured with **Source: GitHub Actions**.

### Rollback

Each build uploads its Pages artifact and keeps it for 30 days. To roll back to an earlier version without rebuilding:

1. Go to **Actions → Deploy to GitHub Pages** and open the last good run.
2. Re-run **only the `deploy` job**. It reuses that run's artifact.

The CLI equivalent:

```bash
gh run rerun <run-id> --job <deploy-job-id>
```

Once the artifact has expired, revert the bad commit and push it to `main` instead.

### Dependency updates

```bash
npm outdated
npm install <pkg>@<version>
npm run verify
```

Commit `package-lock.json` along with the change.

### Later: Firebase Hosting (not set up)

To move later:

1. Create a Firebase project.
2. `firebase init hosting` with `public: dist`.
3. Set `base: '/'` and the new `site` in `astro.config.mjs`.
4. Update `SITE`/`BASE` in `scripts/check-links.mjs` and `scripts/check-budget.mjs`, and the CV link in `scripts/build-cv.mjs`.
5. Deploy with `firebase deploy`, or with a GitHub Action that uses a service-account secret.

v1 has no GCP resources and no second deployment.

## Validation status

Automated (Playwright, Chromium with SwiftShader WebGL) covers:

- navigation, direct study URLs and refresh, the phone menu, and the 404 page
- each feature's steps by mouse and keyboard
- 3D starting, waiting, failing, recovering and stopping at rest
- theme preference, and theme behaviour when storage is unavailable
- WebGL being unavailable, reduced motion, Save-Data, narrow and touch viewports, and resizing
- no sideways scrolling from 320px to 1280px
- the jobs and courses rules, and that the homepage shows both files
- the CV download, and the clipboard fallback
- complete content with JavaScript disabled

**Not yet validated (needs manual checks on real devices):**

- Android Chrome on a midrange device, including the ≥30fps target for the 3D view
- iOS Safari
- Firefox and desktop Safari
- Screen-reader reading order (TalkBack, VoiceOver and NVDA)
- Real-user Core Web Vitals. Lab checks do not establish field percentiles.
