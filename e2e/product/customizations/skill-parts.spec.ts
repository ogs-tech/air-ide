import { test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, writeFile } from '../../fixtures/app.js';
import {
  activePage,
  launchCustomizationsApp,
  saveFromMenu,
  type CustomizationsApp,
} from '../../fixtures/customizations-app.js';

// A skill's parts, and a link to a skill: listed, linked from an instruction, extracted, and kept through a rename.

const SKILL = `---
name: revisar-pr
description: Reviews a pull request
type: skill
scopes: [workspace]
scopeId: acme
version: 1.0.0
createdAt: 2026-01-01T00:00:00.000Z
updatedAt: 2026-01-01T00:00:00.000Z
---

# Revisar PR

## Checklist
Ler o diff duas vezes.
`;

let session: CustomizationsApp;

const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const skillDir = (name: string): string => join(session.acmeData, 'skills', name);
const claudeMd = (): string => read(join(session.acmeRoot, '.claude', 'CLAUDE.md'));
const line = (text: string) => activePage(session.page).locator('.cm-line').filter({ hasText: text });

test.describe('Customizations › skill parts and links', () => {
  test.beforeEach(async () => {
    session = await launchCustomizationsApp({
      seed: (home) => {
        const data = join(home, 'Projects', 'acme-api', '.air-ide');
        writeFile(join(data, 'instructions', 'instructions.md'), '# acme-api\n\nAPI de pedidos.\n');
        writeFile(join(data, 'skills', 'revisar-pr', 'SKILL.md'), SKILL);
        writeFile(join(data, 'skills', 'revisar-pr', 'scripts', 'diff.sh'), 'git diff\n');
      },
    });
  });

  test.afterEach(async () => {
    await session?.close();
  });

  test('link a skill from an instruction, extract a part and rename the skill', async () => {
    const { page, app } = session;

    await page.getByTestId('workspace-instruction-row-acme-rules').click();
    await line('API de pedidos.').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Read revisar');
    await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('revisar-pr');
    // CodeMirror ignores Enter for 75 ms after the list opens.
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await saveFromMenu(app);
    await expect.poll(claudeMd).toContain('Read [revisar-pr](.air-ide/skills/revisar-pr/SKILL.md)');

    await page.getByTestId('control-panel-customizations').getByText('revisar-pr', { exact: true }).click();
    await line('## Checklist').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+End');
    await page.getByRole('button', { name: 'Extrair parte' }).click();
    await expect(line('Read [checklist]')).toBeVisible();
    await saveFromMenu(app);
    await expect.poll(() => read(join(skillDir('revisar-pr'), 'references', 'checklist.md'))).toContain('duas vezes');
    await expect(page.getByTestId('instruction-part-row-workspace:skill/revisar-pr:references/checklist')).toBeVisible();

    await line('name: revisar-pr').click();
    await page.keyboard.press('End');
    await page.keyboard.type('-rigoroso');
    await saveFromMenu(app);
    await expect(page.getByRole('dialog')).toContainText('1 texto aponta para revisar-pr.');
    await page.getByRole('button', { name: 'Renomear e atualizar links' }).click();
    await expect.poll(claudeMd).toContain('.air-ide/skills/revisar-pr-rigoroso/SKILL.md');
    expect(read(join(skillDir('revisar-pr-rigoroso'), 'references', 'checklist.md'))).toContain('duas vezes');
    expect(read(join(skillDir('revisar-pr-rigoroso'), 'scripts', 'diff.sh'))).toContain('git diff');
    expect(existsSync(skillDir('revisar-pr'))).toBe(false);
  });
});
