import { BLANK_DRAWING_SVG } from '../../../../src/main/application/services/blank-drawing.js';
import { MAX_IMAGE_BYTES } from '../../../../src/shared/notes.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileBrowserService } from '../../../../src/main/application/services/file-browser-service.js';
import { FileOperationsService } from '../../../../src/main/application/services/file-operations-service.js';
import { ExternalFileService } from '../../../../src/main/application/services/external-file-service.js';
import { NotesService } from '../../../../src/main/application/services/notes-service.js';
import { NodeFileBrowserAdapter } from '../../../../src/main/infrastructure/filesystem/node-file-browser-adapter.js';
import { NodeFileOperationsAdapter } from '../../../../src/main/infrastructure/filesystem/node-file-operations-adapter.js';
import type { DialogPort } from '../../../../src/main/application/ports/dialog-port.js';
import type { TrashPort } from '../../../../src/main/application/ports/trash-port.js';

let base: string;
let root: string;
const trash = vi.fn<TrashPort['trash']>();

const NOW = () => new Date(2026, 11, 18, 10, 15, 0);
const PNG = new Uint8Array([137, 80, 78, 71]);

function build() {
  const browserPort = new NodeFileBrowserAdapter();
  const fsPort = new NodeFileOperationsAdapter();
  const dialog: DialogPort = { selectFolder: vi.fn(), selectApplication: vi.fn(), selectFiles: vi.fn() };
  const external = new ExternalFileService(dialog, browserPort, fsPort);
  const browser = new FileBrowserService(browserPort, root);
  const ops = new FileOperationsService(browser, fsPort, { trash }, external);
  return { svc: new NotesService({ rootAbs: root, browser, ops, external, fs: fsPort, now: NOW }), external, fsPort };
}

const exists = (p: string) => fs.stat(p).then(() => true, () => false);

beforeEach(async () => {
  base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'notes-')));
  root = join(base, 'notes');
  trash.mockReset();
});
afterEach(async () => {
  await fs.rm(base, { recursive: true, force: true });
});

