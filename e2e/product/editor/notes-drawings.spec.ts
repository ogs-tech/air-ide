import { test } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { expect, launchApp, seedGitWorkspace, seedWorkspaceRegistry, type AppSession } from '../../fixtures/app.js';

// Notas: hand drawings (Excalidraw) live next to the notes as `<name>.excalidraw.svg` + a PNG sidecar,
// open in their own tab, save by themselves and show inline in the notes that link them.

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let session: AppSession;
const requested: string[] = [];

test.beforeAll(async () => {
  session = await launchApp({
    seed: (home) => {
      const root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], null); // no active workspace = Início
    },
  });
  session.page.on('request', (request) => requested.push(request.url()));
});
test.afterAll(async () => {
  await session?.close();
});

const notesDir = (): string => join(session.home, '.air-ide', 'notes');
const drawingFile = (name: string, ext: 'svg' | 'png'): string => join(notesDir(), `${name}.excalidraw.${ext}`);

/**
 * The scene an SVG carries. A blank drawing holds the scene as plain base64 JSON; one Excalidraw exported holds
 * `{ encoded, compressed }`: a deflated byte string.
 */
function sceneOf(svgPath: string): { elements: Array<{ type: string; isDeleted?: boolean; text?: string }> } {
  const svg = readFileSync(svgPath, 'utf8');
  const payload = /<!-- payload-start -->(.+?)<!-- payload-end -->/s.exec(svg)![1]!;
  const outer = JSON.parse(Buffer.from(payload, 'base64').toString('latin1')) as {
    elements?: never[];
    compressed?: boolean;
    encoded?: string;
  };
  if (outer.encoded === undefined) return outer as unknown as ReturnType<typeof sceneOf>;
  const bytes = Buffer.from(outer.encoded, 'latin1');
  return JSON.parse((outer.compressed === true ? inflateSync(bytes) : bytes).toString('utf8'));
}
const shapesIn = (path: string) => sceneOf(path).elements.filter((e) => e.isDeleted !== true);

// Salvar is a native-menu command; a key press never reaches the menu under automation.
const saveNote = async (): Promise<void> => {
  await session.app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('desktop:menu-command', { command: 'save' });
  });
};

const showNotes = async (): Promise<void> => {
  const item = session.page.getByTestId('explorer-view-notes');
  if ((await item.getAttribute('aria-pressed')) !== 'true') await item.click();
};

const canvasBox = async (page: Page) => {
  const box = await page.locator('.excalidraw canvas.interactive:visible').boundingBox();
  if (box === null) throw new Error('no canvas');
  return box;
};

/** A real rectangle, dragged with the mouse. `slot` moves it so several never overlap. */
const drawRectangle = async (page: Page, slot: number): Promise<void> => {
  const box = await canvasBox(page);
  const x = box.x + 160 + slot * 170;
  const y = box.y + 160;
  await page.mouse.click(box.x + box.width - 40, box.y + box.height - 40); // focus the canvas
  await page.keyboard.press('r');
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 60, y + 40, { steps: 5 });
  await page.mouse.move(x + 140, y + 100, { steps: 5 });
  await page.mouse.up();
};

const drawText = async (page: Page, text: string): Promise<void> => {
  const box = await canvasBox(page);
  await page.keyboard.press('t');
  await page.mouse.click(box.x + 200, box.y + 360);
  await page.keyboard.type(text);
  await page.keyboard.press('Escape');
};

const dirtyMarks = (page: Page) => page.locator('[data-testid^="workbench-tab-dirty-drawing:"]');
const drawingTabs = (page: Page) => page.locator('[data-testid^="workbench-tab-drawing:"]');

