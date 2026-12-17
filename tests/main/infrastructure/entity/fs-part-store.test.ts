import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FsPartStore } from '../../../../src/main/infrastructure/entity/fs-part-store.js';

let folder: string;
let dataDir: string;
const store = new FsPartStore();

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'part-store-'));
  dataDir = join(folder, '.air-ide');
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('FsPartStore', () => {
  const put = async (path: string): Promise<void> => {
    await mkdir(dirname(join(dataDir, path)), { recursive: true });
    await writeFile(join(dataDir, path), `${path}\n`, 'utf8');
  };

  it('lists the Markdown of instructions, skills and agents, each owner’s own text first', async () => {
    for (const path of [
      'instructions/instructions.md',
      'instructions/testes.md',
      'instructions/meta.json',
      'instructions/.testes.md.ab.tmp',
      'skills/s/SKILL.md',
      'skills/s/references/a.md',
      'skills/s/run.sh',
      'agents/a.md',
      'agents/a/n.md',
    ]) await put(path);
    const found = await store.list(dataDir);
    expect(found.map((d) => [d.owner.kind, d.name, d.content.trim()])).toEqual([
      ['instruction', null, 'instructions/instructions.md'],
      ['skill', null, 'skills/s/SKILL.md'],
      ['agent', null, 'agents/a.md'],
      ['instruction', 'testes', 'instructions/testes.md'],
      ['skill', 'references/a', 'skills/s/references/a.md'],
      ['agent', 'n', 'agents/a/n.md'],
    ]);
  });

  it('is empty for a folder with nothing yet', async () => {
    expect(await store.list(dataDir)).toEqual([]);
  });

  it('throws when the folder itself is gone', async () => {
    await expect(store.list(join(folder, 'gone', '.air-ide'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('writes, renames and removes without leaving temp files', async () => {
    const [a, b] = [join(dataDir, 'instructions', 'a.md'), join(dataDir, 'instructions', 'b.md')];
    await store.write(a, 'A\n');
    await store.rename(a, b);
    expect(await readFile(b, 'utf8')).toBe('A\n');
    expect(await readdir(dirname(b))).toEqual(['b.md']);
    expect(await store.exists(b)).toBe(true);
    await store.remove(b);
    expect(await store.exists(b)).toBe(false);
  });
});
