import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TerminalsSection } from '../../../../src/renderer/components/workspace/TerminalsSection.js';
import { mockApi, ok, renderWithShell, type CallSpy } from '../../test-utils.js';
import type { TerminalSnapshot } from '../../../../src/shared/terminal.js';

const term = (over: Partial<TerminalSnapshot>): TerminalSnapshot => ({
  terminalId: 't1', workspaceId: 'w1', folder: '/repos/acme', kind: 'shell', name: 'zsh', relCwd: '', status: 'running', exitCode: null, generation: 0, ...over,
});

let call: CallSpy;
const answer = (answers: Record<string, unknown>) =>
  call.mockImplementation(async (method: string) => ok(method in answers ? answers[method] : undefined));

const props = () => ({
  openTerminalIds: new Set<string>(),
  onOpen: vi.fn(),
  onRemoved: vi.fn(),
  onEditLaunchJson: vi.fn(),
  onOpenLaunchPicker: vi.fn(),
  onError: vi.fn(),
});

beforeEach(() => {
  call = mockApi();
});

describe('TerminalsSection', () => {
  it('shows an empty state with no terminals', async () => {
    answer({ 'terminal.list': [], 'launchConfig.list': null });
    renderWithShell(<TerminalsSection {...props()} />);
    expect(await screen.findByTestId('terminals-empty')).toBeInTheDocument();
  });

  it('describes a row: name, relative cwd, launch tag, "sem aba", and the exit code', async () => {
    answer({
      'terminal.list': [
        term({ terminalId: 'a', name: 'zsh', relCwd: '' }),
        term({ terminalId: 'b', kind: 'launch', name: 'Run server', relCwd: 'apps/api', status: 'exited', exitCode: 2 }),
      ],
      'launchConfig.list': null,
    });
    const p = props();
    renderWithShell(<TerminalsSection {...p} openTerminalIds={new Set(['a'])} />);
    const a = await screen.findByTestId('terminal-row-a');
    expect(a).toHaveTextContent('zsh');
    expect(a).toHaveTextContent('raiz');
    expect(a).not.toHaveTextContent('sem aba');
    const b = screen.getByTestId('terminal-row-b');
    expect(b).toHaveTextContent('Run server');
    expect(b).toHaveTextContent('apps/api');
    expect(b).toHaveTextContent('launch');
    expect(b).toHaveTextContent('sem aba');
    expect(screen.getByTestId('terminal-exit-b')).toHaveTextContent('2');
  });

  it('offers stop on a running row, and restart + remove on an exited one', async () => {
    answer({
      'terminal.list': [term({ terminalId: 'a' }), term({ terminalId: 'b', status: 'exited', exitCode: 0 })],
      'launchConfig.list': null,
    });
    renderWithShell(<TerminalsSection {...props()} />);
    const a = await screen.findByTestId('terminal-row-a');
    expect(within(a).getByTestId('terminal-stop-a')).toBeInTheDocument();
    expect(within(a).queryByTestId('terminal-restart-a')).not.toBeInTheDocument();
    const b = screen.getByTestId('terminal-row-b');
    expect(within(b).getByTestId('terminal-restart-b')).toBeInTheDocument();
    expect(within(b).getByTestId('terminal-remove-b')).toBeInTheDocument();
    expect(within(b).queryByTestId('terminal-stop-b')).not.toBeInTheDocument();
  });

  it('stop kills without opening the row', async () => {
    const user = userEvent.setup();
    answer({ 'terminal.list': [term({ terminalId: 'a' })], 'launchConfig.list': null });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminal-stop-a'));
    expect(call).toHaveBeenCalledWith('terminal.kill', { terminalId: 'a' });
    expect(p.onOpen).not.toHaveBeenCalled();
  });

  it('restart reopens the terminal; remove reports it so its tab can go', async () => {
    const user = userEvent.setup();
    const exited = term({ terminalId: 'b', status: 'exited', exitCode: 1 });
    answer({ 'terminal.list': [exited], 'launchConfig.list': null, 'terminal.restart': { ...exited, status: 'running', generation: 1 } });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminal-restart-b'));
    expect(call).toHaveBeenCalledWith('terminal.restart', { terminalId: 'b' });
    await vi.waitFor(() => expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ terminalId: 'b', generation: 1 })));
    await user.click(screen.getByTestId('terminal-remove-b'));
    await vi.waitFor(() => expect(p.onRemoved).toHaveBeenCalledWith('b'));
  });

  it('clicking a row opens its tab', async () => {
    const user = userEvent.setup();
    answer({ 'terminal.list': [term({ terminalId: 'a' })], 'launchConfig.list': null });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminal-row-a'));
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ terminalId: 'a' }));
  });

  it('the + menu offers root, folder picker and a single launch-picker entry (no per-config items)', async () => {
    const user = userEvent.setup();
    answer({
      'terminal.list': [],
      'workspace.getActive': { id: 'w1', name: 'W', rootPath: '/repos/acme', createdAt: '' },
      'launchConfig.list': {
        workspaceId: 'w1',
        configs: [{ name: 'dev', type: 'node', request: 'launch', program: 'x', args: [], supported: true }],
      },
    });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    expect(await screen.findByTestId('terminals-menu-root')).toBeInTheDocument();
    expect(screen.getByTestId('terminals-menu-pick')).toBeInTheDocument();
    expect(screen.queryByTestId('terminals-menu-launch-dev')).not.toBeInTheDocument();
    await user.click(await screen.findByTestId('terminals-menu-open-launch-picker'));
    expect(p.onOpenLaunchPicker).toHaveBeenCalled();
  });

  it('offers the launch picker even when launch.json has no configs', async () => {
    const user = userEvent.setup();
    answer({
      'terminal.list': [],
      'workspace.getActive': { id: 'w1', name: 'W', rootPath: '/repos/acme', createdAt: '' },
      'launchConfig.list': { workspaceId: 'w1', configs: [] },
    });
    renderWithShell(<TerminalsSection {...props()} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    expect(await screen.findByTestId('terminals-menu-open-launch-picker')).toHaveTextContent('Executar configuração…');
  });

  it('hides the launch picker entry at Início (launchConfig.list → null)', async () => {
    const user = userEvent.setup();
    answer({ 'terminal.list': [], 'workspace.getActive': null, 'launchConfig.list': null });
    renderWithShell(<TerminalsSection {...props()} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    expect(await screen.findByTestId('terminals-menu-root')).toBeInTheDocument();
    expect(screen.queryByTestId('terminals-menu-open-launch-picker')).not.toBeInTheDocument();
  });

  it('"Novo terminal em…" filters the workspace folders and Enter opens a shell in the match', async () => {
    const user = userEvent.setup();
    const created = term({ terminalId: 'n', relCwd: 'apps/console' });
    answer({
      'terminal.list': [],
      'launchConfig.list': null,
      'workspace.listFolders': ['apps', 'apps/console', 'libs'],
      'terminal.create': created,
    });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    await user.click(await screen.findByTestId('terminals-menu-pick'));
    await user.type(await screen.findByTestId('folder-picker-input'), 'cons{Enter}');
    expect(call).toHaveBeenCalledWith('terminal.create', { relCwd: 'apps/console' });
    await vi.waitFor(() => expect(p.onOpen).toHaveBeenCalledWith(created));
  });

  it('Enter on the unfiltered picker opens the root', async () => {
    const user = userEvent.setup();
    answer({ 'terminal.list': [], 'launchConfig.list': null, 'workspace.listFolders': ['apps'], 'terminal.create': term({}) });
    renderWithShell(<TerminalsSection {...props()} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    await user.click(await screen.findByTestId('terminals-menu-pick'));
    await user.type(await screen.findByTestId('folder-picker-input'), '{Enter}');
    expect(call).toHaveBeenCalledWith('terminal.create', {});
  });

  it('reports a failed create through onError', async () => {
    const user = userEvent.setup();
    call.mockImplementation(async (method: string) => {
      if (method === 'terminal.create') return { ok: false, error: { kind: 'io', message: 'spawn failed' } };
      return ok(method === 'terminal.list' ? [] : null);
    });
    const p = props();
    renderWithShell(<TerminalsSection {...p} />);
    await user.click(await screen.findByTestId('terminals-new-menu'));
    await user.click(await screen.findByTestId('terminals-menu-root'));
    await vi.waitFor(() => expect(p.onError).toHaveBeenCalledWith('spawn failed'));
  });
});

describe('TerminalsSection — multi-folder workspace', () => {
  const multi = { id: 'w1', name: 'x', rootPath: '/repos/web', extraFolders: ['/repos/api', '/repos/infra'] };

  it('groups terminals by folder, collapsing the empty ones, with the status as the only colour', async () => {
    answer({
      'workspace.getActive': multi,
      'terminal.list': [
        term({ terminalId: 'a', folder: '/repos/web', name: 'dev server' }),
        term({ terminalId: 'b', folder: '/repos/api', name: 'testes', relCwd: 'src' }),
      ],
      'launchConfig.list': null,
    });
    renderWithShell(<TerminalsSection {...props()} />);
    const web = await screen.findByTestId('terminal-group-web');
    expect(within(web).getByTestId('terminal-row-a')).toHaveTextContent('rodando');
    expect(within(screen.getByTestId('terminal-group-api')).getByTestId('terminal-row-b')).toHaveTextContent('src');
    // infra has no terminals: its header is there, dimmed and collapsed.
    expect(screen.getByTestId('terminal-group-header-infra')).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByTestId('terminal-folder-dot-a')).not.toBeInTheDocument();

    await userEvent.click(screen.getByTestId('terminal-group-header-web'));
    expect(screen.queryByTestId('terminal-row-a')).not.toBeInTheDocument();
  });

  it('lists a terminal outside every folder under the workspace root', async () => {
    answer({
      'workspace.getActive': multi,
      'terminal.list': [term({ terminalId: 'r', folder: '', name: 'zsh' })],
      'launchConfig.list': null,
    });
    renderWithShell(<TerminalsSection {...props()} />);
    expect(await screen.findByTestId('terminal-group-Raiz do workspace')).toContainElement(await screen.findByTestId('terminal-row-r'));
  });

  describe('launch rows', () => {
    const cfg = (name: string, supported = true) => ({ name, type: supported ? 'node' : 'chrome', request: 'launch', program: 'i.js', args: [], supported });
    const list = (...configs: ReturnType<typeof cfg>[]) => ({ workspaceId: 'w1', configs });
    const single = { id: 'w1', name: 'W', rootPath: '/repos/acme', createdAt: '' };
    const multi = { id: 'w1', name: 'W', rootPath: '/repos/web', extraFolders: ['/repos/api'], createdAt: '' };
    const runCalls = () => call.mock.calls.filter(([m]) => m === 'launchConfig.run');
    function setup(opts: { workspace: unknown; terminals?: TerminalSnapshot[]; lists: Record<string, unknown> }) {
      call.mockImplementation(async (method: string, params?: { folder?: string }) => {
        if (method === 'workspace.getActive') return ok(opts.workspace);
        if (method === 'terminal.list') return ok(opts.terminals ?? []);
        if (method === 'launchConfig.list') return ok(opts.lists[params?.folder ?? '/repos/acme'] ?? null);
        if (method === 'launchConfig.run') return ok(term({ terminalId: 'new', kind: 'launch', name: 'dev' }));
        return ok(undefined);
      });
    }

    it('single folder: rows sit above the terminal rows, with no header; menu item and empty state stay', async () => {
      setup({ workspace: single, terminals: [term({ terminalId: 'a' })], lists: { '/repos/acme': list(cfg('dev')) } });
      renderWithShell(<TerminalsSection {...props()} />);
      const row = await screen.findByTestId('terminals-launch-row-dev');
      const terminal = await screen.findByTestId('terminal-row-a');
      expect(row.compareDocumentPosition(terminal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      await userEvent.click(screen.getByTestId('terminals-new-menu'));
      expect(await screen.findByTestId('terminals-menu-open-launch-picker')).toBeInTheDocument();
    });

    it('single folder with no terminals still shows the empty state next to the rows', async () => {
      setup({ workspace: single, lists: { '/repos/acme': list(cfg('dev')) } });
      renderWithShell(<TerminalsSection {...props()} />);
      expect(await screen.findByTestId('terminals-launch-row-dev')).toBeInTheDocument();
      expect(screen.getByTestId('terminals-empty')).toBeInTheDocument();
    });

    it('shows no rows when launchConfig.list answers null', async () => {
      setup({ workspace: single, terminals: [term({ terminalId: 'a' })], lists: {} });
      renderWithShell(<TerminalsSection {...props()} />);
      await screen.findByTestId('terminal-row-a');
      expect(screen.queryByTestId(/^terminals-launch-row-/)).not.toBeInTheDocument();
    });

    it('multi folder: each folder group lists its own configs, open even without terminals', async () => {
      setup({ workspace: multi, lists: { '/repos/web': list(cfg('storybook')), '/repos/api': list(cfg('migrate'), cfg('chrome', false)) } });
      renderWithShell(<TerminalsSection {...props()} />);
      const web = await screen.findByTestId('terminal-group-web');
      const api = screen.getByTestId('terminal-group-api');
      expect(within(web).getByTestId('terminals-launch-row-web-storybook')).toBeInTheDocument();
      expect(within(web).queryByTestId('terminals-launch-row-api-migrate')).not.toBeInTheDocument();
      expect(within(api).getByTestId('terminals-launch-row-api-migrate')).toBeInTheDocument();
      expect(within(api).queryByText('chrome')).not.toBeInTheDocument();
      expect(screen.getByTestId('terminal-group-header-web')).toHaveAttribute('aria-expanded', 'true');
    });

    it('▶ runs the config in its folder and opens the returned terminal', async () => {
      setup({ workspace: multi, lists: { '/repos/web': list(cfg('storybook')), '/repos/api': list() } });
      const p = props();
      renderWithShell(<TerminalsSection {...p} />);
      await userEvent.click(await screen.findByTestId('terminals-launch-run-web-storybook'));
      await waitFor(() => expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ terminalId: 'new' })));
      expect(runCalls()[0]?.[1]).toEqual({ configName: 'storybook', folder: '/repos/web' });
    });

    it('same name in two folders: only the running one is tagged, and ▶ focuses its tab without a new run', async () => {
      const live = term({ terminalId: 'live', kind: 'launch', name: 'dev', folder: '/repos/api' });
      setup({ workspace: multi, terminals: [live], lists: { '/repos/web': list(cfg('dev')), '/repos/api': list(cfg('dev')) } });
      const p = props();
      renderWithShell(<TerminalsSection {...p} />);
      expect(await screen.findByTestId('terminals-launch-running-api-dev')).toHaveTextContent('● rodando');
      expect(screen.queryByTestId('terminals-launch-running-web-dev')).not.toBeInTheDocument();
      await userEvent.click(screen.getByTestId('terminals-launch-run-api-dev'));
      expect(p.onOpen).toHaveBeenCalledWith(live);
      expect(runCalls()).toHaveLength(0);
    });

    it('caps a folder at 5 rows and links to the picker with the total', async () => {
      const seven = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((n) => cfg(n));
      setup({ workspace: single, lists: { '/repos/acme': list(...seven) } });
      const p = props();
      renderWithShell(<TerminalsSection {...p} />);
      const link = await screen.findByTestId('terminals-launch-see-all');
      expect(link).toHaveTextContent('Ver todas (7)…');
      expect(screen.getAllByTestId(/^terminals-launch-row-/)).toHaveLength(5);
      await userEvent.click(link);
      expect(p.onOpenLaunchPicker).toHaveBeenCalledTimes(1);
    });

    it('names a folder with an invalid launch.json and still lists the healthy one', async () => {
      setup({ workspace: multi, lists: { '/repos/web': list(cfg('dev')), '/repos/api': { workspaceId: 'w1', configs: [], error: 'malformed launch.json' } } });
      renderWithShell(<TerminalsSection {...props()} />);
      expect(await screen.findByTestId('terminals-launch-row-web-dev')).toBeInTheDocument();
      expect(within(screen.getByTestId('terminal-group-api')).getByTestId('terminals-launch-error')).toHaveTextContent('launch.json inválido');
    });
  });

});
