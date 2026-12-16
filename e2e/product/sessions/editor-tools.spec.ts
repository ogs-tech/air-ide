import { expect, test } from '@playwright/test';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// Journey: the agent reads the editor selection and opens a file, through the plugin's real MCP server.

const app = useSessionsApp();
const { type, output } = app;
const page = () => app.session.page;

const openSession = async (title: string): Promise<string> => {
  const s = await app.idle('acme');
  await type(s.sessionId, `${title}\r`);
  const row = page().getByTestId(`tree-session-${s.sessionId}`);
  await expect(row).toContainText(title, { timeout: 15_000 });
  await row.click();
  await expect(page().getByTestId(`workbench-tab-session:${s.sessionId}`)).toHaveAttribute('data-active', 'true');
  return s.sessionId;
};

test.describe('Sessions › editor tools', () => {
  test('get_selection returns the selected text after the focus moved to the terminal', async () => {
    const id = await openSession('Explicar o trecho selecionado');
    await page().getByTestId('folder-tree').getByText('README.md', { exact: true }).click();
    const line = page().locator('.cm-line', { hasText: 'Demo workspace' });
    await line.click();
    await page().keyboard.press('End');
    await page().keyboard.press('Shift+Home');

    await page().getByTestId(`workbench-tab-session:${id}`).click();
    await page().locator('.xterm:visible').click();
    await type(id, 'tool get_selection\r');
    await expect.poll(() => output(id)).toContain('"text":"Demo workspace for the e2e journeys."');
  });

  test('open_file opens the file in a tab', async () => {
    const id = await openSession('Abrir o ponto de entrada');
    await type(id, 'tool open_file {"path":"src/index.js","line":1}\r');
    await expect(page().getByTestId('workbench-tab-file:src/index.js')).toHaveAttribute('data-active', 'true');
    await expect.poll(() => output(id)).toContain('Opened src/index.js');
  });

  test('A session of another workspace learns nothing', async () => {
    const s = await app.idle('beta');
    await type(s.sessionId, 'Sessão de outro workspace\r');
    await type(s.sessionId, 'tool get_selection\r');
    await expect.poll(() => output(s.sessionId)).toContain('not the active one');
  });
});
