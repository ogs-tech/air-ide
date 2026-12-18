import { test } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '../../fixtures/app.js';
import {
  activePage,
  launchCustomizationsApp,
  saveFromMenu,
  seedGitRepo,
  seedSkill,
  setKey,
  type CustomizationsApp,
} from '../../fixtures/customizations-app.js';

// Journey: the list and the Workbench agree. A plugin's skill and the user's own of one name are two tabs, each row
// highlighted while its tab is on screen; a plugin skill is copied to edit; turning an item off in the list moves an
// open page without losing what was typed; a file changed on disk reaches an open page; and the instructions for an
// item are added, saved and deleted together with their line in the instruction.

let session: CustomizationsApp;

test.beforeAll(async () => {
  session = await launchCustomizationsApp({
    seed: (home) => {
      // The plugin's `greet` and the user's own `greet` share a name on purpose.
      seedSkill(join(home, '.air-ide'), 'greet', 'My own greeting', 'personal');
      seedGitRepo(join(home, 'repos', 'demo-plugin'), {
        '.claude-plugin/plugin.json': JSON.stringify({ name: 'demo-plugin', version: '1.2.0', description: 'A demo plugin' }),
        'skills/greet/SKILL.md': '---\nname: greet\ndescription: Say hello\n---\n\nSay hello.\n',
      });
    },
  });
});
test.afterAll(async () => {
  await session?.close();
});

const ownTab = 'workbench-tab-entity:personal:urn:skill:greet';
const pluginTab = /^workbench-tab-entity:plugin:demo-plugin.*:urn:skill:greet$/;

test.describe.configure({ mode: 'serial' });

/** Nothing watches the disk: the list re-reads when something changes it, so toggle an unrelated item to make it. */
const refreshList = async (page: CustomizationsApp['page']): Promise<void> => {
  const other = page.getByTestId('tree-row-global::urn:agent:global-reviewer');
  for (const label of ['Desativar', 'Ativar']) {
    await other.click({ button: 'right' });
    await page.getByRole('menuitem', { name: label }).click();
  }
};

