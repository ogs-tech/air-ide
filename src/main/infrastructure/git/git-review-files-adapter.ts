import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ReviewFilesPort } from '../../application/ports/review-files-port.js';
import type { GitFileDiff } from '../../../shared/git.js';
import { addedFileDiff, DIFF_MAX_BYTES, parseFileDiff } from './parsers/diff.js';

// `--text`: binary content was already set aside, and the user's git attributes must not hide the rest.
const DIFF_ARGS = ['-c', 'core.autocrlf=false', 'diff', '--no-index', '--text', '--no-color', '--no-ext-diff', '--no-textconv', '-U3', '--', 'a', 'b'];

/** Same heuristic git uses: a NUL in the first 8000 bytes means binary. */
const isBinary = (content: Buffer) => content.subarray(0, 8000).includes(0);

/** Reads the file a proposal touches and lets `git diff --no-index` make the hunks. */
export class GitReviewFilesAdapter implements ReviewFilesPort {
  async read(absPath: string): Promise<Buffer | null> {
    try {
      return await readFile(absPath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw err;
    }
  }

  async diff(before: Buffer | null, after: Buffer, path: string): Promise<GitFileDiff> {
    if (before === null) return addedFileDiff(after, path);
    const bytes = Math.max(before.byteLength, after.byteLength);
    if (bytes > DIFF_MAX_BYTES) return { kind: 'too-large', path, bytes };
    if (isBinary(before) || isBinary(after)) return { kind: 'binary', path };

    const dir = await mkdtemp(join(tmpdir(), 'air-review-'));
    try {
      await writeFile(join(dir, 'a'), before, { mode: 0o600 });
      await writeFile(join(dir, 'b'), after, { mode: 0o600 });
      return parseFileDiff(await gitDiff(dir), path);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
}

function gitDiff(cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile('git', DIFF_ARGS, { cwd, maxBuffer: DIFF_MAX_BYTES * 8 }, (err, stdout, stderr) => {
      // Exit 1 is git's "they differ", but also how a broken git fails. The contents are known to differ, so a
      // diff without hunks would ask the user to accept something they cannot see.
      if (err && err.code !== 1) reject(err);
      else if (!/^@@ /m.test(stdout)) reject(new Error(`git produced no diff: ${stderr.trim() || 'empty output'}`));
      else resolve(stdout);
    });
  });
}
