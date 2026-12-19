import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NodeFileOperationsAdapter } from '../../../../src/main/infrastructure/filesystem/node-file-operations-adapter.js';

let dir: string;
const adapter = new NodeFileOperationsAdapter();

beforeEach(async () => {
  dir = await fs.mkdtemp(join(tmpdir(), 'fileops-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('NodeFileOperationsAdapter.writeAtomic', () => {
  it('creates a file and replaces it, leaving only that file in the directory', async () => {
    const target = join(dir, 'a.bin');
    await adapter.writeAtomic(target, new Uint8Array([1, 2, 3]));
    await adapter.writeAtomic(target, 'text');
    expect(await fs.readFile(target, 'utf8')).toBe('text');
    expect(await fs.readdir(dir)).toEqual(['a.bin']);
  });

  it('rejects and leaves no temp file when the rename fails', async () => {
    const target = join(dir, 'taken');
    await fs.mkdir(target);
    await expect(adapter.writeAtomic(target, 'x')).rejects.toBeDefined();
    expect(await fs.readdir(dir)).toEqual(['taken']);
  });
});

describe('NodeFileOperationsAdapter.readBytes', () => {
  it('returns the bytes written', async () => {
    const target = join(dir, 'a.bin');
    await adapter.writeAtomic(target, new Uint8Array([9, 8, 7]));
    expect(Array.from(await adapter.readBytes(target))).toEqual([9, 8, 7]);
  });

  it('rejects with ENOENT when missing', async () => {
    await expect(adapter.readBytes(join(dir, 'nope'))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
