import { describe, expect, it } from 'vitest';
import { buildAccountHandlers } from '../../../src/main/ipc/account-handlers.js';
import { AccountService } from '../../../src/main/application/services/account-service.js';
import { SettingsService } from '../../../src/main/application/services/settings-service.js';
import type { SettingsRepository } from '../../../src/main/application/ports/settings-repository.js';
import { FakeEmbeddedBrowserPort } from '../../../src/main/application/services/__fixtures__/fake-embedded-browser-port.js';
import { getDefaults, type Settings } from '../../../src/shared/settings.js';

const setup = () => {
  let stored: Settings = getDefaults();
  const repo: SettingsRepository = { load: async () => stored, save: async (s) => void (stored = s) };
  const browser = new FakeEmbeddedBrowserPort();
  let n = 0;
  const service = new AccountService(new SettingsService(repo), browser, () => `p${++n}`);
  return { h: buildAccountHandlers(service, browser), browser };
};

describe('account-handlers', () => {
  it('account.get / account.update round-trip', async () => {
    const { h } = setup();
    const updated = await h['account.update']!({ name: 'Eu', email: 'e@x.dev', color: '#3D5CC2' });
    expect(updated).toEqual({ name: 'Eu', email: 'e@x.dev', color: '#3D5CC2' });
    expect(await h['account.get']!({})).toEqual(updated);
  });

  it('account.update accepts email null and rejects a non-string email', async () => {
    const { h } = setup();
    await h['account.update']!({ email: 'e@x.dev' });
    expect('email' in ((await h['account.update']!({ email: null })) as object)).toBe(false);
    await expect(h['account.update']!({ email: 5 })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('profile.create / list / rename / setNewTabDefault / delete', async () => {
    const { h, browser } = setup();
    expect(await h['profile.create']!({ name: 'Trabalho' })).toEqual({ id: 'p1', name: 'Trabalho' });
    expect(await h['profile.rename']!({ id: 'p1', name: 'Work' })).toEqual({ id: 'p1', name: 'Work' });
    await h['profile.setNewTabDefault']!({ id: 'p1' });
    expect(await h['profile.list']!({})).toEqual({
      profiles: [{ id: 'default', name: 'Padrão' }, { id: 'p1', name: 'Work' }],
      newTabProfileId: 'p1',
    });
    browser.closeTabsOfProfileResult = { closed: 1, moved: 0 };
    expect(await h['profile.delete']!({ id: 'p1' })).toEqual({ closedTabs: 1 });
  });

  it.each(['profile.create', 'profile.rename', 'profile.delete', 'profile.setNewTabDefault', 'profile.countTabs'])(
    '%s rejects missing params with validation',
    async (method) => {
      const { h } = setup();
      await expect(h[method]!({})).rejects.toMatchObject({ kind: 'validation' });
    },
  );

  it('profile.listSites / removeSite / clearSites validate profileId and forward to the browser', async () => {
    const { h, browser } = setup();
    browser.sites.set('default', [{ site: 'a.test', cookieCount: 2 }]);
    expect(await h['profile.listSites']!({ profileId: 'default' })).toEqual([{ site: 'a.test', cookieCount: 2 }]);
    await h['profile.removeSite']!({ profileId: 'default', site: 'a.test' });
    await h['profile.clearSites']!({ profileId: 'default' });
    expect(browser.removeSiteCalls).toEqual([['default', 'a.test']]);
    expect(browser.clearSitesCalls).toEqual(['default']);
    await expect(h['profile.listSites']!({})).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['profile.removeSite']!({ profileId: 'default' })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('profile.countTabs returns the open tab count', async () => {
    const { h, browser } = setup();
    browser.tabCounts.set('p9', 4);
    expect(await h['profile.countTabs']!({ id: 'p9' })).toBe(4);
  });
});
