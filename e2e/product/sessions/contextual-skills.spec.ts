import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { launchApp, seedWorkspaceRegistry, writeFile, seedGitWorkspace } from '../../fixtures/app.js';
import { useSessionsApp, type SnapshotDto } from '../../fixtures/sessions-app.js';

// Journey: ✦ starts a session with one of the app's skills already running. The commit one runs without a tab and
// answers in the commit box; the instructions one opens its tab.

const app = useSessionsApp();
const { type, find, output, newSince, list } = app;
const page = () => app.session.page;

const git = (...args: string[]) => execFileSync('git', args, { cwd: app.acmeRoot, encoding: 'utf8' });
const log = () => git('log', '--format=%s').trim().split('\n');
const sessionTab = (id: string) => page().getByTestId(`workbench-tab-session:${id}`);
const sessionRow = (id: string) => page().getByTestId(`tree-session-${id}`);
const same = (a: string, b: string) => expect(realpathSync(a)).toBe(realpathSync(b));

/** Clicks `start` and returns the one session it opened, once its CLI has been told what to do. */
const started = async (start: () => Promise<void>, says: string): Promise<SnapshotDto & { cwd: string }> => {
  const before = (await list()).map((s) => s.sessionId);
  await start();
  await expect.poll(async () => (await newSince(before)).length).toBe(1);
  const [session] = (await newSince(before)) as Array<SnapshotDto & { cwd: string }>;
  await expect.poll(() => output(session!.sessionId), { timeout: 15_000 }).toContain(says);
  await expect(sessionTab(session!.sessionId)).toHaveAttribute('data-active', 'true');
  await expect(sessionRow(session!.sessionId)).toHaveAttribute('aria-current', 'true');
  return session!;
};

/** The rail button toggles the panel, so only click it while the Git view is closed. */
const showGit = async () => {
  const rail = page().getByTestId('explorer-view-git');
  if ((await rail.getAttribute('aria-pressed')) !== 'true') await rail.click();
};

const message = () => page().getByTestId('git-commit-message');

/** ✦ in the Git view's commit popover: one new session, and no tab for it. */
const commitWithAi = async (): Promise<SnapshotDto & { cwd: string }> => {
  const before = (await list()).map((s) => s.sessionId);
  await showGit();
  await page().getByTestId('git-commit-open').click();
  await page().getByTestId('git-commit-ai').click();
  await expect.poll(async () => (await newSince(before)).length).toBe(1);
  const [session] = (await newSince(before)) as Array<SnapshotDto & { cwd: string }>;
  await expect(sessionRow(session!.sessionId)).toBeVisible();
  await expect(sessionTab(session!.sessionId)).toHaveCount(0);
  return session!;
};

const stage = (name: string, body: string) => {
  writeFile(join(app.acmeRoot, name), body);
  git('add', name);
};

