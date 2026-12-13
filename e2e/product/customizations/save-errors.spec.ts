import { test } from '@playwright/test';
import { chmodSync, existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect } from '../../fixtures/app.js';
import {
  activePage,
  launchCustomizationsApp,
  saveFromMenu,
  typeDraft,
  type CustomizationsApp,
} from '../../fixtures/customizations-app.js';

// Journey: saving a customization can fail. The page must say why (validation → on the line, before saving; io → a
// retryable toast), keep the unsaved edit, and recover once the cause is gone. Errors here are real: a taken name goes
// through the real service, the io failure is a workspace folder the app cannot write to.

let session: CustomizationsApp;

test.beforeAll(async () => {
  session = await launchCustomizationsApp();
});
test.afterAll(async () => {
  // Leave the temp dir deletable even if a test died while it was read-only.
  try {
    chmodSync(join(session.acmeData, 'skills'), 0o755);
  } catch {
    // never created
  }
  await session?.close();
});

async function startSkill(name: string, description: string): Promise<void> {
  const { page } = session;
  await page.getByTestId('control-panel-new').click();
  await page.getByTestId('control-panel-new-skill').click();
  await typeDraft(page, name, description);
}

test.describe('Customizations › save errors', () => {
  test('A skill name that is not a valid id is rejected with the reason and nothing is written', async () => {
    const { page, app, acmeData } = session;
    await startSkill('Not A Valid Name!', 'Has spaces and punctuation');
    await expect(activePage(page).getByTestId('page-status')).toHaveText('1 problema · linha 2');
    await expect(activePage(page).locator('.cm-lintRange-error')).toBeVisible();
    await expect(activePage(page).getByRole('button', { name: 'Criar skill' })).toBeDisabled();
    await saveFromMenu(app);
    expect(existsSync(join(acmeData, 'skills', 'Not A Valid Name!'))).toBe(false);
  });

  test('A name already taken by another skill is refused instead of overwriting it', async () => {
    const { page, app, acmeData } = session;
    await startSkill('deploy-checklist', 'A second skill with the same name');
    await saveFromMenu(app);

    const toast = page.getByTestId('toast').filter({ visible: true });
    await expect(toast).toHaveAttribute('data-variant', 'error');
    await expect(toast).not.toContainText('salvo');
    // The seeded skill keeps its own description on disk.
    const { readFileSync } = await import('node:fs');
    expect(readFileSync(join(acmeData, 'skills', 'deploy-checklist', 'SKILL.md'), 'utf8')).toContain(
      'description: Steps to ship acme-api',
    );
  });

  test('A workspace folder that cannot be written shows a retryable error, and Tentar de novo saves once it can', async () => {
    const { page, app, acmeData } = session;
    const skills = join(acmeData, 'skills');
    mkdirSync(skills, { recursive: true });
    chmodSync(skills, 0o555);

    await startSkill('write-tests', 'Write tests before code');
    await saveFromMenu(app);
    await expect(page.getByTestId('toast-action').filter({ visible: true })).toHaveText('Tentar de novo');
    expect(existsSync(join(skills, 'write-tests'))).toBe(false);

    chmodSync(skills, 0o755);
    await page.getByTestId('toast-action').filter({ visible: true }).click();
    await expect.poll(() => existsSync(join(skills, 'write-tests', 'SKILL.md'))).toBe(true);
    await expect(page.getByTestId('tree-row-local::urn:skill:write-tests')).toBeVisible();
  });
});
