import { test } from '@playwright/test';
import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, launchApp, seedGitWorkspace, seedWorkspaceRegistry, writeFile, type AppSession } from '../../fixtures/app.js';
import {
  activePage,
  launchCustomizationsApp,
  saveFromMenu,
  type CustomizationsApp,
} from '../../fixtures/customizations-app.js';

// Journeys over instruction parts: split an instruction, reuse a Global part, rename, delete and repair a link, and
// open a workspace saved in the old layout.

const INSTRUCTION = `# acme-api

API de pedidos em Node 22.

## Testes
Vitest, um arquivo por serviço.
Nada de mock de banco.

## Deploy
Sempre pela pipeline.
`;

const PART_LINK = (name: string): string => `[${name}](.air-ide/instructions/${name}.md)`;

let session: CustomizationsApp;

async function launchWith(acme: string, parts: Record<string, string> = {}, global: Record<string, string> = {}): Promise<void> {
  session = await launchCustomizationsApp({
    seed: (home) => {
      const dir = join(home, 'Projects', 'acme-api', '.air-ide', 'instructions');
      writeFile(join(dir, 'instructions.md'), acme);
      for (const [name, body] of Object.entries(parts)) writeFile(join(dir, `${name}.md`), body);
      for (const [name, body] of Object.entries(global)) {
        writeFile(join(home, '.air-ide', 'instructions', `${name}.md`), body);
      }
    },
  });
}

const read = (path: string): string => (existsSync(path) ? readFileSync(path, 'utf8') : '');
const acmeFile = (name: string): string => join(session.acmeData, 'instructions', `${name}.md`);
const claudeMd = (): string => read(join(session.acmeRoot, '.claude', 'CLAUDE.md'));

async function openInstruction(): Promise<void> {
  await session.page.getByTestId('workspace-instruction-row-acme-rules').click();
  await expect(activePage(session.page).locator('.cm-content')).toBeVisible();
}

const line = (text: string) => activePage(session.page).locator('.cm-line').filter({ hasText: text });

async function partMenu(id: string, action: 'Renomear' | 'Excluir'): Promise<void> {
  const { page } = session;
  await page.getByTestId(`instruction-part-row-${id}`).hover();
  await page.getByTestId(`row-actions-instruction-part-row-${id}-btn`).click();
  await page.getByRole('menuitem', { name: action }).click();
}

