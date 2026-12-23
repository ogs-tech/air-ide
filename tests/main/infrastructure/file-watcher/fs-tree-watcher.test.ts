import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsTreeWatcher } from '../../../../src/main/infrastructure/file-watcher/fs-tree-watcher.js';
import type { FileWatcherHandle } from '../../../../src/main/application/ports/file-watcher-port.js';

let dir: string;
let handle: FileWatcherHandle | null;

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 500));

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'sde-tree-watcher-'));
  handle = null;
});

afterEach(async () => {
  await handle?.close();
  await rm(dir, { recursive: true, force: true });
});

describe('FsTreeWatcher', () => {
  it('holds no file descriptor per watched file, so a big workspace cannot break spawn', async () => {
    await Promise.all(Array.from({ length: 300 }, (_, i) => writeFile(join(dir, `f${i}.ts`), '')));
    const openFiles = (): number => readdirSync('/dev/fd').length;
    const before = openFiles();
    handle = new FsTreeWatcher().watch([dir], [], vi.fn());
    await settle();

    expect(openFiles() - before).toBeLessThan(20);
  });

  it('reports entries appearing and disappearing, including in nested folders', async () => {
    await mkdir(join(dir, 'src'));
    const onChange = vi.fn();
    handle = new FsTreeWatcher().watch([dir], [], onChange);
    await settle();

    await writeFile(join(dir, 'src', 'new.ts'), 'x');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(join(dir, 'src', 'new.ts')), { timeout: 3000 });

    onChange.mockClear();
    await rm(join(dir, 'src', 'new.ts'));
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(join(dir, 'src', 'new.ts')), { timeout: 3000 });
  });

  it('ignores the given directory names at any depth', async () => {
    await mkdir(join(dir, 'pkg', 'node_modules'), { recursive: true });
    const onChange = vi.fn();
    handle = new FsTreeWatcher().watch([dir], ['node_modules'], onChange);
    await settle();

    await writeFile(join(dir, 'pkg', 'node_modules', 'dep.js'), 'x');
    await writeFile(join(dir, 'pkg', 'kept.ts'), 'x');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(join(dir, 'pkg', 'kept.ts')), { timeout: 3000 });

    expect(onChange.mock.calls.flat().filter((path) => String(path).includes('node_modules'))).toEqual([]);
  });

  it('logs a root that cannot be watched and keeps watching the others', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const onChange = vi.fn();
    handle = new FsTreeWatcher().watch([join(dir, 'missing'), dir], [], onChange);
    await settle();

    await writeFile(join(dir, 'a.ts'), 'x');
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(join(dir, 'a.ts')), { timeout: 3000 });
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });
});
