import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsInstructionPartStore } from '../../../../src/main/infrastructure/entity/fs-instruction-part-store.js';

let folder: string;
let dataDir: string;
const store = new FsInstructionPartStore();

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'part-store-'));
  dataDir = join(folder, '.air-ide');
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('FsInstructionPartStore', () => {
  it('lists every .md but the main file', async () => {
    await mkdir(join(dataDir, 'instructions'), { recursive: true });
    for (const file of ['instructions.md', 'testes.md', 'meta.json', '.testes.md.ab.tmp']) {
      await writeFile(join(dataDir, 'instructions', file), `${file}\n`, 'utf8');
    }
    expect(await store.list(dataDir)).toEqual([
      { name: 'testes', content: 'testes.md\n', absPath: join(dataDir, 'instructions', 'testes.md') },
    ]);
    expect(await store.readMain(dataDir)).toBe('instructions.md\n');
  });

  it('is empty for a folder with no instructions', async () => {
    expect(await store.list(dataDir)).toEqual([]);
    expect(await store.readMain(dataDir)).toBeNull();
  });

  it('throws when the folder itself is gone', async () => {
    await expect(store.list(join(folder, 'gone', '.air-ide'))).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(store.readMain(join(folder, 'gone', '.air-ide'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes, renames and removes without leaving temp files', async () => {
    await store.write(dataDir, 'a.md', 'A\n');
    await store.rename(dataDir, 'a', 'b');
    expect(await readFile(join(dataDir, 'instructions', 'b.md'), 'utf8')).toBe('A\n');
    expect(await readdir(join(dataDir, 'instructions'))).toEqual(['b.md']);
    await store.remove(dataDir, 'b');
    expect(await readdir(join(dataDir, 'instructions'))).toEqual([]);
  });
});
