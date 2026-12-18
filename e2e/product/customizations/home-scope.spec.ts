import { test } from '@playwright/test';
import { expect } from '../../fixtures/app.js';
import { activePage, launchCustomizationsApp, type CustomizationsApp } from '../../fixtures/customizations-app.js';

// Journey: Global's items sit under their own origin inside a workspace and are the main list at Início — and the panel follows
// the scope switch both ways (Início ↔ workspace) without leaking one scope's rows into the other.

let session: CustomizationsApp;

test.beforeAll(async () => {
  session = await launchCustomizationsApp();
});
test.afterAll(async () => {
  await session?.close();
});

test.describe('Customizations › scope switch', () => {
  test('Início shows Global as editable, with no Workspace origin; coming back restores the workspace', async () => {
    const { page } = session;

    await test.step('inside the workspace, Workspace and Global are both listed, each under its origin', async () => {
      await expect(page.getByTestId('tree-origin-skill-workspace')).toBeVisible();
      await expect(page.getByTestId('tree-origin-skill-global')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
      await expect(page.getByTestId('tree-row-global::urn:skill:global-lint')).toBeVisible();
    });

    await test.step('going to Início drops the workspace rows and lists Global as the main list', async () => {
      await page.getByTestId('nav-home').click();
      await expect(page.getByTestId('tree-row-local::urn:skill:global-lint')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:release-notes')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:agent:global-reviewer')).toBeVisible();
      await expect(page.getByTestId('personal-instruction-row')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toHaveCount(0);
      await expect(page.getByTestId('tree-origin-skill-workspace')).toHaveCount(0);
    });

    await test.step('a Global skill opens editable at Início, its path saying it is Global', async () => {
      await page.getByTestId('tree-row-local::urn:skill:global-lint').getByText('global-lint', { exact: true }).click();
      await expect(page.getByTestId('workbench-tab-entity:personal:urn:skill:global-lint')).toBeVisible();
      await expect(activePage(page).getByText('Global', { exact: true })).toBeVisible();
      await expect(activePage(page).getByRole('button', { name: 'Este workspace' })).toHaveCount(0);
    });

    await test.step('search at Início finds Global items by description', async () => {
      await page.getByTestId('control-panel-search').fill('changelog-nothing');
      await expect(page.getByTestId('control-panel-empty')).toBeVisible();
      await page.getByTestId('control-panel-search').fill('release');
      await expect(page.getByTestId('tree-row-local::urn:skill:release-notes')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:global-lint')).toBeHidden();
      await page.getByTestId('control-panel-search-clear').click();
    });

    await test.step('back in the workspace the search box is reset and its own rows return', async () => {
      await page.locator('[data-testid^="workspace-list-row-"]').first().click();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
      await expect(page.getByTestId('control-panel-search')).toHaveValue('');
      await expect(page.getByTestId('tree-row-local::urn:skill:global-lint')).toHaveCount(0); // here Global's rows carry their own origin
    });
  });

  test('switching scope turns the active chip off', async () => {
    const { page } = session;
    await page.getByTestId('chip-error').click();
    await expect(page.getByTestId('chip-error')).toHaveAttribute('aria-pressed', 'true');

    await page.getByTestId('nav-home').click();
    const pressed = page.locator('[data-testid^="chip-"][aria-pressed="true"]');
    await expect(page.getByTestId('control-panel-shown')).toHaveCount(0);
    await expect(pressed).toHaveCount(0);

    await page.locator('[data-testid^="workspace-list-row-"]').first().click();
    await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
    await expect(pressed).toHaveCount(0);
    await expect(page.getByTestId('chip-error')).toHaveAttribute('aria-pressed', 'false');
  });
});
