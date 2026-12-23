import { expect, test, type Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { writeFile } from '../../fixtures/app.js';
import { fireHook, installedHooks } from '../../fixtures/external-hooks.js';
import { rowAction } from '../../fixtures/session-row.js';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// Journey: one ordered list for the app's sessions and the ones in the user's own terminal, closed rows that belong
// to the scope being looked at, and closing a tab as ending the session (with its undo window).

const app = useSessionsApp();
const { call, type, find, output } = app;
const page = () => app.session.page;

let hooks: Record<string, string>;

test.beforeAll(async () => {
  await call('externalSession.setConsent', { mode: 'exact' });
  hooks = installedHooks(app.session.home);
});

const row = (id: string): Locator => page().getByTestId(`tree-session-${id}`);
const externalRow = (id: string): Locator => page().getByTestId(`tree-external-session-${id}`);
const sessionTab = (id: string): Locator => page().getByTestId(`workbench-tab-session:${id}`);
const closeTab = async (id: string): Promise<void> => {
  // A tab's × only shows on the tab in front or under the pointer.
  await sessionTab(id).hover();
  await page().getByTestId(`workbench-tab-close-session:${id}`).click();
};
const status = async (id: string): Promise<string | undefined> => (await find(id))?.status;
const fire = (event: string, id: string, extra: Record<string, unknown> = {}): void =>
  fireHook(app.session.home, hooks, event, id, { cwd: app.acmeRoot, ...extra });

/** A session with a readable title; with `open`, its tab is in front. */
const start = async (workspaceId: string, title: string, { open = true } = {}): Promise<string> => {
  const s = await app.idle(workspaceId);
  await type(s.sessionId, `${title}\r`);
  await expect(row(s.sessionId)).toContainText(title, { timeout: 15_000 });
  if (open) {
    await row(s.sessionId).click();
    await expect(sessionTab(s.sessionId)).toHaveAttribute('data-active', 'true');
  }
  return s.sessionId;
};

const switchTo = async (workspaceId: 'acme' | 'beta'): Promise<void> => {
  const name = workspaceId === 'acme' ? 'acme-api' : 'beta-web';
  const switcher = page().getByTestId('context-switcher');
  if ((await switcher.textContent())?.includes(name)) return;
  await switcher.click();
  await page().getByTestId(`context-switcher-recent-${workspaceId}`).click();
  await expect(switcher).toContainText(name);
};

/** Each journey starts with an empty Workbench, so a bulk close counts only its own tabs. */
const closeEveryTab = async (): Promise<void> => {
  // A tab's × only shows on the tab in front or under the pointer.
  const tabs = page()
    .getByTestId(/^workbench-tab-(?!close-|dirty-|overview$)/)
    .filter({ visible: true });
  while ((await tabs.count()) > 0) {
    const tab = tabs.first();
    const id = (await tab.getAttribute('data-testid'))!.replace('workbench-tab-', '');
    await tab.hover();
    await page().getByTestId(`workbench-tab-close-${id}`).click();
  }
};

/** An outside conversation of the acme folder, with the transcript the CLI would have written. */
const outsideConversation = (title: string): string => {
  const id = randomUUID();
  const ts = new Date().toISOString();
  const slug = app.acmeRoot.replace(/[/.]/g, '-');
  writeFile(
    join(app.session.home, '.claude', 'projects', slug, `${id}.jsonl`),
    [
      { type: 'user', cwd: app.acmeRoot, timestamp: ts },
      {
        type: 'assistant',
        timestamp: ts,
        message: { model: 'claude-sonnet-4-5', usage: { input_tokens: 10, output_tokens: 5 } },
      },
      { type: 'ai-title', aiTitle: title },
    ]
      .map((line) => `${JSON.stringify(line)}\n`)
      .join(''),
  );
  fire('SessionStart', id, { source: 'startup' });
  return id;
};

const openFileMenu = async (tabId: string, item: string): Promise<void> => {
  await sessionTab(tabId).click({ button: 'right' });
  await page().getByTestId(`row-context-menu-${item}`).click();
};

test.beforeEach(async () => {
  await switchTo('acme');
  await closeEveryTab();
});

test.describe('Sessions › one order for every session', () => {
  test('Lists Pergunta, Trabalhando and Ocioso in that order across two workspaces and an outside terminal', async () => {
    const asking = await start('beta', 'Perguntar no beta', { open: false });
    await type(asking, 'ask\r');
    const outside = outsideConversation('Rodando no terminal');
    fire('UserPromptSubmit', outside);
    const idle = await start('acme', 'Parada no acme');

    await expect(externalRow(outside)).toContainText('externa');
    await expect(row(asking)).toContainText('beta-web');
    await expect(row(asking)).toContainText('Permissão');
    const wanted = [
      `tree-session-${asking}`,
      `tree-external-session-${outside}`,
      `tree-session-${idle}`,
    ];
    await expect
      .poll(async () => {
        const ids = await page()
          .locator('button[data-testid^="tree-"]')
          .evaluateAll((els) => els.map((el) => el.getAttribute('data-testid')!));
        return ids.filter((id) => wanted.includes(id));
      })
      .toEqual(wanted);
    fire('SessionEnd', outside, { reason: 'other' });
  });

  test('A closed session of another workspace is absent, and listed after switching to its own', async () => {
    const id = await start('beta', 'Fechada no beta', { open: false });
    await call('session.kill', { sessionId: id });

    await expect(row(id)).toHaveCount(0);
    await switchTo('beta');
    await expect(row(id)).toBeVisible();
  });

  test('Início lists its own closed sessions, not those of the workspaces', async () => {
    const ofWorkspace = await start('acme', 'Fechada no acme', { open: false });
    const s = await call<{ sessionId: string }>('session.spawn', {
      anchor: { kind: 'personal' },
      harness: 'claude',
    });
    await expect.poll(async () => (await find(s.sessionId))?.activity).toBe('idle');
    await type(s.sessionId, 'Fechada no Início\r');
    await expect(row(s.sessionId)).toContainText('Fechada no Início', { timeout: 15_000 });
    await call('session.kill', { sessionId: ofWorkspace });
    await call('session.kill', { sessionId: s.sessionId });

    await page().getByTestId('nav-home').click();

    await expect(row(s.sessionId)).toBeVisible();
    await expect(row(ofWorkspace)).toHaveCount(0);
    await expect(page().getByTestId('sessions-closed-divider')).toHaveCount(
      (await page()
        .locator('button[data-testid^="tree-"] [data-state]:not([data-state="exited"])')
        .count()) > 0
        ? 1
        : 0,
    );
  });

  test('An outside conversation that ends becomes a closed row, and clicking it resumes it here', async () => {
    const id = outsideConversation('Conversa de fora');
    await expect(externalRow(id)).toBeVisible();

    fire('SessionEnd', id, { reason: 'prompt_input_exit' });
    await expect(externalRow(id)).toHaveCount(0);
    await row(id).click();

    await expect
      .poll(async () => (await app.list()).find((s) => s.conversationId === id)?.status)
      .toBe('running');
    const resumed = (await app.list()).find((s) => s.conversationId === id)!;
    await expect(sessionTab(resumed.sessionId)).toHaveAttribute('data-active', 'true');
  });
});

test.describe('Sessions › closing a tab ends the session', () => {
  test('Desfazer brings the tab back on the same process', async () => {
    const id = await start('acme', 'Desfazer o fechamento');

    await closeTab(id);
    await expect(sessionTab(id)).toHaveCount(0);
    await expect(page().getByText('Sessão encerrada')).toBeVisible();
    await page().getByTestId('toast-action').click();

    await expect(sessionTab(id)).toHaveAttribute('data-active', 'true');
    await page().waitForTimeout(7_000);
    expect(await status(id)).toBe('running');
    expect(await output(id)).toContain('echo: Desfazer o fechamento');
  });

  test('Fechar outras ends several sessions with one toast', async () => {
    const a = await start('acme', 'Primeira a encerrar');
    const b = await start('acme', 'Segunda a encerrar');
    const kept = await start('acme', 'A que fica');

    await openFileMenu(kept, 'tab-close-others');

    await expect(page().getByText('2 sessões encerradas')).toBeVisible();
    await expect.poll(() => status(a), { timeout: 12_000 }).toBe('exited');
    await expect.poll(() => status(b)).toBe('exited');
    expect(await status(kept)).toBe('running');
    await expect(sessionTab(kept)).toBeVisible();
  });

  test('Fechar salvas leaves running sessions open', async () => {
    const a = await start('acme', 'Continua aberta um');
    const b = await start('acme', 'Continua aberta dois');

    await openFileMenu(b, 'tab-close-saved');

    await expect(sessionTab(a)).toBeVisible();
    await expect(sessionTab(b)).toBeVisible();
    expect(await status(a)).toBe('running');
  });

  test('Going to Início keeps sessions running, and carries out a close still in its window', async () => {
    const closing = await start('acme', 'Fechada antes de sair');
    const kept = await start('acme', 'Segue no Início');
    await closeTab(closing);

    await page().getByTestId('nav-home').click();

    // Well inside the 6 s window: it was the switch that ended it.
    await expect.poll(() => status(closing), { timeout: 3_000 }).toBe('exited');
    expect(await status(kept)).toBe('running');
  });

  test('Hovering a row shows the ⋯ with its one action, and the row keeps its height in every state', async () => {
    const asking = await start('acme', 'Esperando resposta', { open: false });
    await type(asking, 'ask\r');
    await expect(row(asking)).toContainText('Permissão');
    const working = outsideConversation('Trabalhando fora');
    fire('UserPromptSubmit', working);
    const closed = await start('acme', 'Já encerrada', { open: false });
    await rowAction(page(), closed, 'stop');
    const idle = await start('acme', 'Ociosa e selecionada');

    const heights: number[] = [];
    for (const locator of [row(asking), externalRow(working), row(idle), row(closed)]) {
      await locator.scrollIntoViewIfNeeded();
      heights.push((await locator.boundingBox())!.height);
      await locator.hover();
      heights.push((await locator.boundingBox())!.height);
    }
    expect(new Set(heights)).toEqual(new Set([34]));

    // A clicked row keeps focus; once the pointer leaves, its time must be back.
    await row(idle).click();
    await page().mouse.move(0, 0);
    await expect(page().getByTestId(`tree-session-${idle}-time`)).toBeVisible();

    await row(idle).hover();
    await page().getByTestId(`row-actions-tree-session-${idle}-btn`).click();
    await expect(page().getByRole('menuitem')).toHaveText(['Encerrar']);
    await page().keyboard.press('Escape');
    fire('SessionEnd', working, { reason: 'other' });
  });
});
