import { test } from '@playwright/test';
import { join } from 'node:path';
import { expect, type AppSession } from '../../fixtures/app.js';
import { activePage, launchCustomizationsApp, seedSkill } from '../../fixtures/customizations-app.js';

// Journey: open a workspace and read the Customizações panel — each type split by origin (Workspace, Global, De plugins),
// Global's items editable from here too — then narrow the list with the search box and clear it again.

let session: AppSession;

test.beforeAll(async () => {
  session = await launchCustomizationsApp();
});
test.afterAll(async () => {
  await session?.close();
});

/** Expands the app's plugin under Skills: its skills are listed only inside it. */
const openAirSkills = async (): Promise<void> => {
  const { page } = session;
  await page.getByTestId(/^tree-row-.*:urn:app-plugin:AIR:skill$/).click();
};

test.describe('Customizations › browse and search', () => {
  test('The workspace lists its own items, and Global’s beside them under their origin', async () => {
    const { page } = session;
    const panel = page.getByTestId('control-panel-customizations');

    await test.step('the header names the panel and counts every item', async () => {
      await expect(panel.getByText('Customizações', { exact: true })).toBeVisible();
      await expect(page.getByTestId('control-panel-count')).not.toHaveText('0');
    });

    await test.step('Workspace shows its instruction, skill and agent', async () => {
      await expect(page.getByTestId('workspace-instruction-row-acme-rules')).toBeVisible();
      await expect(page.getByTestId('tree-origin-skill-workspace')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:agent:api-architect')).toBeVisible();
    });

    await test.step('Global is listed beside it, under its own sub-header, with the instruction last', async () => {
      await expect(page.getByTestId('tree-origin-skill-global')).toBeVisible();
      await expect(page.getByTestId('tree-row-global::urn:skill:global-lint')).toBeVisible();
      await expect(page.getByTestId('tree-row-global::urn:skill:release-notes')).toBeVisible();
      await expect(page.getByTestId('tree-row-global::urn:agent:global-reviewer')).toBeVisible();
      await expect(page.getByTestId('personal-instruction-row')).toBeVisible();
      await expect(page.getByTestId('personal-instruction-row')).toHaveText(/global\.md/);
    });

    await test.step('a Global skill opens editable right here, its path saying it is Global', async () => {
      await page.getByTestId('tree-row-global::urn:skill:global-lint').getByText('global-lint', { exact: true }).click();
      await expect(page.getByTestId('workbench-tab-entity:personal:urn:skill:global-lint')).toBeVisible();
      await expect(activePage(page).getByText('Global', { exact: true })).toBeVisible();
      await expect(page.getByTestId('body-editor')).toBeVisible();
    });
  });

  test('Search narrows by name or description, reports "N de M", and clears', async () => {
    const { page } = session;
    const search = page.getByTestId('control-panel-search');
    const shown = page.getByTestId('control-panel-shown');
    const total = page.getByTestId('control-panel-count');
    const totalBefore = Number(await total.innerText());

    await test.step('by name', async () => {
      await search.fill('deploy');
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:agent:api-architect')).toBeHidden();
      await expect(shown).toHaveText(`1 de ${totalBefore}`);
    });

    await test.step('by description, reaching into Global', async () => {
      await search.fill('release notes');
      await expect(page.getByTestId('tree-row-global::urn:skill:release-notes')).toBeVisible();
      await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeHidden();
    });

    await test.step('no match shows the empty state naming the query', async () => {
      await search.fill('zzz-nothing');
      await expect(page.getByTestId('control-panel-empty')).toContainText('zzz-nothing');
      await expect(shown).toHaveText(`0 de ${totalBefore}`);
    });

    await test.step('the clear button in the box restores the full list', async () => {
      await page.getByTestId('control-panel-search-clear').click();
      await expect(search).toHaveValue('');
      await expect(page.getByTestId('control-panel-empty')).toHaveCount(0);
      await expect(shown).toHaveCount(0);
      await expect(total).toHaveText(String(totalBefore));
    });

    await test.step('"Limpar filtros" in the empty state does the same', async () => {
      await search.fill('zzz-nothing');
      await page.getByTestId('control-panel-clear').click();
      await expect(search).toHaveValue('');
      await expect(page.getByTestId('control-panel-clear')).toHaveCount(0);
    });
  });

  test('"com erro" chip narrows the tree, its channel row narrows it further, and clicking it again restores it', async () => {
    const { page } = session;
    const problems = page.getByTestId('chip-error');
    const shown = page.getByTestId('control-panel-shown');
    const totalBefore = Number(await page.getByTestId('control-panel-count').innerText());
    // The seed writes files straight to disk, never synced to Claude: those rows carry "Erro no Claude".
    await expect(problems).toHaveText(/^[1-9]\d* com erro$/);
    const failing = Number((await problems.innerText()).replace(/\D+/g, ''));

    await problems.click();
    await expect(problems).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('tree-row-local::urn:skill:deploy-checklist')).toBeVisible();
    await expect(shown).toHaveText(`${failing} de ${totalBefore}`);
    // Every listed row says what is wrong (the file tree's rows and chevron spacers are not customizations).
    const rows = page.getByTestId('control-panel-customizations').locator('[data-testid^="tree-row-"]:not([data-testid="tree-row-chevron-spacer"])');
    for (const row of await rows.all()) await expect(row.getByTestId('channel-warning')).toBeVisible();

    // Every failure in the seed is on Claude (Cursor is off), so its channel chip lists them all.
    await expect(page.getByTestId('chip-channel-all')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('chip-channel-claude')).toHaveText(`Claude ${failing}`);
    await page.getByTestId('chip-channel-claude').click();
    await expect(shown).toHaveText(`${failing} de ${totalBefore}`);
    await expect(page.getByTestId('chip-channel-cursor')).toBeDisabled();

    await problems.click();
    await expect(problems).toHaveAttribute('aria-pressed', 'false');
    await expect(shown).toHaveCount(0);
    await expect(page.getByTestId('control-panel-count')).toHaveText(String(totalBefore));
  });

  test('AIR, the app’s own plugin, sits under De plugins and its commit opens read-only beside the user’s own', async () => {
    const { page } = session;
    seedSkill(join(session.home, '.air-ide'), 'commit', 'My own commit skill', 'personal');
    await expect(page.getByTestId('tree-row-global::urn:skill:commit')).toBeVisible();

    await test.step('AIR expands under De plugins', async () => {
      await openAirSkills();
      await expect(page.getByTestId('tree-row-global::urn:skill:air:commit')).toBeVisible();
    });

    await test.step('its commit opens read-only, saying it ships with the app', async () => {
      await page.getByTestId('tree-row-global::urn:skill:air:commit').click();
      await expect(page.getByTestId(/^workbench-tab-entity:plugin:.*:urn:skill:air:commit$/)).toHaveAttribute('data-active', 'true');
      await expect(activePage(page).getByText('Somente leitura')).toBeVisible();
      await expect(activePage(page).getByText('Plugin AIR')).toBeVisible();
      await expect(activePage(page).getByRole('button', { name: 'Salvar' })).toHaveCount(0);
    });

    await test.step('the user’s commit skill opens editable in another tab', async () => {
      await page.getByTestId('tree-row-global::urn:skill:commit').click();
      await expect(page.getByTestId('workbench-tab-entity:personal:urn:skill:commit')).toHaveAttribute('data-active', 'true');
      await expect(page.getByTestId(/^workbench-tab-entity:plugin:.*:urn:skill:air:commit$/)).toBeVisible();
      await expect(activePage(page).getByText('Somente leitura')).toHaveCount(0);
      await expect(activePage(page).getByRole('button', { name: 'Salvar' })).toBeVisible();
    });
  });

  test('At Início, AIR is listed under De plugins', async () => {
    const { page } = session;
    await page.getByTestId('nav-home').click();
    // The panel rows of Início have their own keys: a `local` origin.
    await expect(page.getByTestId('tree-row-local::urn:app-plugin:AIR:skill')).toBeVisible();
    await page.getByTestId('tree-row-local::urn:app-plugin:AIR:skill').click();
    await expect(page.getByTestId('tree-row-local::urn:skill:air:instructions')).toBeVisible();
  });
});
