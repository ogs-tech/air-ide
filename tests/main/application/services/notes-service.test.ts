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

function build() {
  const browserPort = new NodeFileBrowserAdapter();
  const fsPort = new NodeFileOperationsAdapter();
  const dialog: DialogPort = { selectFolder: vi.fn(), selectApplication: vi.fn(), selectFiles: vi.fn() };
  const external = new ExternalFileService(dialog, browserPort, fsPort);
  const browser = new FileBrowserService(browserPort, root);
  const ops = new FileOperationsService(browser, fsPort, { trash }, external);
  return { svc: new NotesService({ rootAbs: root, browser, ops, external, fs: fsPort }), external };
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
});
