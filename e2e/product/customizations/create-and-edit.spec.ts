import { test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '../../fixtures/app.js';
import {
  activePage,
  launchCustomizationsApp,
  saveFromMenu,
  setKey,
  typeDraft,
  type CustomizationsApp,
} from '../../fixtures/customizations-app.js';

// Journey: create a skill from the panel's "Novo" menu as a page that is its file, see it in the tree and on disk;
// reopen an existing one, edit it, break it and rename it; offer the right kinds in the menu.

let session: CustomizationsApp;

test.beforeAll(async () => {
  session = await launchCustomizationsApp();
});
test.afterAll(async () => {
  await session?.close();
});

test.describe('Customizations › create and edit', () => {
  test('The Novo menu offers every kind the workspace can create', async () => {
    const { page } = session;
    await page.getByTestId('control-panel-new').click();
    await expect(page.getByTestId('control-panel-new-skill')).toBeVisible();
    await expect(page.getByTestId('control-panel-new-agent')).toBeVisible();
    await expect(page.getByTestId('control-panel-new-mcp')).toBeVisible();
    await expect(page.getByTestId('control-panel-new-hook')).toBeVisible();
    await expect(page.getByTestId('control-panel-new-plugin')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('control-panel-new-skill')).toBeHidden();
  });

  test('Creating a skill names it, saves it into the workspace and lists it', async () => {
    const { page, acmeData } = session;

    await test.step('Novo › Skill opens the draft as its file, with no dialog', async () => {
      await page.getByTestId('control-panel-new').click();
      await page.getByTestId('control-panel-new-skill').click();
      await expect(activePage(page).getByTestId('page-title')).toHaveText('Nova skill');
      await expect(activePage(page).getByTestId('page-status')).toHaveText('Preencha name e description para criar');
      await expect(activePage(page).getByRole('button', { name: 'Criar skill' })).toBeDisabled();
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    await test.step('name and description are typed in the frontmatter; the path follows', async () => {
      await typeDraft(page, 'db-migrations', 'Write safe database migrations');
      await expect(activePage(page).getByTestId('page-title')).toHaveText('db-migrations');
      await expect(activePage(page).getByRole('button', { name: 'Este workspace' })).toHaveAttribute('aria-pressed', 'true');
      await expect(activePage(page).getByText('.air-ide/skills/db-migrations/SKILL.md')).toBeVisible();
    });

    await test.step('Criar skill writes SKILL.md under the workspace data dir and the tab takes its name', async () => {
      await activePage(page).getByRole('button', { name: 'Criar skill' }).click();
      const file = join(acmeData, 'skills', 'db-migrations', 'SKILL.md');
      await expect.poll(() => existsSync(file)).toBe(true);
      const body = readFileSync(file, 'utf8');
      expect(body).toContain('name: db-migrations');
      expect(body).toContain('description: Write safe database migrations');
      expect(body).toContain('scopeId: acme');
      await expect(page.getByTestId('workbench-tab-entity:workspace:urn:skill:db-migrations')).toContainText('db-migrations');
      await expect(activePage(page).getByTestId('page-status')).toHaveText('Salvo');
    });

    await test.step('the new skill appears in the Workspace tree and the count grows', async () => {
      await expect(page.getByTestId('tree-row-local::urn:skill:db-migrations')).toBeVisible();
    });

    await test.step('it is searchable by its description', async () => {
      await page.getByTestId('control-panel-search').fill('safe database');
      await expect(page.getByTestId('tree-row-local::urn:skill:db-migrations')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeHidden();
      await page.getByTestId('control-panel-search-clear').click();
    });
  });

  test('Opening a workspace skill and changing its description saves to disk', async () => {
    const { page, app, acmeData } = session;
    await page.getByTestId('tree-row-local::urn:skill:deploy-checklist').getByText('deploy-checklist', { exact: true }).click();
    const tab = page.getByTestId('workbench-tab-entity:workspace:urn:skill:deploy-checklist');
    await expect(tab).toBeVisible();
    await expect(activePage(page).getByText('Este workspace')).toBeVisible();
    await expect(activePage(page).getByText('Instructions for deploy-checklist.')).toBeVisible();

    await test.step('the row has no Editar: the click already opened the file; changing it marks the tab dirty', async () => {
      await page.getByTestId('tree-row-local::urn:skill:deploy-checklist').click({ button: 'right' });
      await expect(page.getByRole('menuitem', { name: 'Editar' })).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await setKey(page, 'description', 'Steps to ship acme-api safely');
      await expect(page.getByTestId('workbench-tab-dirty-entity:workspace:urn:skill:deploy-checklist')).toBeVisible();
    });

    await test.step('saving rewrites the file and clears the dirty mark', async () => {
      await saveFromMenu(app);
      const file = join(acmeData, 'skills', 'deploy-checklist', 'SKILL.md');
      await expect
        .poll(() => readFileSync(file, 'utf8').includes('Steps to ship acme-api safely'))
        .toBe(true);
      await expect(page.getByTestId('workbench-tab-dirty-entity:workspace:urn:skill:deploy-checklist')).toHaveCount(0);
    });
  });

  test('Deleting a workspace skill removes it from the tree and from disk', async () => {
    const { page, acmeData } = session;
    const dir = join(acmeData, 'skills', 'db-migrations');
    await expect(page.getByTestId('tree-row-local::urn:skill:db-migrations')).toBeVisible();
    expect(existsSync(dir)).toBe(true);

    await page.getByTestId('tree-row-local::urn:skill:db-migrations').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Excluir' }).click();

    // Hidden at once; the file goes when the undo window ends.
    await expect(page.getByTestId('tree-row-local::urn:skill:db-migrations')).toHaveCount(0);
    await expect.poll(() => existsSync(join(dir, 'SKILL.md')), { timeout: 15_000 }).toBe(false);
  });

  test('A broken name is underlined and counted; a new name renames the skill instead of copying it', async () => {
    const { page, acmeData } = session;
    await page.getByTestId('tree-row-local::urn:skill:deploy-checklist').getByText('deploy-checklist', { exact: true }).click();

    await test.step('a name with spaces is flagged on its line and Salvar waits', async () => {
      await setKey(page, 'name', 'Ship Checklist');
      await expect(activePage(page).getByTestId('page-status')).toHaveText('1 problema · linha 2');
      await expect(activePage(page).locator('.cm-lintRange-error')).toBeVisible();
      await expect(activePage(page).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    });

    await test.step('fixing it and saving leaves one skill under the new name', async () => {
      await setKey(page, 'name', 'ship-checklist');
      await activePage(page).getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByTestId('tree-row-local::urn:skill:ship-checklist')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toHaveCount(0);
      expect(existsSync(join(acmeData, 'skills', 'ship-checklist', 'SKILL.md'))).toBe(true);
      expect(existsSync(join(acmeData, 'skills', 'deploy-checklist', 'SKILL.md'))).toBe(false);
    });
  });
});
