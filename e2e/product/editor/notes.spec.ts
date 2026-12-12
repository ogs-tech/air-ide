import { test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, launchApp, seedGitWorkspace, seedWorkspaceRegistry, type AppSession } from '../../fixtures/app.js';

// Notas: private Markdown notes per scope — general at Início, one set per workspace — opened in the regular editor.

let session: AppSession;
let root: string;

test.beforeAll(async () => {
  session = await launchApp({
    seed: (home) => {
      root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], null); // no active workspace = Início
    },
  });
});
test.afterAll(async () => {
  await session?.close();
});

const createNote = async (name: string): Promise<void> => {
  const { page } = session;
  await page.getByTestId('notes-new-note').click();
  await page.getByRole('textbox', { name: 'Nome' }).fill(name);
  await page.getByRole('textbox', { name: 'Nome' }).press('Enter');
};

const showNotes = async (): Promise<void> => {
  const item = session.page.getByTestId('explorer-view-notes');
  if ((await item.getAttribute('aria-pressed')) !== 'true') await item.click();
};

const switchTo = async (item: string): Promise<void> => {
  await session.page.getByTestId('context-switcher').click();
  await session.page.getByTestId(item).click();
};

test.describe('Notas', () => {
  test('At Início a note is created, opens in the editor and its text is saved to the private notes dir', async () => {
    const { page, home } = session;
    await page.getByTestId('explorer-view-notes').click();
    await expect(page.getByTestId('empty-state-notes')).toBeVisible();

    await createNote('backlog');
    await expect(page.getByTestId('note-row-backlog.md')).toBeVisible();
    await expect(page.locator('[data-testid^="workbench-tab-ext:"]', { hasText: 'backlog.md' })).toBeVisible();

    await page.locator('.cm-content').click();
    await page.keyboard.type('[ ] item');
    // Salvar is a native-menu command; a key press never reaches the menu under automation.
    await session.app.evaluate(({ BrowserWindow }) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send('desktop:menu-command', { command: 'save' });
    });
    await expect.poll(() => readFileSync(join(home, '.air-ide', 'notes', 'backlog.md'), 'utf8')).toBe('[ ] item');
  });

  test('A workspace shows only its own notes; Início keeps only the general one', async () => {
    const { page, home } = session;
    await switchTo('context-switcher-recent-acme');
    await expect(page.getByTestId('context-switcher')).toContainText('acme-api');
    await showNotes();
    await expect(page.getByTestId('empty-state-notes')).toBeVisible();
    await expect(page.getByTestId('note-row-backlog.md')).toHaveCount(0);

    await createNote('release');
    await expect(page.getByTestId('note-row-release.md')).toBeVisible();
    // Private: never inside the repository.
    expect(existsSync(join(root, 'release.md'))).toBe(false);
    expect(existsSync(join(home, '.air-ide', 'workspaces', 'acme', 'notes', 'release.md'))).toBe(true);

    await page.getByTestId('nav-home').click();
    await showNotes();
    await expect(page.getByTestId('note-row-backlog.md')).toBeVisible();
    await expect(page.getByTestId('note-row-release.md')).toHaveCount(0);
  });

  test('Deleting a note hides it at once and offers Desfazer, which brings it back', async () => {
    const { page } = session;
    await page.getByTestId('note-row-backlog.md').hover();
    await page.getByRole('button', { name: 'Excluir backlog.md', exact: true }).click();
    await expect(page.getByTestId('note-row-backlog.md')).toHaveCount(0);
    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByTestId('note-row-backlog.md')).toBeVisible();
  });
});
