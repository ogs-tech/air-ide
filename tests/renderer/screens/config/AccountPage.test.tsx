import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AccountPage } from '../../../../src/renderer/screens/config/AccountPage.js';
import { ConfigPage } from '../../../../src/renderer/screens/config/ConfigPage.js';
import { configGroups } from '../../../../src/renderer/screens/config/config-pages.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import { registerBrowserWorkbenchOpener, resetBrowserTabsForTests, focusManualTab, getBrowserTabsSnapshot } from '../../../../src/renderer/lib/browser-tabs-store.js';

let call: CallSpy;
let profiles: Array<{ id: string; name: string }>;
let newTab: string;
let sites: Record<string, Array<{ site: string; cookieCount: number }>>;
let tabCount: number;

beforeEach(() => {
  profiles = [{ id: 'default', name: 'Padrão' }, { id: 'work', name: 'Trabalho' }];
  newTab = 'default';
  sites = { default: [{ site: 'github.com', cookieCount: 3 }], work: [{ site: 'github.com', cookieCount: 2 }, { site: 'jira.test', cookieCount: 1 }] };
  tabCount = 0;
  call = mockApi();
  call.mockImplementation(async (method: string, params: Record<string, unknown>) => {
    switch (method) {
      case 'account.get':
        return ok({ name: 'Odenir Gomes', email: 'o@x.dev', color: '#3D5CC2' });
      case 'account.update':
        return ok({ name: params['name'] ?? 'Odenir Gomes', color: '#3D5CC2' });
      case 'profile.list':
        return ok({ profiles, newTabProfileId: newTab });
      case 'profile.listSites':
        return ok(sites[params['profileId'] as string] ?? []);
      case 'profile.countTabs':
        return ok(tabCount);
      case 'profile.delete':
        profiles = profiles.filter((p) => p.id !== params['id']);
        return ok({ closedTabs: tabCount });
      case 'profile.create':
        profiles = [...profiles, { id: 'new', name: params['name'] as string }];
        return ok({ id: 'new', name: params['name'] });
      case 'browser.list':
        return ok([]);
      default:
        return ok(null);
    }
  });
});

afterEach(() => {
  vi.useRealTimers();
  resetBrowserTabsForTests();
});

const renderPage = () => renderWithShell(<AccountPage />);

describe('<AccountPage> — Conta', () => {
  it('shows initials, name and e-mail, and edits through account.update', async () => {
    const user = userEvent.setup();
    renderPage();
    expect(await screen.findByText('Odenir Gomes')).toBeInTheDocument();
    expect(screen.getByText('o@x.dev')).toBeInTheDocument();
    expect(screen.getByTestId('account-avatar')).toHaveTextContent('OG');

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const name = screen.getByTestId('account-name-input').querySelector('input')!;
    await user.clear(name);
    await user.type(name, 'Ana Souza');
    const email = screen.getByTestId('account-email-input').querySelector('input')!;
    await user.clear(email);
    await user.click(screen.getByTestId('account-color-2'));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(call).toHaveBeenCalledWith('account.update', { name: 'Ana Souza', email: null, color: expect.any(String) }),
    );
  });
});

describe('<AccountPage> — Canais conectados', () => {
  it('lists Claude and Cursor as "em breve" with the account-wide login note', async () => {
    renderPage();
    expect(await screen.findByText('O login de cada ferramenta de IA vale para a conta inteira.')).toBeInTheDocument();
    expect(screen.getAllByText('em breve')).toHaveLength(2);
    expect(screen.getByText('Claude')).toBeInTheDocument();
    expect(screen.getByText('Cursor')).toBeInTheDocument();
  });
});

