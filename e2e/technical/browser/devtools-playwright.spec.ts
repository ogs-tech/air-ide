import { chromium, expect, test } from '@playwright/test';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// Gate for the DevTools dock (spec §4.4): opening DevTools on a session tab must not break the CDP client the
// agent's Playwright MCP uses on the same page. 9334 is the e2e app's CDP port (see `launchApp`).
const CDP = 'http://127.0.0.1:9334';
const PAGE = 'data:text/html,<title>before</title><h1>hello</h1>';

const app = useSessionsApp();
const { call, idle } = app;

interface TabInfo { tabId: string; sessionId?: string; url: string }

test.describe('Browser › DevTools with an agent attached', () => {
  test('a CDP client keeps controlling a session tab while DevTools are open, and after they close', async () => {
    const s = await idle('acme');
    await call('browser.enable', { sessionId: s.sessionId });
    await call('browser.navigate', { tabId: s.sessionId, url: PAGE });
    await expect
      .poll(async () => (await call<TabInfo[]>('browser.list')).find((t) => t.tabId === s.sessionId)?.url)
      .toContain('data:text/html');

    const browser = await chromium.connectOverCDP(CDP);
    try {
      const pages = () => browser.contexts().flatMap((c) => c.pages());
      const target = async () => {
        await expect.poll(() => pages().some((p) => p.url().startsWith('data:text/html'))).toBe(true);
        return pages().find((p) => p.url().startsWith('data:text/html'))!;
      };

      expect(await call('browser.toggleDevTools', { tabId: s.sessionId, open: true })).toEqual({ open: true });
      const page = await target();
      expect(await page.evaluate(() => document.title)).toBe('before');
      await page.goto('data:text/html,<title>ok</title>');
      expect(await page.evaluate(() => document.title)).toBe('ok');

      expect(await call('browser.toggleDevTools', { tabId: s.sessionId, open: false })).toEqual({ open: false });
      await page.goto('data:text/html,<title>after</title>');
      expect(await page.evaluate(() => document.title)).toBe('after');
    } finally {
      await browser.close();
    }
  });
});
