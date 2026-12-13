import { test } from '@playwright/test';
import { expect, type AppSession } from '../../fixtures/app.js';
import { launchMultiRepoApp } from '../../fixtures/shell-app.js';

// Repo in focus in a multi-folder workspace: the footer chip and the Git view's selector show the same repo, picking
// one (popover row or selector) pins it, and opening a file from another folder does not move it.
// alpha is clean, beta is dirty and ahead, gamma is dirty.

let session: AppSession;
test.beforeAll(async () => {
  session = await launchMultiRepoApp();
});
test.afterAll(async () => {
  await session?.close();
});

test.describe('Shell › footer › multi-repo focus', () => {
  test('With nothing picked it focuses the first dirty repo and hints at the other', async () => {
    const { page } = session;
    await expect(page.getByTestId('status-git-repo')).toHaveText('beta');
    await expect(page.getByTestId('status-branch')).toHaveText('develop');
    await expect(page.getByTestId('status-git-ahead')).toHaveText('↑1');
    await expect(page.getByTestId('status-git-more')).toHaveText('+1 repo');
  });

  test('A popover row puts that repo in focus and opens the Git view on it', async () => {
    const { page } = session;
    await page.getByTestId('status-git').click();
    const rows = page.locator('[data-testid^="git-popover-row-"]');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute('data-testid', 'git-popover-row-beta');
    await expect(rows.nth(2)).toHaveAttribute('data-testid', 'git-popover-row-alpha');

    await page.getByTestId('git-popover-row-beta').hover();
    await expect(page.getByTestId('git-popover-row-beta').getByTestId('repo-sync')).toBeVisible();

    await page.getByTestId('git-popover-row-alpha').click();
    await expect(page.getByTestId('git-popover')).toBeHidden();
    await expect(page.getByTestId('git-repo-selector-name')).toHaveText('alpha');
    await expect(page.getByTestId('git-repo-selector-more')).toHaveText('+2');
    await expect(page.getByTestId('status-git-repo')).toHaveText('alpha');
    await expect(page.getByTestId('status-git-more')).toHaveText('+2 repos');
  });

  test('The selector switches the Git view and the chip together, and a file in front does not move the focus', async () => {
    const { page } = session;
    await page.getByTestId('git-repo-selector').click();
    await page.getByTestId('git-repo-option-gamma').click();
    await expect(page.getByTestId('git-repo-selector-name')).toHaveText('gamma');
    await expect(page.getByTestId('status-branch')).toHaveText('next');

    await page.getByTestId('git-change-changes-gamma.txt').click();
    await expect(page.getByTestId('status-git-repo')).toHaveText('gamma');

    await page.getByTestId('git-repo-selector').click();
    await page.getByTestId('git-repo-option-beta').click();
    await expect(page.getByTestId('git-change-changes-beta.txt')).toBeVisible();
    await expect(page.getByTestId('git-change-changes-gamma.txt')).toBeHidden();
    await expect(page.getByTestId('status-branch')).toHaveText('develop');
  });

  test('Going to Início hides the chip and picking the workspace again brings it back', async () => {
    const { page } = session;
    await page.getByTestId('nav-home').click();
    await expect(page.getByTestId('workspaces-list')).toBeVisible();
    await expect(page.getByTestId('status-git')).toBeHidden();

    await page.locator('[data-testid^="workspace-list-row-"]').first().click();
    await expect(page.getByTestId('status-git')).toBeVisible();
  });
});
