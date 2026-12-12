import { test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  expect,
  launchApp,
  seedGitWorkspace,
  seedWorkspaceRegistry,
  writeFile,
  type AppSession,
} from '../../fixtures/app.js';

// Journey: change branch from the Git tab without a terminal — switch (with undo), free a branch held by another
// worktree, refuse to lose a dirty worktree, create a branch from the search box, and survive an Início round trip.

interface BranchApp extends AppSession {
  root: string;
  cleanWorktree: string;
  dirtyWorktree: string;
}

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Ada Dev',
      GIT_AUTHOR_EMAIL: 'ada@example.com',
      GIT_COMMITTER_NAME: 'Ada Dev',
      GIT_COMMITTER_EMAIL: 'ada@example.com',
    },
  });

async function launchBranches(): Promise<BranchApp> {
  let root = '';
  let cleanWorktree = '';
  let dirtyWorktree = '';
  const session = await launchApp({
    seed: (home) => {
      root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      git(root, 'branch', 'feat/login');
      git(root, 'branch', 'release/2026');
      cleanWorktree = join(home, 'worktrees', 'feat-clean');
      git(root, 'worktree', 'add', '-q', cleanWorktree, '-b', 'feat/clean');
      dirtyWorktree = join(home, 'worktrees', 'feat-dirty');
      git(root, 'worktree', 'add', '-q', dirtyWorktree, '-b', 'feat/dirty');
      writeFile(join(dirtyWorktree, 'wip.txt'), 'work in progress\n');
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], 'acme');
    },
  });
  await session.page.getByTestId('explorer-view-git').click();
  return Object.assign(session, { root, cleanWorktree, dirtyWorktree });
}

test.describe('Source control › branch switcher', () => {
  let session: BranchApp;
  test.beforeAll(async () => {
    session = await launchBranches();
  });
  test.afterAll(async () => {
    await session?.close();
  });

  const current = (): string => git(session.root, 'branch', '--show-current').trim();

  test('Switching, freeing a worktree branch, creating one, and coming back from Início', async () => {
    const { page } = session;
    const chip = page.getByTestId('git-head');
    const picker = page.getByTestId('branch-picker');

    await test.step('picking another branch updates the chip and the undo toast brings the previous one back', async () => {
      await expect(chip).toContainText('main');
      await chip.click();
      await expect(picker).toBeVisible();
      await page.getByTestId('branch-row-feat/login').click();
      await expect(chip).toContainText('feat/login');
      expect(current()).toBe('feat/login');
      await expect(page.getByTestId('toast')).toContainText('Trocou para feat/login');
      await page.getByTestId('toast-action').click();
      await expect(chip).toContainText('main');
      expect(current()).toBe('main');
    });

    await test.step('a branch held by another worktree offers removal, then becomes the current branch', async () => {
      await chip.click();
      const row = page.getByTestId('branch-row-feat/clean');
      await expect(row).toContainText('worktree');
      await row.click();
      await expect(page.getByTestId('branch-worktree-notice')).toBeVisible();
      expect(current()).toBe('main'); // nothing happened before the confirmation
      await page.getByRole('button', { name: 'Remover worktree e trocar' }).click();
      await expect(chip).toContainText('feat/clean');
      expect(current()).toBe('feat/clean');
      expect(existsSync(session.cleanWorktree)).toBe(false);
      expect(git(session.root, 'branch', '--list', 'feat/clean')).toContain('feat/clean');
    });

    await test.step('a dirty worktree refuses removal and shows git’s message', async () => {
      await chip.click();
      await page.getByTestId('branch-row-feat/dirty').click();
      await page.getByRole('button', { name: 'Remover worktree e trocar' }).click();
      await expect(page.getByTestId('branch-error')).toBeVisible();
      await expect(page.getByTestId('branch-error')).toContainText(/untracked|modified|dirty|force/i);
      await expect(page.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
      expect(existsSync(session.dirtyWorktree)).toBe(true);
      expect(current()).toBe('feat/clean');
      await page.keyboard.press('Escape');
      await expect(picker).toBeHidden();
    });

    await test.step('creating a branch from the search box switches to it', async () => {
      await chip.click();
      await page.getByTestId('branch-search').locator('input').fill('feat/from-search');
      await page.getByTestId('branch-create').click();
      await expect(chip).toContainText('feat/from-search');
      expect(current()).toBe('feat/from-search');
    });

    await test.step('going to Início and back keeps the picker working', async () => {
      await page.getByTestId('context-switcher').click();
      await page.getByTestId('context-switcher-home').click();
      await expect(page.getByTestId('workspaces-list')).toBeVisible();
      await page.locator('[data-testid^="workspace-list-row-"]').first().click();
      // Coming back from Início leaves the side panel collapsed; the Git rail icon reopens it.
      const handle = page.locator('[role="separator"][aria-controls="workspace-files-panel"]');
      if ((await handle.getAttribute('aria-valuenow')) === '0') await page.getByTestId('explorer-view-git').click();
      await expect(chip).toContainText('feat/from-search');
      await chip.click();
      await page.getByTestId('branch-row-main').click();
      await expect(chip).toContainText('main');
      expect(current()).toBe('main');
    });
  });
});
