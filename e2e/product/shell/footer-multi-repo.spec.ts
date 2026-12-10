import { test } from '@playwright/test';
import { expect, type AppSession } from '../../fixtures/app.js';
import { launchMultiRepoApp } from '../../fixtures/shell-app.js';

// Footer git chip in a multi-folder workspace: it shows the repo in focus, the popover lists every repo (dirty first)
// and a row opens the Git view on that repo. alpha is clean, beta is dirty and ahead, gamma is dirty.

let session: AppSession;
test.beforeAll(async () => {
  session = await launchMultiRepoApp();
});
test.afterAll(async () => {
  await session?.close();
});

test.describe('Shell › footer › multi-repo git chip', () => {
  test('With no file in front it shows the first dirty repo and hints at the other', async () => {
    const { page } = session;
    await expect(page.getByTestId('status-branch')).toHaveText('develop');
    await expect(page.getByTestId('status-git-ahead')).toHaveText('↑1');
    await expect(page.getByTestId('status-git-more')).toHaveText('+1 repo');
  });

  test('The popover lists every repo, dirty first, and a clean repo opens expanded in the Git view', async () => {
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
    await expect(page.getByTestId('folder-git-alpha-header')).toHaveAttribute('aria-expanded', 'true');
  });

  test("The chip follows the repo of the file in front", async () => {
    const { page } = session;
    await page.getByTestId('git-change-changes-gamma.txt').click();
    await expect(page.getByTestId('status-branch')).toHaveText('next');
    await page.getByTestId('git-change-changes-beta.txt').click();
    await expect(page.getByTestId('status-branch')).toHaveText('develop');
  });

  test('Going to Início hides the chip and picking the workspace again brings it back', async () => {
    const { page } = session;
    await page.getByTestId('context-switcher').click();
    await page.getByTestId('context-switcher-home').click();
    await expect(page.getByTestId('workspaces-list')).toBeVisible();
    await expect(page.getByTestId('status-git')).toBeHidden();

    await page.locator('[data-testid^="workspace-list-row-"]').first().click();
    await expect(page.getByTestId('status-git')).toBeVisible();
  });
});
