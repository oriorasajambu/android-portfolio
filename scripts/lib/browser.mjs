import { chromium } from '@playwright/test';

/**
 * Playwright's Chromium, drawing 3D in software so that every machine gives the same picture.
 * Set CHROMIUM_PATH to use another Chromium, where Playwright's own can't be installed.
 */
export const launchOptions = {
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: [
    '--enable-unsafe-swiftshader',
    '--use-angle=swiftshader',
    '--ignore-gpu-blocklist',
    ...(process.env.CHROMIUM_PATH ? ['--no-sandbox'] : []),
  ],
};
export const launchBrowser = () => chromium.launch(launchOptions);
