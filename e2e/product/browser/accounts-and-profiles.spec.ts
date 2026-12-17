import { test } from '@playwright/test';
import { expect, launchApp, type AppSession } from '../../fixtures/app.js';
import { startCookieServer, type CookieServer } from '../../fixtures/cookie-server.js';

// One account, browser profiles chosen per tab: logins stay apart, survive a restart, and are managed in Config › Contas.

interface Profile { id: string; name: string }
interface Tab { tabId: string; url: string; profileId: string }

const profilesOf = async (s: AppSession): Promise<Profile[]> =>
  (await s.call<{ profiles: Profile[] }>('profile.list')).profiles;
const tabsOf = (s: AppSession): Promise<Tab[]> => s.call<Tab[]>('browser.list');

/** Visits `path` in a fresh tab of `profileId` and waits until the site has seen it. */
async function visit(s: AppSession, site: CookieServer, profileId: string, path: string): Promise<Tab> {
  const { tabId } = await s.call<{ tabId: string }>('browser.openTab', { url: `${site.base}${path}`, profileId });
  await expect.poll(async () => (await tabsOf(s)).find((t) => t.tabId === tabId)?.url).toBe(`${site.base}${path}`);
  return (await tabsOf(s)).find((t) => t.tabId === tabId)!;
}

const seenBy = (site: CookieServer, tab: string): string | null | undefined => site.hits.find((h) => h.tab === tab)?.cookie;

async function openAccountPage(s: AppSession): Promise<void> {
  await s.page.getByTestId('rail-account-avatar').click();
  await expect(s.page.getByTestId('config-page-account')).toBeVisible();
}

