import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClientProvider } from '@tanstack/react-query';
import { fail, makeTestQueryClient, mockApi, ok, type CallSpy } from '../test-utils.js';
import { useProfiles, useSavedSites } from '../../../src/renderer/hooks/use-profiles.js';
import { useAccount } from '../../../src/renderer/hooks/use-account.js';

let call: CallSpy;
let profiles: Array<{ id: string; name: string }>;

beforeEach(() => {
  profiles = [{ id: 'default', name: 'Padrão' }];
  call = mockApi();
  call.mockImplementation(async (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'profile.list':
        return ok({ profiles, newTabProfileId: 'default' });
      case 'profile.create':
        profiles = [...profiles, { id: 'p1', name: params['name'] as string }];
        return ok(profiles[profiles.length - 1]);
      case 'profile.listSites':
        return ok([{ site: 'a.test', cookieCount: 2 }]);
      case 'account.get':
        return ok({ name: 'Eu', color: '#142036' });
      case 'account.update':
        return ok({ name: params['name'] ?? 'Eu', color: '#142036' });
      default:
        return ok(null);
    }
  });
});

const setup = <T,>(hook: () => T) => {
  const client = makeTestQueryClient();
  const spy = vi.spyOn(client, 'invalidateQueries');
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { ...renderHook(hook, { wrapper }), spy };
};

describe('useProfiles', () => {
  it('lists profiles and the new-tab default', async () => {
    const { result } = setup(() => useProfiles());
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    expect(result.current.newTabProfileId).toBe('default');
  });

  it('create calls the IPC and refreshes the list', async () => {
    const { result, spy } = setup(() => useProfiles());
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    await act(async () => {
      await result.current.create('Trabalho');
    });
    expect(call).toHaveBeenCalledWith('profile.create', { name: 'Trabalho' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['profiles'] });
    await waitFor(() => expect(result.current.profiles).toHaveLength(2));
  });

  it('rename, remove and setNewTabDefault hit their IPC methods and invalidate profiles', async () => {
    const { result, spy } = setup(() => useProfiles());
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    await act(async () => {
      await result.current.rename('p1', 'B');
      await result.current.remove('p1');
      await result.current.setNewTabDefault('p1');
    });
    expect(call).toHaveBeenCalledWith('profile.rename', { id: 'p1', name: 'B' });
    expect(call).toHaveBeenCalledWith('profile.delete', { id: 'p1' });
    expect(call).toHaveBeenCalledWith('profile.setNewTabDefault', { id: 'p1' });
    expect(spy.mock.calls.filter(([a]) => JSON.stringify(a) === JSON.stringify({ queryKey: ['profiles'] })).length).toBeGreaterThanOrEqual(3);
  });

  it('surfaces an IPC failure to the caller', async () => {
    call.mockImplementation(async (method: string) =>
      method === 'profile.create' ? fail('validation', 'Já existe um perfil com esse nome.') : ok({ profiles, newTabProfileId: 'default' }),
    );
    const { result } = setup(() => useProfiles());
    await waitFor(() => expect(result.current.profiles).toHaveLength(1));
    await expect(result.current.create('x')).rejects.toThrow('Já existe');
  });
});

describe('useSavedSites', () => {
  it('does not fetch while disabled, fetches when enabled', async () => {
    const { result, rerender } = setup(() => useSavedSites('default', false));
    expect(call).not.toHaveBeenCalledWith('profile.listSites', expect.anything());
    expect(result.current.sites).toEqual([]);
    const enabled = setup(() => useSavedSites('default', true));
    await waitFor(() => expect(enabled.result.current.sites).toEqual([{ site: 'a.test', cookieCount: 2 }]));
    void rerender;
  });

  it('remove and clearAll call the IPC and refetch the sites', async () => {
    const { result } = setup(() => useSavedSites('p1', true));
    await waitFor(() => expect(result.current.sites).toHaveLength(1));
    await act(async () => {
      await result.current.remove('a.test');
      await result.current.clearAll();
    });
    expect(call).toHaveBeenCalledWith('profile.removeSite', { profileId: 'p1', site: 'a.test' });
    expect(call).toHaveBeenCalledWith('profile.clearSites', { profileId: 'p1' });
  });
});

describe('useAccount', () => {
  it('reads the account and updates it', async () => {
    const { result, spy } = setup(() => useAccount());
    await waitFor(() => expect(result.current.account?.name).toBe('Eu'));
    await act(async () => {
      await result.current.update({ name: 'Odenir' });
    });
    expect(call).toHaveBeenCalledWith('account.update', { name: 'Odenir' });
    expect(spy).toHaveBeenCalledWith({ queryKey: ['account'] });
  });
});