test.describe('Customizations › origin and workbench', () => {
  test('An own skill and a plugin’s of the same name are two tabs, and the highlight follows the tab on screen', async () => {
    const { page, home } = session;
    await test.step('import the plugin and open its row', async () => {
      await page.getByTestId('control-panel-new').click();
      await page.getByTestId('control-panel-new-plugin').click();
      await page.getByTestId('plugin-url-input').locator('input').fill(`file://${join(home, 'repos', 'demo-plugin')}`);
      await page.getByTestId('plugin-import-btn').click();
      await expect(page.getByTestId('plugin-import-dialog')).toBeHidden({ timeout: 30_000 });
      await page.locator('[data-testid$=":urn:plugin:demo-plugin:skill"]').click();
    });

    const own = page.getByTestId('tree-row-global::urn:skill:greet');
    const shipped = page.locator('[data-testid^="tree-row-"][data-testid$=":urn:skill:greet"]').filter({ hasNot: own });
    await test.step('the plugin’s skill opens read-only', async () => {
      await shipped.last().click();
      await expect(page.getByTestId(pluginTab)).toHaveAttribute('data-active', 'true');
      await expect(activePage(page).getByText('Somente leitura')).toBeVisible();
      await expect(activePage(page).getByRole('button', { name: 'Salvar' })).toHaveCount(0);
    });

    await test.step('the own skill opens in a second tab; the mark moves with the tab', async () => {
      await own.click();
      await expect(page.getByTestId(ownTab)).toHaveAttribute('data-active', 'true');
      await expect(page.getByTestId(pluginTab)).toBeVisible();
      await expect(own).toHaveAttribute('aria-current', 'true');
      await page.getByTestId(pluginTab).click();
      await expect(own).not.toHaveAttribute('aria-current', 'true');
      await expect(shipped.last()).toHaveAttribute('aria-current', 'true');
    });
  });

  test('Copiar para editar makes a Global copy beside the own one and opens it editable', async () => {
    const { page, globalData } = session;
    const shipped = page.locator('[data-testid^="tree-row-"][data-testid$=":urn:skill:greet"]').filter({ hasNot: page.getByTestId('tree-row-global::urn:skill:greet') });
    await shipped.last().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Copiar para editar' }).click();

    // The name is taken by the own skill, so the copy gets a suffix.
    await expect(page.getByTestId('tree-row-global::urn:skill:greet-copia')).toBeVisible();
    await expect(page.getByTestId('workbench-tab-entity:personal:urn:skill:greet-copia')).toHaveAttribute('data-active', 'true');
    await expect(activePage(page).getByRole('button', { name: 'Salvar' })).toBeVisible();
    expect(existsSync(join(globalData, 'skills', 'greet-copia', 'SKILL.md'))).toBe(true);
  });

  test('Turning an item off in the list moves the open page’s Ativa switch and keeps unsaved text', async () => {
    const { page, globalData } = session;
    const row = page.getByTestId('tree-row-global::urn:skill:global-lint');
    await row.getByText('global-lint', { exact: true }).click();
    await setKey(page, 'description', 'Typed before the toggle');
    await expect(page.getByTestId('workbench-tab-dirty-entity:personal:urn:skill:global-lint')).toBeVisible();

    await row.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Desativar' }).click();
    await expect(row).toHaveAttribute('aria-label', 'global-lint, desativado');
    await expect(activePage(page).getByRole('switch', { name: /Ativa/ })).not.toBeChecked();
    await expect(activePage(page).locator('.cm-content')).toContainText('Typed before the toggle');

    await saveFromMenu(session.app);
    const file = join(globalData, 'skills', 'global-lint', 'SKILL.md');
    await expect.poll(() => readFileSync(file, 'utf8')).toContain('Typed before the toggle');
    expect(readFileSync(file, 'utf8')).toContain('enabled: false');
    // The save did not undo what the list did.
    await expect(row).toHaveAttribute('aria-label', 'global-lint, desativado');
  });

  test('A file changed on disk reaches the open page; with unsaved text it asks first', async () => {
    const { page, globalData } = session;
    const file = join(globalData, 'skills', 'release-notes', 'SKILL.md');
    await page.getByTestId('tree-row-global::urn:skill:release-notes').getByText('release-notes', { exact: true }).click();
    await expect(activePage(page).locator('.cm-content')).toContainText('Instructions for release-notes.');

    await test.step('a clean page reloads', async () => {
      writeFileSync(file, readFileSync(file, 'utf8').replace('Instructions for release-notes.', 'Changed on disk.'));
      await refreshList(page);
      await expect(activePage(page).locator('.cm-content')).toContainText('Changed on disk.', { timeout: 15_000 });
      await expect(activePage(page).getByText('O arquivo mudou no disco')).toHaveCount(0);
    });

    await test.step('with unsaved text it says so and offers Recarregar / Manter o meu', async () => {
      await setKey(page, 'description', 'Mine, unsaved');
      writeFileSync(file, readFileSync(file, 'utf8').replace('Changed on disk.', 'Changed again.'));
      await refreshList(page);
      await expect(activePage(page).getByText('O arquivo mudou no disco')).toBeVisible({ timeout: 15_000 });
      await expect(activePage(page).locator('.cm-content')).toContainText('Mine, unsaved');
      await activePage(page).getByRole('button', { name: 'Recarregar' }).click();
      await expect(activePage(page).locator('.cm-content')).toContainText('Changed again.');
    });
  });

  test('Instructions for an item are added, saved and deleted together with their line', async () => {
    const { page, acmeData } = session;
    const instruction = join(acmeData, 'instructions', 'instructions.md');
    const guide = join(acmeData, 'instructions', 'global-lint.md');
    const row = page.getByTestId('tree-row-global::urn:skill:global-lint');

    await test.step('Adicionar instruções asks where, then opens a draft part', async () => {
      await row.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Adicionar instruções' }).click();
      await page.getByRole('button', { name: 'Neste workspace' }).click();
      await expect(page.getByTestId(/^workbench-tab-part:workspace:global-lint$/)).toHaveAttribute('data-active', 'true');
      await expect(activePage(page).getByTestId('page-status')).toHaveText('Ainda não salvo');
      expect(existsSync(guide)).toBe(false);
    });

    await test.step('saving writes the part and one line in the instruction; the row says instruções', async () => {
      await activePage(page).getByRole('button', { name: 'Salvar' }).click();
      // The part is written first, the line right after it.
      await expect.poll(() => existsSync(guide)).toBe(true);
      await expect.poll(() => readFileSync(instruction, 'utf8')).toContain('Ao usar global-lint, leia [global-lint](');
      await expect(row.getByRole('button', { name: 'instruções' })).toBeVisible();
      await row.click({ button: 'right' });
      await expect(page.getByRole('menuitem', { name: 'Abrir instruções' })).toBeVisible();
      await page.keyboard.press('Escape');
    });

    await test.step('deleting the part takes the line with it', async () => {
      await page.getByTestId('explorer-rail');
      const part = page.getByTestId('instruction-part-row-workspace:global-lint');
      if (!(await part.isVisible())) await page.getByTestId('workspace-instruction-row-acme-rules').getByRole('button', { name: 'Expandir partes' }).click();
      await part.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Excluir' }).click();
      await expect.poll(() => existsSync(guide), { timeout: 15_000 }).toBe(false);
      expect(readFileSync(instruction, 'utf8')).not.toContain('Ao usar global-lint');
      await expect(row.getByRole('button', { name: 'instruções' })).toHaveCount(0);
    });
  });
});