test.describe.serial('Browser › account and profiles', () => {
  let session: AppSession;
  let site: CookieServer;

  test.beforeAll(async () => {
    site = await startCookieServer();
    session = await launchApp();
  });
  test.afterAll(async () => {
    await session?.close();
    await site?.close();
  });

  test('Editing the account puts its initials on the rail avatar', async () => {
    const { page } = session;
    await openAccountPage(session);
    await page.getByTestId('account-block').getByRole('button', { name: 'Editar' }).click();
    const name = page.getByTestId('account-name-input').locator('input');
    await name.fill('Maria Silva');
    await page.getByTestId('account-email-input').locator('input').fill('maria@example.com');
    await page.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByTestId('rail-account-avatar')).toContainText('MS');
    await expect(page.getByTestId('account-block')).toContainText('maria@example.com');
  });

  test('A new profile appears in the list, and two profiles keep their logins apart', async () => {
    const { page } = session;
    await page.getByTestId('profile-new').click();
    await page.getByTestId('profile-new-input').locator('input').fill('Pessoal');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Pessoal', { exact: true })).toBeVisible();
    const pessoal = (await profilesOf(session)).find((p) => p.name === 'Pessoal')!;

    await visit(session, site, 'default', '/login?as=padrao');
    await visit(session, site, pessoal.id, '/login?as=pessoal');
    await visit(session, site, 'default', '/whoami?tab=A');
    await visit(session, site, pessoal.id, '/whoami?tab=B');

    await expect.poll(() => seenBy(site, 'A')).toBe('padrao');
    await expect.poll(() => seenBy(site, 'B')).toBe('pessoal');
  });

  test('Changing a tab profile keeps its page and tab, and Desfazer brings the old profile back', async () => {
    const { page, call } = session;
    const pessoal = (await profilesOf(session)).find((p) => p.name === 'Pessoal')!;
    await page.getByTestId('explorer-view-browser').click();
    await page.getByTestId('browser-new').click();
    const address = page.getByTestId('browser-address-bar');
    await address.fill(`${site.base}/whoami?tab=C`);
    await address.press('Enter');
    await expect.poll(() => seenBy(site, 'C')).toBe('padrao');
    await expect.poll(async () => (await tabsOf(session)).some((t) => t.url.endsWith('tab=C'))).toBe(true);
    const tab = (await tabsOf(session)).find((t) => t.url.endsWith('tab=C'))!;

    await page.getByTestId('browser-profile-pill').click();
    await page.getByTestId(`browser-profile-option-${pessoal.id}`).click();
    await expect(page.getByTestId('toast')).toContainText('Aba reaberta como Pessoal');
    await expect(page.getByTestId(`workbench-tab-browser:${tab.tabId}`)).toBeVisible();
    await expect.poll(async () => (await tabsOf(session)).find((t) => t.tabId === tab.tabId)?.profileId).toBe(pessoal.id);
    await expect.poll(async () => (await tabsOf(session)).find((t) => t.tabId === tab.tabId)?.url).toBe(tab.url);
    const cookiesSeenByC = (): Array<string | null> => site.hits.filter((h) => h.tab === 'C').map((h) => h.cookie);
    await expect.poll(cookiesSeenByC).toEqual(['padrao', 'pessoal']); // the same page reloaded, now with Pessoal's login

    await page.getByTestId('toast-action').click();
    await expect.poll(async () => (await tabsOf(session)).find((t) => t.tabId === tab.tabId)?.profileId).toBe('default');
    await expect.poll(cookiesSeenByC).toEqual(['padrao', 'pessoal', 'padrao']);
    await call('browser.closeTab', { tabId: tab.tabId });
  });

  test('Sites salvos lists the site per profile, and Remover clears it from one profile only', async () => {
    const { page, call } = session;
    const pessoal = (await profilesOf(session)).find((p) => p.name === 'Pessoal')!;
    await openAccountPage(session);
    await page.getByTestId(`profile-sites-toggle-${pessoal.id}`).click();
    await expect(page.getByTestId('saved-site-localhost')).toBeVisible();
    await expect(page.getByText(/última vez/i)).toHaveCount(0);

    await page.getByTestId('saved-site-remove-localhost').click();
    await expect(page.getByTestId('saved-site-localhost')).toHaveCount(0); // hidden at once, committed after the undo window
    await expect
      .poll(async () => call<unknown[]>('profile.listSites', { profileId: pessoal.id }), { timeout: 15_000 })
      .toEqual([]);
    expect(await call<Array<{ site: string }>>('profile.listSites', { profileId: 'default' })).toEqual([
      expect.objectContaining({ site: 'localhost' }),
    ]);
  });

  test('Deleting a profile says how many open tabs it closes, then closes them', async () => {
    const { page } = session;
    await openAccountPage(session);
    await page.getByTestId('profile-new').click();
    await page.getByTestId('profile-new-input').locator('input').fill('Temporário');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Temporário', { exact: true })).toBeVisible();
    const temp = (await profilesOf(session)).find((p) => p.name === 'Temporário')!;
    await visit(session, site, temp.id, '/whoami?tab=T');

    await page.getByTestId(`profile-delete-${temp.id}`).click();
    await expect(page.getByText('Fecha 1 aba aberta')).toBeVisible();
    await page.getByTestId(`profile-delete-confirm-${temp.id}`).click();

    await expect(page.getByTestId(`profile-row-${temp.id}`)).toHaveCount(0);
    expect((await tabsOf(session)).some((t) => t.profileId === temp.id)).toBe(false);
  });

  test('DevTools dock opens beside the page and its divider resizes it', async () => {
    const { page } = session;
    // Earlier tests left their browser pages mounted (hidden) in the Workbench; only the focused one counts.
    const shown = (id: string) => page.getByTestId(id).filter({ visible: true });
    await page.getByTestId('explorer-view-browser').click();
    await page.getByTestId('browser-new').click();
    await shown('browser-address-bar').fill(`${site.base}/whoami?tab=D`);
    await shown('browser-address-bar').press('Enter');
    await expect.poll(() => seenBy(site, 'D')).toBeDefined();

    await shown('browser-devtools-toggle').click();
    const dock = shown('browser-devtools-region');
    await expect(dock).toBeVisible();
    const before = (await dock.boundingBox())!.width;

    const divider = (await shown('browser-devtools-divider').boundingBox())!;
    const x = divider.x + divider.width / 2;
    const y = divider.y + divider.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 40, y, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await dock.boundingBox())!.width).toBeGreaterThan(before + 30);

    await shown('browser-devtools-toggle').click();
    await expect(page.getByTestId('browser-devtools-region').filter({ visible: true })).toHaveCount(0);
  });
});

test.describe('Browser › logins survive a restart', () => {
  test('A cookie set in a non-default profile and in Padrão is still sent after relaunching the app', async () => {
    const site = await startCookieServer();
    let first: AppSession | undefined;
    let second: AppSession | undefined;
    try {
      first = await launchApp();
      const work = await first.call<Profile>('profile.create', { name: 'Trabalho' });
      await visit(first, site, 'default', '/login?as=padrao');
      await visit(first, site, work.id, '/login?as=trabalho');
      // Cookies reach disk on a timer; flush so the quit below cannot lose them.
      await first.app.evaluate(async ({ session }, partition) => {
        await session.defaultSession.cookies.flushStore();
        await session.fromPartition(partition).cookies.flushStore();
      }, `persist:profile-${work.id}`);
      const { home, userData } = first;
      await first.close();
      first = undefined;

      second = await launchApp({ reuse: { home, userData } });
      expect((await profilesOf(second)).map((p) => p.name)).toContain('Trabalho');
      await visit(second, site, 'default', '/whoami?tab=P1');
      await visit(second, site, work.id, '/whoami?tab=P2');
      await expect.poll(() => seenBy(site, 'P1')).toBe('padrao');
      await expect.poll(() => seenBy(site, 'P2')).toBe('trabalho');
    } finally {
      await first?.close().catch(() => {});
      await second?.close().catch(() => {});
      await site.close();
    }
  });
});