test.describe('Sessions › skills of the app', () => {
  test('✦ Commit com IA fills the commit box without a tab, and the app commits', async () => {
    stage('notes.txt', 'first note\n');
    const session = await commitWithAi();

    expect(session.label).toBe('Commit');
    same(session.cwd, app.acmeRoot);
    await expect(message()).toHaveValue('Update notes', { timeout: 15_000 });
    await expect(sessionRow(session.sessionId)).toContainText('Commit staged changes', { timeout: 15_000 });
    expect(log()).toEqual(['Initial commit']);

    await page().getByTestId('git-commit-btn').click();
    await expect.poll(log).toEqual(['Update notes', 'Initial commit']);
    await expect.poll(async () => (await find(session.sessionId))?.status).toBe('exited');
  });

  test('With nothing staged it asks for you, and the answer brings the message', async () => {
    writeFile(join(app.acmeRoot, 'loose.txt'), 'loose\n');
    const session = await commitWithAi();

    await page().getByTestId('git-commit-ai-answer').click({ timeout: 15_000 });
    await expect(sessionTab(session.sessionId)).toHaveAttribute('data-active', 'true');
    await expect(sessionRow(session.sessionId)).toHaveAttribute('aria-current', 'true');

    await type(session.sessionId, 'loose.txt\r');
    await showGit();
    await expect(page().getByTestId('git-commit-open')).toHaveAttribute('data-draft', 'ready', { timeout: 15_000 });
    await page().getByTestId('git-commit-open').click();
    await expect(message()).toHaveValue('Update notes');
    await page().getByTestId('git-commit-btn').click();
    await expect.poll(() => log()[0]).toBe('Update notes');
    // Its tab stays: only the draft is used up. The session started in the background ends.
    await expect.poll(async () => (await find(session.sessionId))?.status).toBe('exited');
  });

  test('Switching to Início and back keeps the message', async () => {
    stage('scope.txt', 'scope\n');
    const session = await commitWithAi();
    await expect(message()).toHaveValue('Update notes', { timeout: 15_000 });
    await page().keyboard.press('Escape');

    await page().getByTestId('nav-home').click();
    expect((await find(session.sessionId))?.status).toBe('running');

    await page().getByTestId('context-switcher').click();
    await page().getByTestId('context-switcher-recent-acme').click();
    await showGit();
    await page().getByTestId('git-commit-open').click();
    await expect(message()).toHaveValue('Update notes');
    await page().getByTestId('git-commit-btn').click();
    await expect.poll(async () => (await find(session.sessionId))?.status).toBe('exited');
  });

  test('✦ on a workspace with no instructions creates them after Aceitar', async () => {
    // A saved instruction's row carries its name; the empty slot does not.
    const saved = page().getByTestId(/^row-ai-workspace-instruction-row-/);
    await expect(saved).toHaveCount(0);
    const path = join(app.acmeRoot, '.air-ide', 'instructions', 'instructions.md');
    const session = await started(async () => {
      await page().getByTestId('row-ai-workspace-instruction-row').click();
    }, 'editing ');
    expect(await output(session.sessionId)).toContain('.air-ide/instructions/instructions.md');

    await type(session.sessionId, `write ${path} Indent with two spaces.\r`);
    await expect(page().getByTestId('review-tab')).toBeVisible();
    expect(existsSync(path)).toBe(false);
    await page().getByTestId('review-tab').getByRole('button', { name: 'Aceitar' }).click();

    await expect.poll(() => existsSync(join(app.acmeRoot, '.claude', 'CLAUDE.md')), { timeout: 15_000 }).toBe(true);
    expect(readFileSync(join(app.acmeRoot, '.claude', 'CLAUDE.md'), 'utf8')).toContain('Indent with two spaces.');
    await expect(saved).toHaveCount(1);
  });
});

test.describe('Sessions › skills of the app, other starts', () => {
  const launch = async (options: { pluginDir?: boolean; seed?: (home: string) => void }) => {
    let root = '';
    let homeDir = '';
    const session = await launchApp({
      cdpPort: 9335,
      cli: { claude: { signedIn: true, interactive: true, ...(options.pluginDir === false ? { pluginDir: false } : {}) } },
      seed: (home) => {
        homeDir = home;
        root = join(home, 'Projects', 'acme-api');
        seedGitWorkspace(root);
        seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], 'acme');
        options.seed?.(home);
      },
    });
    const sessions = () => session.call<Array<{ sessionId: string; cwd: string }>>('session.list');
    const printed = async (): Promise<string> => {
      const [first] = await sessions();
      if (first === undefined) return '';
      return (await session.call<{ outputBuffer: string }>('session.status', { sessionId: first.sessionId })).outputBuffer;
    };
    return { session, root, home: homeDir, sessions, printed };
  };

  test('✦ on the Global row, from a workspace, edits the home file', async () => {
    const { session, home, sessions, printed } = await launch({
      seed: (dir) => writeFile(join(dir, '.air-ide', 'instructions', 'instructions.md'), 'Answer briefly.\n'),
    });
    try {
      await session.page.getByTestId('control-panel-section-global').click();
      await session.page.getByTestId('row-ai-personal-instruction-row').click();
      await expect.poll(printed, { timeout: 15_000 }).toContain('editing ');
      expect(await printed()).toContain(join(home, '.air-ide', 'instructions', 'instructions.md'));
      const [started] = await sessions();
      same(started!.cwd, home);
      await expect(session.page.getByTestId(`workbench-tab-session:${started!.sessionId}`)).toHaveAttribute('data-active', 'true');
    } finally {
      await session.close();
    }
  });

  test('An old CLI gets the skill as text', async () => {
    const { session, printed } = await launch({ pluginDir: false });
    try {
      await session.page.getByTestId('explorer-view-git').click();
      await session.page.getByTestId('git-commit-open').click();
      await session.page.getByTestId('git-commit-ai').click();
      await expect.poll(printed, { timeout: 15_000 }).toContain('> Prepare one commit');
    } finally {
      await session.close();
    }
  });
});
