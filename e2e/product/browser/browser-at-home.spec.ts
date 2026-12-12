import { test } from '@playwright/test';
import { join } from 'node:path';
import { expect, launchApp, seedGitWorkspace, seedWorkspaceRegistry, type AppSession } from '../../fixtures/app.js';
import { startCookieServer, type CookieServer } from '../../fixtures/cookie-server.js';

// The browser is not tied to a workspace: it opens at Início, and its pages stay when you move between scopes.

let session: AppSession;
let site: CookieServer;

test.beforeAll(async () => {
  site = await startCookieServer();
  session = await launchApp({
    seed: (home) => {
      const root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], null); // no active workspace = Início
    },
  });
});
test.afterAll(async () => {
  await session?.close();
  await site?.close();
});

test.describe('Browser › at Início', () => {
  test('The rail has Navegador; "+" opens a tab and an address loads the page', async () => {
    const { page, call } = session;
    await page.getByTestId('explorer-view-browser').click();
    await expect(page.getByTestId('browser-section')).toBeVisible();

    await page.getByTestId('browser-new').click();
    await expect(page.getByTestId('browser-pane')).toBeVisible();

    const address = page.getByTestId('browser-address-bar');
    await address.fill(`${site.base}/whoami?tab=home`);
    await address.press('Enter');

    await expect.poll(() => site.hits.some((h) => h.tab === 'home')).toBe(true);
    await expect
      .poll(async () => (await call<Array<{ url: string }>>('browser.list')).map((t) => t.url))
      .toContain(`${site.base}/whoami?tab=home`);
  });

  test('The page is still there after opening a workspace and coming back to Início', async () => {
    const { page, call } = session;
    const [tab] = await call<Array<{ tabId: string }>>('browser.list');
    // The rail item toggles; the panel keeps the view it had across contexts, so only click when it is not already on.
    const showBrowserList = async (): Promise<void> => {
      const item = page.getByTestId('explorer-view-browser');
      if ((await item.getAttribute('aria-pressed')) !== 'true') await item.click();
    };
    const switchTo = async (item: string): Promise<void> => {
      await page.getByTestId('context-switcher').click();
      await page.getByTestId(item).click();
    };

    await switchTo('context-switcher-recent-acme');
    await expect(page.getByTestId('context-switcher')).toContainText('acme-api');
    expect(await call<Array<{ tabId: string }>>('browser.list')).toHaveLength(1);
    await showBrowserList();
    await expect(page.getByTestId(`browser-row-${tab!.tabId}`)).toBeVisible();

    await page.getByTestId('nav-home').click();
    await showBrowserList();
    await expect(page.getByTestId(`browser-row-${tab!.tabId}`)).toBeVisible();
    // The scope switch closes the Workbench tab strip's pages but not the page itself: the row reopens it as it was.
    await page.getByTestId(`browser-row-${tab!.tabId}`).click();
    await expect(page.getByTestId(`workbench-tab-browser:${tab!.tabId}`)).toBeVisible();
    await expect(page.getByTestId('browser-address-bar')).toHaveValue(`${site.base}/whoami?tab=home`);
  });
});
