import { test } from '@playwright/test';
import { existsSync, mkdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { expect, stubFolderPicker } from '../../fixtures/app.js';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// Journey: managing a workspace in its own tab — rename, reach a closed one, remove a folder and undo, locate a moved one.

const app = useSessionsApp();
const { call, type, find } = app;
const page = () => app.session.page;

const footer = () => page().getByTestId('context-switcher');
const manage = () => page().getByTestId('workspace-manage');
const manageTab = (id: string) => page().getByTestId(`workbench-tab-workspace:${id}`);
const listRow = (id: string) => page().getByTestId(`workspace-list-row-${id}`);

const manageFromFooter = async (): Promise<void> => {
  await footer().click();
  await page().getByTestId('command-manage-workspace').click();
  await expect(manage()).toBeVisible();
};

const manageFromHome = async (id: string): Promise<void> => {
  await listRow(id).hover();
  await page().getByTestId(`workspace-row-menu-${id}`).click();
  await page().getByTestId('row-context-menu-manage').click();
  await expect(manage()).toBeVisible();
};

test.describe('Workspaces › manage', () => {
  test('Renaming from the footer shows the new name everywhere', async () => {
    await manageFromFooter();
    const name = page().getByTestId('workspace-manage-name');
    await name.fill('loja');
    await name.press('Enter');
    await expect(footer()).toContainText('loja');
    await expect(manageTab('acme')).toContainText('loja');
    await page().getByTestId('nav-home').click();
    await expect(listRow('acme')).toContainText('loja');
    await footer().click();
    await expect(page().getByTestId('command-workspace-acme')).toContainText('loja');
    await page().keyboard.press('Escape');
  });

  test('A closed workspace is managed from the Início list', async () => {
    await manageFromHome('beta');
    await expect(page().getByTestId('workspace-manage-name')).toHaveValue('beta-web');
    await expect(footer()).toContainText('Abrir workspace');
  });

  test('Removing a folder asks while a session runs, and can be undone when nothing does', async () => {
    const docs = join(app.session.home, 'Projects', 'docs');
    mkdirSync(docs, { recursive: true });
    await listRow('acme').click();
    await expect(footer()).toContainText('loja');
    await manageFromFooter();
    await stubFolderPicker(app.session.app, docs);
    await page().getByTestId('workspace-add-folder').click();
    await expect(page().getByTestId('workspace-folder-docs')).toBeVisible();

    const { sessionId } = await app.idle('acme');
    await type(sessionId, 'Review the docs folder\r');
    const row = page().getByTestId(`tree-session-${sessionId}`);
    await expect(row).toContainText('Review the docs folder', { timeout: 15_000 });
    await row.click();
    await expect(page().getByTestId(`workbench-tab-session:${sessionId}`)).toHaveAttribute('data-active', 'true');

    await manageFromFooter();
    await page().getByTestId('workspace-folder-remove-docs').click();
    await expect(page().getByTestId('workspace-question')).toContainText('Encerra 1 sessão em execução.');
    await page().getByTestId('workspace-question-cancel').click();
    await expect(page().getByTestId('workspace-folder-docs')).toBeVisible();
    expect((await find(sessionId))?.status).toBe('running');

    await call('session.kill', { sessionId });
    await expect.poll(async () => (await find(sessionId))?.status).not.toBe('running');
    await expect(row).not.toContainText('Trabalhando');
    await page().getByTestId('workspace-folder-remove-docs').click();
    await expect(page().getByTestId('workspace-folder-docs')).toBeHidden();
    await expect(page().getByTestId('toast')).toContainText('Pasta docs removida do workspace');
    await page().getByTestId('toast-action').click();
    await expect(page().getByTestId('workspace-folder-docs')).toBeVisible();
  });

  test('A moved folder opens its management tab, recreating nothing, and can be located', async () => {
    const moved = `${app.betaRoot}-moved`;
    await page().getByTestId('nav-home').click();
    renameSync(app.betaRoot, moved);
    await listRow('beta').click();

    await expect(manage()).toBeVisible();
    await expect(page().getByTestId('workspace-folder-beta-web')).toContainText('não encontrada');
    await expect(footer()).toContainText('Abrir workspace');
    expect(existsSync(app.betaRoot)).toBe(false);

    await stubFolderPicker(app.session.app, moved);
    await page().getByTestId('workspace-folder-relocate-beta-web').click();
    await expect(page().getByTestId('workspace-folder-beta-web-moved')).not.toContainText('não encontrada');
    await listRow('beta').click();
    await expect(footer()).toContainText('beta-web');
    expect(existsSync(app.betaRoot)).toBe(false);
  });

  test('Moving the open workspace’s folder never brings the old one back', async () => {
    const open = `${app.betaRoot}-moved`;
    const movedAgain = `${app.betaRoot}-again`;
    renameSync(open, movedAgain);

    await manageFromFooter();
    await expect(page().getByTestId('workspace-folder-beta-web-moved')).toContainText('não encontrada');
    // The open tabs are saved 300 ms after they change; that save must not recreate the folder.
    await page().waitForTimeout(1_000);
    expect(existsSync(open)).toBe(false);
    await expect(page().getByTestId('workspace-folder-relocate-beta-web-moved')).toBeVisible();
  });
});
