import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GitReviewFilesAdapter } from '../../../../src/main/infrastructure/git/git-review-files-adapter.js';
import { DIFF_MAX_BYTES } from '../../../../src/main/infrastructure/git/parsers/diff.js';

const buf = (text: string) => Buffer.from(text, 'utf8');

describe('GitReviewFilesAdapter', () => {
  const adapter = new GitReviewFilesAdapter();
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'review-files-'));
  });
  afterEach(async () => {
    vi.unstubAllEnvs();
    await rm(dir, { recursive: true, force: true });
  });

  it('reads bytes, or null for a file that does not exist', async () => {
    await writeFile(join(dir, 'a'), 'x');
    expect(await adapter.read(join(dir, 'a'))).toEqual(buf('x'));
    expect(await adapter.read(join(dir, 'nope'))).toBeNull();
    await expect(adapter.read(dir)).rejects.toThrow();
  });

  it('gives hunks with line numbers and the caller’s path', async () => {
    const diff = await adapter.diff(buf('1\n2\n3\n'), buf('1\ntwo\n3\n'), '/repo/a.ts');
    expect(diff).toMatchObject({ kind: 'text', path: '/repo/a.ts' });
    if (diff.kind !== 'text') return;
    expect(diff.hunks[0]?.lines).toEqual([
      { kind: 'context', text: '1', oldNo: 1, newNo: 1 },
      { kind: 'del', text: '2', oldNo: 2 },
      { kind: 'add', text: 'two', newNo: 2 },
      { kind: 'context', text: '3', oldNo: 3, newNo: 3 },
    ]);
  });

  it('shows a new file as all additions', async () => {
    const diff = await adapter.diff(null, buf('a\nb\n'), '/repo/new');
    if (diff.kind !== 'text') throw new Error(diff.kind);
    expect(diff.hunks[0]?.lines.map((l) => l.kind)).toEqual(['add', 'add']);
  });

  it('reports binary and too-large content', async () => {
    expect((await adapter.diff(buf('a'), Buffer.from([0, 1, 2]), 'p')).kind).toBe('binary');
    expect((await adapter.diff(buf('a'), Buffer.alloc(DIFF_MAX_BYTES + 1, 'a'), 'p')).kind).toBe('too-large');
  });

  it('fails instead of showing "no changes" when git itself is broken', async () => {
    await writeFile(join(dir, 'git'), '#!/bin/sh\necho "xcrun: error: invalid active developer path" >&2\nexit 1\n');
    await chmod(join(dir, 'git'), 0o755);
    vi.stubEnv('PATH', `${dir}:/usr/bin:/bin`);
    await expect(adapter.diff(buf('a\n'), buf('b\n'), 'p')).rejects.toThrow(/xcrun/);
  });

  it('still gives hunks when the user’s git attributes call every file binary', async () => {
    await writeFile(join(dir, 'attributes'), '* binary\n');
    await writeFile(join(dir, 'gitconfig'), `[core]\n\tattributesFile = ${join(dir, 'attributes')}\n`);
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(dir, 'gitconfig'));
    const diff = await adapter.diff(buf('a\n'), buf('b\n'), 'p');
    expect(diff.kind === 'text' && diff.hunks.length).toBe(1);
  });

  it('ignores the user’s diff.external setting', async () => {
    await writeFile(join(dir, 'gitconfig'), '[diff]\n\texternal = false\n');
    vi.stubEnv('GIT_CONFIG_GLOBAL', join(dir, 'gitconfig'));
    const diff = await adapter.diff(buf('a\n'), buf('b\n'), 'p');
    expect(diff.kind === 'text' && diff.hunks.length).toBe(1);
  });
});
