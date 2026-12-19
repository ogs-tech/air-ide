import { test } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, launchApp, seedGitWorkspace, seedWorkspaceRegistry, type AppSession } from '../../fixtures/app.js';

// Notas: an image pasted into a note is saved under the scope's private `_assets/` and shown under its link.

const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let session: AppSession;

test.beforeAll(async () => {
  session = await launchApp({
    seed: (home) => {
      const root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], null); // no active workspace = Início
    },
  });
});
test.afterAll(async () => {
  await session?.close();
});

const showNotes = async (): Promise<void> => {
  const item = session.page.getByTestId('explorer-view-notes');
  if ((await item.getAttribute('aria-pressed')) !== 'true') await item.click();
};

const createNote = async (name: string): Promise<void> => {
  const { page } = session;
  await page.getByTestId('notes-new-note').click();
  await page.getByRole('textbox', { name: 'Nome' }).fill(name);
  await page.getByRole('textbox', { name: 'Nome' }).press('Enter');
};

/** A synthetic paste in the focused editor: the system clipboard is the user's and stays untouched. */
const pasteImage = async (): Promise<void> => {
  await session.page.locator('.cm-content').first().evaluate((el, base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const transfer = new DataTransfer();
    transfer.items.add(new File([bytes], 'screenshot.png', { type: 'image/png' }));
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
  }, PNG_BASE64);
};

// Salvar is a native-menu command; a key press never reaches the menu under automation.
const saveNote = async (): Promise<void> => {
  await session.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('desktop:menu-command', { command: 'save' });
  });
};

const assetsOf = (dir: string): string[] => (existsSync(dir) ? readdirSync(dir) : []);

test.describe('Imagens em notas', () => {
  test('A pasted image is saved under _assets, shows below its link and keeps the folder out of the tree', async () => {
    const { page, home } = session;
    await page.getByTestId('explorer-view-notes').click();
    await createNote('ideias');
    await expect(page.locator('[data-testid^="workbench-tab-ext:"]', { hasText: 'ideias.md' })).toBeVisible();

    await page.locator('.cm-content').first().click();
    await page.keyboard.type('Tela nova:');
    await page.keyboard.press('Enter');
    await pasteImage();

    await expect(page.getByTestId('note-image')).toBeVisible();
    await expect.poll(() => assetsOf(join(home, '.air-ide', 'notes', '_assets')).length).toBe(1);
    await expect(page.getByTestId('note-row-_assets')).toHaveCount(0);
  });

  test('A link to a missing file shows the placeholder', async () => {
    const { page } = session;
    await page.locator('.cm-content').first().click();
    await page.keyboard.press('Meta+ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('![](nao-existe.png)');
    await expect(page.getByTestId('note-image-missing')).toHaveText('Imagem não encontrada');
    await saveNote();
  });

  test('A workspace keeps its own assets, and Início still shows its image afterwards', async () => {
    const { page, home } = session;
    await page.getByTestId('context-switcher').click();
    await page.getByTestId('context-switcher-recent-acme').click();
    await expect(page.getByTestId('context-switcher')).toContainText('acme-api');
    await showNotes();
    await createNote('api');
    await page.locator('.cm-content').first().click();
    await pasteImage();
    await expect(page.getByTestId('note-image')).toBeVisible();
    await expect.poll(() => assetsOf(join(home, '.air-ide', 'workspaces', 'acme', 'notes', '_assets')).length).toBe(1);
    expect(assetsOf(join(home, '.air-ide', 'notes', '_assets')).length).toBe(1);
    await saveNote();

    await page.getByTestId('nav-home').click();
    await showNotes();
    await page.getByTestId('note-row-ideias.md').click();
    await expect(page.getByTestId('note-image')).toBeVisible();
  });
});