describe('<AccountPage> — Perfis do navegador', () => {
  it('tags the profile used for new tabs; Padrão has no rename or delete', async () => {
    renderPage();
    const padrao = await screen.findByTestId('profile-row-default');
    expect(within(padrao).getByText('novas abas')).toBeInTheDocument();
    expect(screen.queryByTestId('profile-rename-default')).toBeNull();
    expect(screen.queryByTestId('profile-delete-default')).toBeNull();
    expect(await screen.findByTestId('profile-rename-work')).toBeInTheDocument();
    expect(screen.getByTestId('profile-use-for-new-work')).toBeInTheDocument();
  });

  it('"Usar em novas abas" calls profile.setNewTabDefault', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-use-for-new-work'));
    expect(call).toHaveBeenCalledWith('profile.setNewTabDefault', { id: 'work' });
  });

  it('creates a profile through the inline field', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-new'));
    await user.type(screen.getByTestId('profile-new-input').querySelector('input')!, 'Pessoal{Enter}');
    await waitFor(() => expect(call).toHaveBeenCalledWith('profile.create', { name: 'Pessoal' }));
  });

  it('renames a profile inline', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-rename-work'));
    const input = screen.getByTestId('profile-rename-input-work').querySelector('input')!;
    await user.clear(input);
    await user.type(input, 'Escritório{Enter}');
    await waitFor(() => expect(call).toHaveBeenCalledWith('profile.rename', { id: 'work', name: 'Escritório' }));
  });

  it('shows the saved-site count and expands to address and cookie count, with no "última vez"', async () => {
    const user = userEvent.setup();
    renderPage();
    const toggle = await screen.findByTestId('profile-sites-toggle-work');
    await waitFor(() => expect(toggle).toHaveTextContent('2'));
    await user.click(toggle);
    expect(screen.getByTestId('saved-site-jira.test')).toHaveTextContent('1');
    expect(screen.queryByText(/última vez/i)).toBeNull();
    expect(screen.getByText(/pode ou não ser um login/i)).toBeInTheDocument();
  });

  it('expanding a row asks for the sites again, so logins made while the page stayed open show up', async () => {
    const user = userEvent.setup();
    renderPage();
    const toggle = await screen.findByTestId('profile-sites-toggle-work');
    await waitFor(() => expect(toggle).toHaveTextContent('2'));
    const listCalls = () => call.mock.calls.filter(([m, p]) => m === 'profile.listSites' && (p as { profileId: string }).profileId === 'work').length;
    const before = listCalls();
    await user.click(toggle);
    await waitFor(() => expect(listCalls()).toBeGreaterThan(before));
  });

  it('Remover hides the site now, commits after the undo window, and Desfazer cancels the removal', async () => {
    renderPage();
    const toggle = await screen.findByTestId('profile-sites-toggle-work');
    await waitFor(() => expect(toggle).toHaveTextContent('2'));
    fireEvent.click(toggle);
    vi.useFakeTimers({ shouldAdvanceTime: true });

    fireEvent.click(screen.getByTestId('saved-site-remove-jira.test'));
    expect(screen.queryByTestId('saved-site-jira.test')).toBeNull();
    expect(call).not.toHaveBeenCalledWith('profile.removeSite', expect.anything());
    fireEvent.click(screen.getByTestId('toast-action')); // Desfazer
    expect(screen.getByTestId('saved-site-jira.test')).toBeInTheDocument();
    await act(async () => void vi.advanceTimersByTime(6000));
    expect(call).not.toHaveBeenCalledWith('profile.removeSite', expect.anything());

    fireEvent.click(screen.getByTestId('saved-site-remove-jira.test'));
    await act(async () => void vi.advanceTimersByTime(6000));
    expect(call).toHaveBeenCalledWith('profile.removeSite', { profileId: 'work', site: 'jira.test' });
  });

  it('Remover todos commits clearSites after the undo window', async () => {
    renderPage();
    const toggle = await screen.findByTestId('profile-sites-toggle-work');
    await waitFor(() => expect(toggle).toHaveTextContent('2'));
    fireEvent.click(toggle);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fireEvent.click(screen.getByTestId('saved-sites-clear-work'));
    await act(async () => void vi.advanceTimersByTime(6000));
    expect(call).toHaveBeenCalledWith('profile.clearSites', { profileId: 'work' });
  });

  it('deleting a profile with open tabs says how many it closes before confirming', async () => {
    tabCount = 2;
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-delete-work'));
    expect(await screen.findByText(/Fecha 2 abas abertas/)).toBeInTheDocument();
    expect(call).not.toHaveBeenCalledWith('profile.delete', expect.anything());
    await user.click(screen.getByTestId('profile-delete-confirm-work'));
    await waitFor(() => expect(call).toHaveBeenCalledWith('profile.delete', { id: 'work' }));
  });

  it('uses the singular for one open tab', async () => {
    tabCount = 1;
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-delete-work'));
    expect(await screen.findByText(/Fecha 1 aba aberta/)).toBeInTheDocument();
  });

  it('forgets browser tabs main closed with the profile', async () => {
    tabCount = 1;
    registerBrowserWorkbenchOpener(vi.fn());
    focusManualTab('tab-1');
    expect(getBrowserTabsSnapshot().tabs).toHaveLength(1);
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-delete-work'));
    await user.click(await screen.findByTestId('profile-delete-confirm-work'));
    await waitFor(() => expect(getBrowserTabsSnapshot().tabs).toHaveLength(0));
  });

  it('shows the error when a name is rejected', async () => {
    call.mockImplementation(async (method: string) => {
      if (method === 'profile.create') return { ok: false, error: { kind: 'validation', message: 'Já existe um perfil com esse nome.' } };
      if (method === 'profile.list') return ok({ profiles, newTabProfileId: newTab });
      if (method === 'account.get') return ok({ name: 'Eu', color: '#142036' });
      return ok([]);
    });
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByTestId('profile-new'));
    await user.type(screen.getByTestId('profile-new-input').querySelector('input')!, 'Trabalho{Enter}');
    expect(await screen.findByText('Já existe um perfil com esse nome.')).toBeInTheDocument();
  });
});

describe('Config registration', () => {
  it('registers a "Contas" leaf and routes it to the page', async () => {
    expect(configGroups().flatMap((g) => g.pages).some((p) => p.id === 'account' && p.label === 'Contas')).toBe(true);
    call.mockImplementation(async (method: string) => {
      if (method === 'settings.get') return ok({ adapters: {}, ui: { theme: 'system' }, language: 'off' });
      if (method === 'account.get') return ok({ name: 'Eu', color: '#142036' });
      if (method === 'profile.list') return ok({ profiles, newTabProfileId: 'default' });
      return ok([]);
    });
    renderWithShell(<ConfigPage page="account" />);
    expect(await screen.findByTestId('config-page-account')).toBeInTheDocument();
  });
});