test.describe('Customizations › instruction parts', () => {
  test.afterEach(async () => {
    await session?.close();
  });

  test('split a long instruction into a part', async () => {
    await launchWith(INSTRUCTION);
    const { page, app } = session;
    await openInstruction();

    await line('## Testes').click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+ArrowDown');
    await page.keyboard.press('Shift+End');
    await expect(page.getByRole('textbox', { name: 'Nome da parte' })).toHaveValue('testes');
    await page.getByRole('button', { name: 'Extrair parte' }).click();
    await expect(line('Read [testes]')).toBeVisible();
    expect(existsSync(acmeFile('testes')), 'nothing is written before saving').toBe(false);

    await saveFromMenu(app);
    await expect.poll(() => read(acmeFile('testes'))).toContain('Nada de mock de banco.');
    await expect.poll(claudeMd).toContain(`Read ${PART_LINK('testes')}`);
    await expect(page.getByTestId('instruction-part-row-workspace:testes')).toBeVisible();
  });

  test('reuse a Global part in a workspace', async () => {
    await launchWith(INSTRUCTION, {}, { commits: '# Commits\n\nUma linha no imperativo.\n' });
    const { page, app } = session;
    await openInstruction();

    await line('Sempre pela pipeline.').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Read com');
    const list = page.locator('.cm-tooltip-autocomplete');
    await expect(list).toContainText('commits');
    // CodeMirror ignores Enter for 75 ms after the list opens, so nobody accepts a suggestion unseen.
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await expect(line('Read [commits]')).toBeVisible();
    await saveFromMenu(app);
    await expect.poll(claudeMd).toContain('Read [commits](~/.air-ide/instructions/commits.md)');

    await page.getByTestId('nav-home').click();
    await expect(
      page.getByTestId('instruction-part-row-personal:commits').getByRole('img', { name: 'Usada em 1 outra instrução' }),
    ).toBeVisible();
  });

  test('rename a used part and update its links', async () => {
    await launchWith(`# acme-api\n\nRead ${PART_LINK('padroes')}\n`, { padroes: '# Padrões\n\nNomes em inglês.\n' });
    const { page } = session;

    await partMenu('workspace:padroes', 'Renomear');
    const field = page.getByRole('textbox', { name: 'Novo nome da parte' });
    await expect(field).toBeFocused();
    await field.fill('estilo');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toContainText('1 instrução aponta para padroes.md.');
    await page.getByRole('button', { name: 'Renomear e atualizar links' }).click();

    await expect.poll(() => read(acmeFile('estilo'))).toContain('Nomes em inglês.');
    expect(existsSync(acmeFile('padroes'))).toBe(false);
    await expect.poll(claudeMd).toContain(`Read ${PART_LINK('estilo')}`);
    await expect(page.getByText('Parte renomeada, 1 link atualizado')).toBeVisible();
    await expect(page.getByTestId('instruction-part-row-workspace:estilo')).toBeVisible();
  });

  test('delete a used part, see the red link, recreate it', async () => {
    await launchWith(`# acme-api\n\nRead ${PART_LINK('testes')}\n`, { testes: '# Testes\n\nVitest.\n' });
    const { page } = session;

    await partMenu('workspace:testes', 'Excluir');
    await expect(page.getByTestId('instruction-part-row-workspace:testes')).toHaveCount(0);
    // The delete runs when the undo window ends.
    await expect.poll(() => existsSync(acmeFile('testes')), { timeout: 15_000 }).toBe(false);
    await expect(page.getByTestId('workspace-instruction-row-acme-rules')).toContainText('1 referência');

    await openInstruction();
    const broken = activePage(page).locator('.cm-instruction-broken');
    await expect(broken).toHaveText('testes');
    await broken.hover();
    await page.getByRole('button', { name: 'Criar parte' }).click();
    await expect.poll(() => existsSync(acmeFile('testes'))).toBe(true);
    await expect(page.getByTestId('workbench-tab-part:workspace:testes')).toBeVisible();
    await expect(page.getByTestId('instruction-part-row-workspace:testes')).toBeVisible();
  });
});

test.describe('Customizations › instruction layout migration', () => {
  let old: AppSession;
  let root = '';

  test.afterAll(async () => {
    await old?.close();
  });

  test('open a workspace with the old layout', async () => {
    old = await launchApp({
      seed: (home) => {
        root = join(home, 'Projects', 'acme-api');
        seedGitWorkspace(root);
        seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], 'acme');
        const body = join(root, '.air-ide', 'instructions', 'project', 'acme-rules', 'INSTRUCTION.md');
        writeFile(body, '# Acme rules\n\nNever break the public API.\n');
        writeFile(
          join(root, '.air-ide', 'instructions', 'project', 'acme-rules', 'meta.json'),
          JSON.stringify({ description: '', version: '1.0.0', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', scope: 'workspace', scopeId: 'acme' }),
        );
        // What the previous version of the app left behind: CLAUDE.md linked to the old path.
        mkdirSync(join(root, '.claude'), { recursive: true });
        symlinkSync(body, join(root, '.claude', 'CLAUDE.md'));
      },
    });

    await expect(old.page.getByTestId('workspace-instruction-row-acme-rules')).toBeVisible();
    await expect.poll(() => read(join(root, '.air-ide', 'instructions', 'instructions.md'))).toContain('Never break the public API.');
    await expect.poll(() => read(join(root, '.claude', 'CLAUDE.md'))).toContain('Never break the public API.');
    expect(existsSync(join(root, '.air-ide', 'instructions', 'project'))).toBe(false);
  });
});
