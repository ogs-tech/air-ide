import { test } from '@playwright/test';
import { expect, type AppSession } from '../../fixtures/app.js';
import { launchShellApp } from '../../fixtures/shell-app.js';

// Footer (StatusBar): workspace button, git branch, diagnostics pill; it follows the Workbench and survives Início.

let session: AppSession;
test.beforeAll(async () => {
  session = await launchShellApp();
});
test.afterAll(async () => {
  await session?.close();
});

test.describe('Shell › footer', () => {
  test('Shows the workspace button, the branch and the diagnostics pill', async () => {
    const { page } = session;
    await expect(page.getByTestId('status-bar')).toBeVisible();
    await expect(page.getByTestId('context-switcher')).toContainText('acme-api');
    await expect(page.getByTestId('status-branch')).toHaveText('main');
    await expect(page.getByTestId('status-pill-sync')).toBeVisible();
  });

  test('The workspace button opens the picker, and Início lives in the header', async () => {
    const { page } = session;
    await page.getByTestId('context-switcher').click();
    await expect(page.getByTestId('command-palette')).toBeVisible();
    await expect(page.getByTestId('command-open-folder')).toBeVisible();
    await expect(page.getByTestId('command-manage-workspace')).toBeVisible();
    await expect(page.getByTestId('nav-home')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('command-palette')).toBeHidden();
  });

  test('The diagnostics pill opens its popover', async () => {
    const { page } = session;
    await page.getByTestId('status-pill-sync').click();
    await expect(page.getByTestId('status-pill-sync')).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('status-pill-sync')).toHaveAttribute('aria-expanded', 'false');
  });

  test('Going to Início keeps the footer, and picking the workspace again brings the branch back', async () => {
    const { page } = session;
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('workspaces-list')).toBeVisible();
    await expect(page.getByTestId('status-bar')).toBeVisible();
    await expect(page.getByTestId('nav-home')).toHaveAttribute('aria-current', 'page');
    await expect(page.getByTestId('context-switcher')).toContainText('Abrir workspace');

    await page.locator('[data-testid^="workspace-list-row-"]').first().click();
    await expect(page.getByTestId('status-branch')).toHaveText('main');
  });
});
