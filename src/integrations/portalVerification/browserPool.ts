import { existsSync } from 'node:fs';
import puppeteer, { type Browser, type Page } from 'puppeteer';
import { env } from '../../config/env.js';

const IDLE_CLOSE_MS = 5 * 60 * 1000; // Close idle Chromium after 5 minutes to conserve RAM
const SYSTEM_CHROME_CANDIDATES = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
];

function resolveChromeExecutablePath(): string | undefined {
  if (env.CHROME_EXECUTABLE_PATH) {
    return env.CHROME_EXECUTABLE_PATH;
  }
  return SYSTEM_CHROME_CANDIDATES.find((candidate) => existsSync(candidate));
}

/**
 * Manages a single lazy headless Chromium instance with bounded page concurrency.
 * Avoids launching a fresh browser process on every verification attempt.
 */
export class PuppeteerBrowserPool {
  private browser: Browser | null = null;
  private launching: Promise<Browser> | null = null;
  private activePages = 0;
  private readonly waiters: Array<() => void> = [];
  private idleTimer: NodeJS.Timeout | null = null;

  constructor(private readonly maxConcurrency: number = env.PORTAL_MAX_CONCURRENCY) {}

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  private scheduleIdleClose(): void {
    this.clearIdleTimer();
    if (this.activePages > 0) return;

    this.idleTimer = setTimeout(() => {
      if (this.activePages === 0) {
        void this.close();
      }
    }, IDLE_CLOSE_MS);
    this.idleTimer.unref();
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) {
      return this.browser;
    }

    if (this.launching) {
      return this.launching;
    }

    const executablePath = resolveChromeExecutablePath();
    this.launching = puppeteer
      .launch({
        headless: true,
        ...(executablePath ? { executablePath } : {}),
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-software-rasterizer',
        ],
      })
      .then((instance) => {
        this.browser = instance;
        instance.on('disconnected', () => {
          if (this.browser === instance) {
            this.browser = null;
          }
        });
        return instance;
      })
      .finally(() => {
        this.launching = null;
      });

    return this.launching;
  }

  private async acquireSlot(): Promise<void> {
    if (this.activePages < this.maxConcurrency) {
      this.activePages += 1;
      this.clearIdleTimer();
      return;
    }

    await new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
    this.activePages += 1;
    this.clearIdleTimer();
  }

  private releaseSlot(): void {
    this.activePages = Math.max(0, this.activePages - 1);
    const next = this.waiters.shift();
    if (next) {
      next();
    } else {
      this.scheduleIdleClose();
    }
  }

  async withPage<T>(fn: (page: Page) => Promise<T>): Promise<T> {
    await this.acquireSlot();
    let page: Page | null = null;
    try {
      const browser = await this.getBrowser();
      page = await browser.newPage();
      await page.setViewport({ width: 1080, height: 768 });
      page.setDefaultNavigationTimeout(env.PORTAL_NAV_TIMEOUT_MS);
      page.setDefaultTimeout(env.PORTAL_SELECTOR_TIMEOUT_MS);
      await page.setUserAgent(
        env.PORTAL_USER_AGENT ??
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      );

      // Abort heavy binary assets while keeping DOM attributes (e.g. img[src]) intact.
      await page.setRequestInterception(true);
      page.on('request', (request) => {
        const resourceType = request.resourceType();
        if (resourceType === 'image' || resourceType === 'font' || resourceType === 'media') {
          void request.abort();
        } else {
          void request.continue();
        }
      });

      return await fn(page);
    } finally {
      await page?.close().catch(() => undefined);
      this.releaseSlot();
    }
  }

  async close(): Promise<void> {
    this.clearIdleTimer();
    const instance = this.browser;
    this.browser = null;
    if (instance) {
      await instance.close().catch(() => undefined);
    }
  }
}

export const portalBrowserPool = new PuppeteerBrowserPool();