describe('NotesService', () => {
  it('lists an empty array and creates the root when it does not exist yet', async () => {
    const { svc } = build();
    expect(await svc.list('')).toEqual([]);
    expect(await exists(root)).toBe(true);
  });

  it('lists only folders and .md/.txt files, folders first, sorted by name', async () => {
    const { svc } = build();
    await fs.mkdir(join(root, 'zeta'), { recursive: true });
    await fs.mkdir(join(root, 'alpha'));
    await fs.writeFile(join(root, 'b.md'), '');
    await fs.writeFile(join(root, 'a.txt'), '');
    await fs.writeFile(join(root, 'image.png'), '');
    expect(await svc.list('')).toEqual([
      { name: 'alpha', kind: 'dir' },
      { name: 'zeta', kind: 'dir' },
      { name: 'a.txt', kind: 'file' },
      { name: 'b.md', kind: 'file' },
    ]);
  });

  it('creates a note and its missing parent folders', async () => {
    const { svc } = build();
    await svc.create('air/index.md', 'file');
    expect(await fs.readFile(join(root, 'air', 'index.md'), 'utf8')).toBe('');
  });

  it('creates a folder', async () => {
    const { svc } = build();
    await svc.create('daily/2026', 'dir');
    expect((await fs.stat(join(root, 'daily', '2026'))).isDirectory()).toBe(true);
  });

  it('rejects creating over an existing note and leaves its content untouched', async () => {
    const { svc } = build();
    await fs.mkdir(root, { recursive: true });
    await fs.writeFile(join(root, 'index.md'), 'keep me');
    await expect(svc.create('index.md', 'file')).rejects.toMatchObject({ kind: 'validation' });
    await expect(svc.create('index.md', 'dir')).rejects.toMatchObject({ kind: 'validation' });
    expect(await fs.readFile(join(root, 'index.md'), 'utf8')).toBe('keep me');
  });

  it('rejects traversal and absolute paths without writing outside the root', async () => {
    const { svc } = build();
    await expect(svc.create('../x.md', 'file')).rejects.toMatchObject({ kind: 'validation' });
    await expect(svc.create(join(base, 'abs.md'), 'file')).rejects.toMatchObject({ kind: 'validation' });
    await expect(svc.rename('../x.md', 'y.md')).rejects.toMatchObject({ kind: 'validation' });
    await expect(svc.open('../x.md')).rejects.toMatchObject({ kind: 'validation' });
    await expect(svc.list('..')).rejects.toMatchObject({ kind: 'validation' });
    expect(await exists(join(base, 'x.md'))).toBe(false);
    expect(await exists(join(base, 'abs.md'))).toBe(false);
  });

  it('renames a note and rejects a name that is already taken', async () => {
    const { svc } = build();
    await svc.create('a.md', 'file');
    await svc.create('b.md', 'file');
    expect(await svc.rename('a.md', 'c.md')).toEqual({ path: 'c.md' });
    await expect(svc.rename('c.md', 'b.md')).rejects.toMatchObject({ kind: 'validation' });
  });

  it('opens a note: returns its absolute path and grants it to the external file service', async () => {
    const { svc, external } = build();
    await svc.create('a.md', 'file');
    const { absolutePath } = await svc.open('a.md');
    expect(absolutePath).toBe(join(root, 'a.md'));
    expect(external.isGranted(absolutePath)).toBe(true);
    expect(await external.read(absolutePath)).toMatchObject({ previewable: true, kind: 'text' });
  });

  it('trashes through the trash port', async () => {
    const { svc } = build();
    await svc.create('a.md', 'file');
    expect(await svc.trash(['a.md'])).toEqual({ failed: [] });
    expect(trash).toHaveBeenCalledWith(join(root, 'a.md'));
  });
  describe('images', () => {
    it('saves an image under _assets and returns a path relative to the note', async () => {
      const { svc } = build();
      await svc.create('daily/a.md', 'file');
      expect(await svc.saveAsset('daily/a.md', 'image/png', PNG)).toEqual({ src: '../_assets/20261218-101500-1.png' });
      expect(await svc.saveAsset('b.md', 'image/jpeg', PNG)).toEqual({ src: '_assets/20261218-101500-1.jpg' });
      expect(await svc.saveAsset('b.md', 'image/png', PNG)).toEqual({ src: '_assets/20261218-101500-2.png' });
      expect(Array.from(await fs.readFile(join(root, '_assets/20261218-101500-1.png')))).toEqual(Array.from(PNG));
    });

    it('rejects an unsupported or oversized image without writing', async () => {
      const { svc } = build();
      await expect(svc.saveAsset('a.md', 'image/tiff', PNG)).rejects.toMatchObject({ kind: 'validation' });
      await expect(svc.saveAsset('a.md', 'image/png', new Uint8Array(MAX_IMAGE_BYTES + 1))).rejects.toMatchObject({
        kind: 'validation',
      });
      expect(await exists(join(root, '_assets'))).toBe(false);
    });

    it('reads an image back as a data URL', async () => {
      const { svc } = build();
      await svc.create('daily/a.md', 'file');
      const { src } = await svc.saveAsset('daily/a.md', 'image/png', PNG);
      expect(await svc.readAsset('daily/a.md', src)).toEqual({
        dataUrl: `data:image/png;base64,${Buffer.from(PNG).toString('base64')}`,
      });
    });

    it('rejects a src outside the notes root, through .. or a symlink', async () => {
      const { svc } = build();
      await fs.mkdir(root, { recursive: true });
      await fs.writeFile(join(base, 'out.png'), PNG);
      await fs.symlink(join(base, 'out.png'), join(root, 'link.png'));
      await expect(svc.readAsset('daily/a.md', '../../out.png')).rejects.toMatchObject({ kind: 'validation' });
      await expect(svc.readAsset('a.md', 'link.png')).rejects.toMatchObject({ kind: 'validation' });
    });

    it('fails not_found for a missing image and validation for a non-image', async () => {
      const { svc } = build();
      await svc.create('a.md', 'file');
      await expect(svc.readAsset('a.md', 'gone.png')).rejects.toMatchObject({ kind: 'not_found' });
      await expect(svc.readAsset('a.md', 'a.md')).rejects.toMatchObject({ kind: 'validation' });
    });

    it('hides _assets from the root listing only', async () => {
      const { svc } = build();
      await fs.mkdir(join(root, '_assets'), { recursive: true });
      await fs.mkdir(join(root, 'daily/_assets'), { recursive: true });
      expect(await svc.list('')).toEqual([{ name: 'daily', kind: 'dir' }]);
      expect(await svc.list('daily')).toEqual([{ name: '_assets', kind: 'dir' }]);
    });

    it('refuses to create or rename an item to _assets at the root', async () => {
      const { svc } = build();
      await svc.create('x', 'dir');
      await expect(svc.create('_assets', 'dir')).rejects.toMatchObject({ kind: 'validation' });
      await expect(svc.rename('x', '_assets')).rejects.toMatchObject({ kind: 'validation' });
    });
  });
  describe('drawings', () => {
    const SVG = '<svg>drawn</svg>';
    const PNG2 = new Uint8Array([9, 9, 9]);
    const makeDrawing = async (svc: NotesService, path = 'idea.excalidraw.svg') => svc.create(path, 'drawing');

    it('creates a drawing as a blank SVG with its PNG, listed as one row', async () => {
      const { svc } = build();
      await svc.create('daily/idea.excalidraw.svg', 'drawing');
      expect(await fs.readFile(join(root, 'daily/idea.excalidraw.svg'), 'utf8')).toBe(BLANK_DRAWING_SVG);
      expect(await exists(join(root, 'daily/idea.excalidraw.png'))).toBe(true);
      expect(await svc.list('daily')).toEqual([{ name: 'idea.excalidraw.svg', kind: 'file' }]);
    });

    it('embeds an empty scene in the blank SVG', () => {
      const payload = /<!-- payload-start -->(.+)<!-- payload-end -->/.exec(BLANK_DRAWING_SVG)![1]!;
      expect(JSON.parse(Buffer.from(payload, 'base64').toString())).toMatchObject({ type: 'excalidraw', elements: [] });
    });

    it('rejects a drawing without the .excalidraw.svg extension, or over an existing one', async () => {
      const { svc } = build();
      await expect(svc.create('plain.svg', 'drawing')).rejects.toMatchObject({ kind: 'validation' });
      await makeDrawing(svc);
      await expect(makeDrawing(svc)).rejects.toMatchObject({ kind: 'validation' });
    });

    it('does not list a plain .svg', async () => {
      const { svc } = build();
      await fs.mkdir(root, { recursive: true });
      await fs.writeFile(join(root, 'logo.svg'), '<svg/>');
      expect(await svc.list('')).toEqual([]);
    });

    it('writes the PNG before the SVG', async () => {
      const { svc, fsPort } = build();
      await makeDrawing(svc);
      const spy = vi.spyOn(fsPort, 'writeAtomic');
      await svc.saveDrawing('idea.excalidraw.svg', SVG, PNG2);
      expect(spy.mock.calls.map(([target]) => target)).toEqual([
        join(root, 'idea.excalidraw.png'),
        join(root, 'idea.excalidraw.svg'),
      ]);
      expect(await fs.readFile(join(root, 'idea.excalidraw.svg'), 'utf8')).toBe(SVG);
      expect(Array.from(await fs.readFile(join(root, 'idea.excalidraw.png')))).toEqual(Array.from(PNG2));
    });

    it('keeps the old SVG when the PNG write fails', async () => {
      const { svc, fsPort } = build();
      await makeDrawing(svc);
      vi.spyOn(fsPort, 'writeAtomic').mockRejectedValueOnce(new Error('disk full'));
      await expect(svc.saveDrawing('idea.excalidraw.svg', SVG, PNG2)).rejects.toThrow('disk full');
      expect(await fs.readFile(join(root, 'idea.excalidraw.svg'), 'utf8')).toBe(BLANK_DRAWING_SVG);
    });

    it('refuses to save a drawing that no longer exists, and writes nothing', async () => {
      const { svc } = build();
      await fs.mkdir(root, { recursive: true });
      await expect(svc.saveDrawing('gone.excalidraw.svg', SVG, PNG2)).rejects.toMatchObject({ kind: 'not_found' });
      expect(await exists(join(root, 'gone.excalidraw.png'))).toBe(false);
      expect(await exists(join(root, 'gone.excalidraw.svg'))).toBe(false);
    });

    it('renames the sidecar with the drawing, replacing an orphan PNG at the target', async () => {
      const { svc } = build();
      await makeDrawing(svc);
      await fs.writeFile(join(root, 'plan.excalidraw.png'), 'orphan');
      expect(await svc.rename('idea.excalidraw.svg', 'plan.excalidraw.svg')).toEqual({ path: 'plan.excalidraw.svg' });
      expect(await exists(join(root, 'idea.excalidraw.svg'))).toBe(false);
      expect(await exists(join(root, 'idea.excalidraw.png'))).toBe(false);
      expect((await fs.readFile(join(root, 'plan.excalidraw.png'))).toString()).not.toBe('orphan');
    });

    it('puts the SVG name back when the sidecar rename fails', async () => {
      const { svc, fsPort } = build();
      await makeDrawing(svc);
      const real = fsPort.rename.bind(fsPort);
      vi.spyOn(fsPort, 'rename').mockImplementation(async (from, to) => {
        if (to.endsWith('.excalidraw.png')) throw new Error('busy');
        return real(from, to);
      });
      await expect(svc.rename('idea.excalidraw.svg', 'plan.excalidraw.svg')).rejects.toBeDefined();
      expect(await exists(join(root, 'idea.excalidraw.svg'))).toBe(true);
      expect(await exists(join(root, 'plan.excalidraw.svg'))).toBe(false);
    });

    it('refuses to rename a drawing to another extension', async () => {
      const { svc } = build();
      await makeDrawing(svc);
      await expect(svc.rename('idea.excalidraw.svg', 'idea.svg')).rejects.toMatchObject({ kind: 'validation' });
    });

    it('trashes the sidecar with the drawing, and a drawing without one', async () => {
      const { svc } = build();
      await makeDrawing(svc);
      expect(await svc.trash(['idea.excalidraw.svg'])).toEqual({ failed: [] });
      expect(trash.mock.calls.map(([p]) => p)).toEqual([join(root, 'idea.excalidraw.svg'), join(root, 'idea.excalidraw.png')]);
      trash.mockReset();
      await makeDrawing(svc, 'solo.excalidraw.svg');
      await fs.rm(join(root, 'solo.excalidraw.png'));
      expect(await svc.trash(['solo.excalidraw.svg'])).toEqual({ failed: [] });
      expect(trash.mock.calls.map(([p]) => p)).toEqual([join(root, 'solo.excalidraw.svg')]);
    });

    it('keeps the sidecar when the SVG could not be trashed', async () => {
      const { svc } = build();
      await makeDrawing(svc);
      trash.mockRejectedValueOnce(new Error('denied'));
      const result = await svc.trash(['idea.excalidraw.svg']);
      expect(result.failed).toHaveLength(1);
      expect(trash).toHaveBeenCalledTimes(1);
    });
  });
});