test.describe('Desenhos em notas', () => {
  test('A new drawing opens in its own tab, saves by itself and leaves an SVG with fonts plus a PNG next to it', async () => {
    const { page } = session;
    await page.getByTestId('explorer-view-notes').click();
    await page.getByTestId('notes-new-drawing').click();
    await page.getByRole('textbox', { name: 'Nome' }).fill('fluxo');
    await page.getByRole('textbox', { name: 'Nome' }).press('Enter');
    await expect(page.getByTestId('note-row-fluxo.excalidraw.svg')).toBeVisible();
    await expect(drawingTabs(page)).toHaveCount(1);
    await expect(page.locator('.excalidraw canvas.interactive:visible')).toBeVisible();

    await drawRectangle(page, 0);
    await drawText(page, 'login');
    // The mark comes and goes by itself (about a second after the last stroke); the file is the proof.
    await expect.poll(() => shapesIn(drawingFile('fluxo', 'svg')).map((e) => e.type).sort()).toEqual(['rectangle', 'text']);
    await expect(dirtyMarks(page)).toHaveCount(0);
    expect(readFileSync(drawingFile('fluxo', 'png')).subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(readFileSync(drawingFile('fluxo', 'svg'), 'utf8')).toContain('data:font/woff2');
    // The PNG sidecar is not a row of its own.
    await expect(page.getByTestId('note-row-fluxo.excalidraw.png')).toHaveCount(0);
  });

  test('Excalidraw never reaches for the network: its fonts come from the app', async () => {
    expect(requested.filter((url) => /esm\.sh/.test(url))).toEqual([]);
  });

  test('Closing the tab right after a stroke saves it without asking, and reopening keeps every shape', async () => {
    const { page } = session;
    await drawRectangle(page, 1);
    await page.getByRole('button', { name: /^Fechar fluxo\.excalidraw\.svg/ }).click();
    await expect(drawingTabs(page)).toHaveCount(0);
    await expect(page.getByTestId('unsaved-dialog')).toHaveCount(0);
    expect(shapesIn(drawingFile('fluxo', 'svg')).map((e) => e.type).sort()).toEqual(['rectangle', 'rectangle', 'text']);

    await page.getByTestId('note-row-fluxo.excalidraw.svg').click();
    await expect(page.locator('.excalidraw canvas.interactive:visible')).toBeVisible();
    await expect(page.locator('.excalidraw .welcome-screen-center')).toHaveCount(0);
    // Nudge everything: select all, then one step right. (The canvas scrolls to the content on open, so no fixed coordinates.)
    const before = readFileSync(drawingFile('fluxo', 'svg'), 'utf8');
    const box = await canvasBox(page);
    await page.mouse.click(box.x + box.width - 40, box.y + box.height - 40);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => readFileSync(drawingFile('fluxo', 'svg'), 'utf8')).not.toBe(before);
    await expect(dirtyMarks(page)).toHaveCount(0);
    expect(shapesIn(drawingFile('fluxo', 'svg'))).toHaveLength(3);
    await page.getByRole('button', { name: /^Fechar fluxo\.excalidraw\.svg/ }).click();
  });

  test('"Desenhar aqui" in a note creates a drawing beside it, links it, and the note shows what was drawn', async () => {
    const { page } = session;
    await page.getByTestId('notes-new-note').click();
    await page.getByRole('textbox', { name: 'Nome' }).fill('ideias');
    await page.getByRole('textbox', { name: 'Nome' }).press('Enter');
    await expect(page.locator('[data-testid^="workbench-tab-ext:"]', { hasText: 'ideias.md' })).toBeVisible();

    await page.locator('.cm-content').first().click();
    await page.keyboard.type('Esboço da tela: /');
    await expect(page.locator('.cm-tooltip-autocomplete')).toContainText('Desenhar aqui');
    await page.keyboard.press('Enter');

    await expect(drawingTabs(page)).toHaveCount(1);
    await expect(page.getByTestId('note-row-ideias-1.excalidraw.svg')).toBeVisible();
    await expect(page.locator('.excalidraw canvas.interactive:visible')).toBeVisible();
    await drawRectangle(page, 0);
    await expect(dirtyMarks(page)).toHaveCount(0);

    await page.locator('[data-testid^="workbench-tab-ext:"]', { hasText: 'ideias.md' }).click();
    const image = page.getByTestId('note-image');
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(40);
    await expect(page.locator('.cm-content')).toContainText('![](ideias-1.excalidraw.svg)');
  });

  test('Deleting that drawing leaves the note with a placeholder until Desfazer, which brings everything back', async () => {
    const { page } = session;
    await page.getByTestId('note-row-ideias-1.excalidraw.svg').hover();
    await page.getByRole('button', { name: 'Excluir ideias-1.excalidraw.svg', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Desfazer' })).toBeVisible();
    await expect(page.getByTestId('note-row-ideias-1.excalidraw.svg')).toHaveCount(0);
    await expect(drawingTabs(page)).toHaveCount(0);
    // The note is still the tab in front (the drawing was open behind it); a click elsewhere would dismiss the undo toast.
    await expect(page.getByTestId('note-image-missing')).toHaveText('Imagem não encontrada');

    await page.getByRole('button', { name: 'Desfazer' }).click();
    await expect(page.getByTestId('note-row-ideias-1.excalidraw.svg')).toBeVisible();
    await expect(page.getByTestId('note-image')).toBeVisible();
    expect(existsSync(drawingFile('ideias-1', 'svg'))).toBe(true);
    expect(existsSync(drawingFile('ideias-1', 'png'))).toBe(true);
    await saveNote();
    await expect(page.locator('[data-testid^="workbench-tab-ext:"]', { hasText: 'ideias.md' })).not.toContainText('não salvo');
  });

  test('A stroke drawn just before a scope switch is saved where it was drawn', async () => {
    const { page, home } = session;
    await page.getByTestId('note-row-fluxo.excalidraw.svg').click();
    await expect(page.locator('.excalidraw canvas.interactive:visible')).toBeVisible();
    await drawRectangle(page, 2);
    await page.getByTestId('context-switcher').click();
    await page.getByTestId('context-switcher-recent-acme').click();
    await expect(page.getByTestId('context-switcher')).toContainText('acme-api');
    await expect(page.getByTestId('unsaved-dialog')).toHaveCount(0);

    expect(shapesIn(drawingFile('fluxo', 'svg'))).toHaveLength(4);
    expect(existsSync(join(home, '.air-ide', 'workspaces', 'acme', 'notes', 'fluxo.excalidraw.svg'))).toBe(false);
    await showNotes();
    await expect(page.getByTestId('empty-state-notes')).toBeVisible();
    await expect(page.locator('[data-testid^="note-row-"][data-testid$=".excalidraw.svg"]')).toHaveCount(0);
  });
});
