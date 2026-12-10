import { beforeEach, describe, expect, it } from 'vitest';
import { AccountService } from '../../../../src/main/application/services/account-service.js';
import { SettingsService } from '../../../../src/main/application/services/settings-service.js';
import type { SettingsRepository } from '../../../../src/main/application/ports/settings-repository.js';
import { FakeEmbeddedBrowserPort } from '../../../../src/main/application/services/__fixtures__/fake-embedded-browser-port.js';
import { getDefaults, type Settings } from '../../../../src/shared/settings.js';

const setup = () => {
  let stored: Settings = { ...getDefaults(), account: { name: 'Eu', color: '#142036' } };
  const repo: SettingsRepository = {
    load: () => Promise.resolve(stored),
    save: (s) => {
      stored = s;
      return Promise.resolve();
    },
  };
  const browser = new FakeEmbeddedBrowserPort();
  let n = 0;
  const service = new AccountService(new SettingsService(repo), browser, () => `id-${++n}`);
  return { service, browser, stored: () => stored };
};

describe('AccountService profiles', () => {
  let ctx: ReturnType<typeof setup>;
  beforeEach(() => {
    ctx = setup();
  });

  it('creates a profile with a trimmed name and a generated id', async () => {
    const profile = await ctx.service.createProfile('  Trabalho ');
    expect(profile).toEqual({ id: 'id-1', name: 'Trabalho' });
    expect((await ctx.service.listProfiles()).profiles.map((p) => p.name)).toEqual(['Padrão', 'Trabalho']);
  });

  it.each([['   '], ['x'.repeat(41)]])('rejects an invalid name %j with validation', async (name) => {
    await expect(ctx.service.createProfile(name)).rejects.toMatchObject({ kind: 'validation' });
  });

  it('rejects a duplicate name case-insensitively', async () => {
    await ctx.service.createProfile('Trabalho');
    await expect(ctx.service.createProfile('trabalho')).rejects.toMatchObject({ kind: 'validation' });
  });

  it('renames a profile and rejects renaming Padrão', async () => {
    const p = await ctx.service.createProfile('A');
    expect(await ctx.service.renameProfile(p.id, 'B')).toEqual({ id: p.id, name: 'B' });
    await expect(ctx.service.renameProfile('default', 'X')).rejects.toMatchObject({ kind: 'validation' });
    await expect(ctx.service.renameProfile('ghost', 'X')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('deletes closing tabs, then clearing data, then persisting — and reports closed tabs', async () => {
    const p = await ctx.service.createProfile('A');
    await ctx.service.setNewTabDefault(p.id);
    ctx.browser.closeTabsOfProfileResult = { closed: 2, moved: 1 };

    const result = await ctx.service.deleteProfile(p.id);

    expect(result).toEqual({ closedTabs: 2 });
    expect(ctx.browser.callLog).toEqual([`closeTabsOfProfile:${p.id}`, `clearProfileData:${p.id}`]);
    const after = await ctx.service.listProfiles();
    expect(after.profiles.map((x) => x.id)).toEqual(['default']);
    expect(after.newTabProfileId).toBe('default');
  });

  it('keeps newTabProfileId when deleting another profile', async () => {
    const a = await ctx.service.createProfile('A');
    const b = await ctx.service.createProfile('B');
    await ctx.service.setNewTabDefault(a.id);
    await ctx.service.deleteProfile(b.id);
    expect((await ctx.service.listProfiles()).newTabProfileId).toBe(a.id);
  });

  it('rejects deleting Padrão and an unknown id', async () => {
    await expect(ctx.service.deleteProfile('default')).rejects.toMatchObject({ kind: 'validation' });
    await expect(ctx.service.deleteProfile('ghost')).rejects.toMatchObject({ kind: 'not_found' });
    expect(ctx.browser.callLog).toEqual([]);
  });

  it('setNewTabDefault rejects an unknown id', async () => {
    await expect(ctx.service.setNewTabDefault('ghost')).rejects.toMatchObject({ kind: 'not_found' });
  });

  it('countOpenTabs asks the browser', () => {
    ctx.browser.tabCounts.set('x', 3);
    expect(ctx.service.countOpenTabs('x')).toBe(3);
  });

  it('hasProfile reflects the profiles known after an operation', async () => {
    const p = await ctx.service.createProfile('A');
    expect(ctx.service.hasProfile(p.id)).toBe(true);
    expect(ctx.service.hasProfile('default')).toBe(true);
    expect(ctx.service.hasProfile('ghost')).toBe(false);
  });
});

describe('AccountService account', () => {
  it('updates name, email and colour; trims the name', async () => {
    const { service } = setup();
    const a = await service.updateAccount({ name: '  Odenir  ', email: 'o@x.dev', color: '#3D5CC2' });
    expect(a).toEqual({ name: 'Odenir', email: 'o@x.dev', color: '#3D5CC2' });
    expect(await service.getAccount()).toEqual(a);
  });

  it('removes the email key when given null', async () => {
    const { service, stored } = setup();
    await service.updateAccount({ email: 'o@x.dev' });
    const a = await service.updateAccount({ email: null });
    expect('email' in a).toBe(false);
    expect('email' in stored().account).toBe(false);
  });

  it('rejects a name longer than 60 characters', async () => {
    const { service } = setup();
    await expect(service.updateAccount({ name: 'x'.repeat(61) })).rejects.toMatchObject({ kind: 'validation' });
  });
});
