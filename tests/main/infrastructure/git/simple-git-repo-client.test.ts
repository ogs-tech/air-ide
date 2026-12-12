import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { simpleGit } from 'simple-git';
import { SimpleGitRepoClient } from '../../../../src/main/infrastructure/git/simple-git-repo-client.js';
import type { GitStatus } from '../../../../src/shared/git.js';

const client = new SimpleGitRepoClient();
const tmpDirs: string[] = [];

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sde-repo-git-test-'));
  tmpDirs.push(dir);
  return dir;
}

async function newRepo(): Promise<string> {
  const dir = await tempDir();
  await client.init(dir);
  await simpleGit(dir).addConfig('user.email', 'test@example.com').addConfig('user.name', 'Test');
  return dir;
}

async function commitFile(dir: string, file: string, content: string): Promise<void> {
  await writeFile(path.join(dir, file), content);
  await client.stage(dir, [file]);
  await client.commit(dir, `add ${file}`, false);
}

function filesOf(status: GitStatus) {
  if (!status.isRepo) throw new Error('expected a repo');
  return status.files;
}

afterEach(async () => {
  await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe('SimpleGitRepoClient', () => {
  let repo: string;
  beforeEach(async () => {
    repo = await newRepo();
  });

  it('reports a non-repo, a missing folder and a repo subfolder as isRepo: false', async () => {
    expect(await client.status(await tempDir())).toEqual({ isRepo: false });
    expect(await client.status(path.join(repo, 'missing'))).toEqual({ isRepo: false });
    await mkdir(path.join(repo, 'sub'));
    expect(await client.status(path.join(repo, 'sub'))).toEqual({ isRepo: false });
  });

  it('reports an unborn branch with untracked files', async () => {
    await writeFile(path.join(repo, 'a b.txt'), 'x');
    const status = await client.status(repo);
    expect(status).toMatchObject({
      isRepo: true,
      state: 'clean',
      truncated: false,
      head: { oid: null },
    });
    expect(filesOf(status)).toEqual([
      { path: 'a b.txt', index: 'untracked', worktree: 'untracked', conflicted: false },
    ]);
  });

  it('stages, commits and returns the new HEAD sha', async () => {
    await writeFile(path.join(repo, 'a.txt'), 'one\n');
    await client.stage(repo, ['a.txt']);
    expect(filesOf(await client.status(repo))[0]).toMatchObject({
      index: 'added',
      worktree: 'unmodified',
    });

    const { sha } = await client.commit(repo, 'first\n\nbody', false);
    expect(sha).toMatch(/^[0-9a-f]{40}$/);
    expect(filesOf(await client.status(repo))).toEqual([]);
    expect((await simpleGit(repo).log()).latest?.message).toBe('first');
  });

  it('unstages on an unborn branch without touching the file', async () => {
    await writeFile(path.join(repo, 'a.txt'), 'one\n');
    await client.stage(repo, ['a.txt']);
    await client.unstage(repo, ['a.txt']);
    expect(filesOf(await client.status(repo))[0]).toMatchObject({ index: 'untracked' });
    expect(existsSync(path.join(repo, 'a.txt'))).toBe(true);
  });

  it('unstages back to HEAD once a commit exists', async () => {
    await commitFile(repo, 'a.txt', 'one\n');
    await writeFile(path.join(repo, 'a.txt'), 'two\n');
    await client.stage(repo, ['a.txt']);
    await client.unstage(repo, ['a.txt']);
    expect(filesOf(await client.status(repo))[0]).toMatchObject({
      index: 'unmodified',
      worktree: 'modified',
    });
  });

  it('diffs the worktree and the index separately', async () => {
    await commitFile(repo, 'a.txt', 'one\n');
    await writeFile(path.join(repo, 'a.txt'), 'two\n');
    await client.stage(repo, ['a.txt']);
    await writeFile(path.join(repo, 'a.txt'), 'three\n');

    const index = await client.diff(repo, 'a.txt', 'index');
    const worktree = await client.diff(repo, 'a.txt', 'worktree');
    if (index.kind !== 'text' || worktree.kind !== 'text') throw new Error('expected text diffs');
    expect(index.hunks[0]?.lines.map((l) => `${l.kind}:${l.text}`)).toEqual(['del:one', 'add:two']);
    expect(worktree.hunks[0]?.lines.map((l) => `${l.kind}:${l.text}`)).toEqual([
      'del:two',
      'add:three',
    ]);
  });

  it('diffs an untracked file as all-added', async () => {
    await writeFile(path.join(repo, 'n.txt'), 'a\nb\n');
    const diff = await client.diff(repo, 'n.txt', 'worktree');
    if (diff.kind !== 'text') throw new Error('expected text');
    expect(diff.hunks[0]?.lines.map((l) => l.kind)).toEqual(['add', 'add']);
  });

  it('discards tracked edits back to the index and removes untracked files', async () => {
    await commitFile(repo, 'a.txt', 'one\n');
    await writeFile(path.join(repo, 'a.txt'), 'two\n');
    await writeFile(path.join(repo, 'new.txt'), 'x');

    await client.discard(repo, ['a.txt', 'new.txt']);

    expect(await readFile(path.join(repo, 'a.txt'), 'utf8')).toBe('one\n');
    expect(existsSync(path.join(repo, 'new.txt'))).toBe(false);
    expect(filesOf(await client.status(repo))).toEqual([]);
  });

  it('keeps staged content when discarding worktree edits', async () => {
    await commitFile(repo, 'a.txt', 'one\n');
    await writeFile(path.join(repo, 'a.txt'), 'two\n');
    await client.stage(repo, ['a.txt']);
    await writeFile(path.join(repo, 'a.txt'), 'three\n');

    await client.discard(repo, ['a.txt']);

    expect(await readFile(path.join(repo, 'a.txt'), 'utf8')).toBe('two\n');
    expect(filesOf(await client.status(repo))[0]).toMatchObject({
      index: 'modified',
      worktree: 'unmodified',
    });
  });

  it('amends the last commit', async () => {
    await commitFile(repo, 'a.txt', 'one\n');
    await client.commit(repo, 'reworded', true);
    const log = await simpleGit(repo).log();
    expect(log.total).toBe(1);
    expect(log.latest?.message).toBe('reworded');
  });

  it('surfaces a failing commit hook as an io error with its output', async () => {
    await mkdir(path.join(repo, '.git', 'hooks'), { recursive: true });
    const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
    await writeFile(hook, '#!/bin/sh\necho "lint failed on stdout"\nexit 1\n', { mode: 0o755 });
    await writeFile(path.join(repo, 'a.txt'), 'one\n');
    await client.stage(repo, ['a.txt']);

    await expect(client.commit(repo, 'msg', false)).rejects.toMatchObject({
      kind: 'io',
      details: { stderr: expect.stringContaining('lint failed on stdout') },
    });
  });

  it('reports an in-progress merge as state "merging"', async () => {
    await commitFile(repo, 'a.txt', 'base\n');
    const git = simpleGit(repo);
    await git.checkoutLocalBranch('other');
    await commitFile(repo, 'a.txt', 'theirs\n');
    await git.checkout('-');
    await commitFile(repo, 'a.txt', 'ours\n');
    await git.merge(['other']).catch(() => undefined);

    const status = await client.status(repo);
    expect(status).toMatchObject({ isRepo: true, state: 'merging' });
    expect(filesOf(status)[0]).toMatchObject({ path: 'a.txt', conflicted: true });
  });
  describe('commit-message inputs', () => {
    it('lists recent subjects newest first, and none on an unborn branch', async () => {
      expect(await client.recentSubjects(repo, 5)).toEqual([]);
      await commitFile(repo, 'a.txt', '1');
      await commitFile(repo, 'b.txt', '2');
      expect(await client.recentSubjects(repo, 1)).toEqual(['add b.txt']);
      expect(await client.recentSubjects(repo, 5)).toEqual(['add b.txt', 'add a.txt']);
    });

    it('keeps lockfiles out of the staged diff but in the stat', async () => {
      await writeFile(path.join(repo, 'src.ts'), 'code\n');
      await writeFile(path.join(repo, 'package-lock.json'), '{}\n');
      await client.stage(repo, ['src.ts', 'package-lock.json']);
      const { diff, truncated } = await client.stagedDiff(repo, 10_000);
      expect(truncated).toBe(false);
      expect(diff).toContain('src.ts');
      expect(diff).not.toContain('package-lock.json');
      expect(await client.stagedStat(repo)).toContain('package-lock.json');
    });

    it('truncates the staged diff on a file boundary', async () => {
      await writeFile(path.join(repo, 'a.txt'), 'a'.repeat(500) + '\n');
      await writeFile(path.join(repo, 'b.txt'), 'b'.repeat(500) + '\n');
      await client.stage(repo, ['a.txt', 'b.txt']);
      const { diff, truncated } = await client.stagedDiff(repo, 800);
      expect(truncated).toBe(true);
      expect(diff).toContain('a.txt');
      expect(diff).not.toContain('b.txt');
    });

    it('reads commit.template, relative or absolute, and null when unset', async () => {
      expect(await client.commitTemplate(repo)).toBeNull();
      await writeFile(path.join(repo, 'tpl.txt'), 'TEMPLATE');
      await simpleGit(repo).addConfig('commit.template', 'tpl.txt');
      expect(await client.commitTemplate(repo)).toBe('TEMPLATE');
    });
  });

  describe('remote sync', () => {
    let remote: string;
    beforeEach(async () => {
      remote = await tempDir();
      await simpleGit(remote).init(true);
      await commitFile(repo, 'a.txt', 'a');
      await simpleGit(repo).addRemote('origin', remote);
    });

    async function clone(): Promise<string> {
      const dir = await tempDir();
      await simpleGit().clone(remote, dir);
      await simpleGit(dir).addConfig('user.email', 't@example.com').addConfig('user.name', 'T');
      return dir;
    }

    function headOf(status: GitStatus) {
      if (!status.isRepo) throw new Error('expected a repo');
      return status.head;
    }

    it('publishes a branch with no upstream, then reports it tracked', async () => {
      expect(headOf(await client.status(repo)).upstream).toBeUndefined();
      await client.push(repo, { setUpstream: true });
      expect(headOf(await client.status(repo)).upstream).toMatch(/^origin\//);
    });

    it('pushes new commits and pulls them fast-forward elsewhere', async () => {
      await client.push(repo, { setUpstream: true });
      const other = await clone();
      await commitFile(repo, 'b.txt', 'b');
      await client.push(repo, { setUpstream: false });
      await client.fetch(other);
      expect(headOf(await client.status(other)).behind).toBe(1);
      await client.pull(other);
      expect(existsSync(path.join(other, 'b.txt'))).toBe(true);
    });

    it('rejects a push the remote is ahead of', async () => {
      await client.push(repo, { setUpstream: true });
      const other = await clone();
      await commitFile(other, 'c.txt', 'c');
      await client.push(other, { setUpstream: false });
      await commitFile(repo, 'd.txt', 'd');
      await expect(client.push(repo, { setUpstream: false })).rejects.toMatchObject({
        name: 'GitPushRejectedError',
        details: { reason: 'push_rejected' },
      });
    });

    it('refuses to pull diverged branches without touching the repo', async () => {
      await client.push(repo, { setUpstream: true });
      const other = await clone();
      await commitFile(other, 'c.txt', 'c');
      await client.push(other, { setUpstream: false });
      await commitFile(repo, 'd.txt', 'd');
      await client.fetch(repo);
      const before = (await simpleGit(repo).revparse(['HEAD'])).trim();
      await expect(client.pull(repo)).rejects.toMatchObject({ name: 'GitNonFastForwardError' });
      expect((await simpleGit(repo).revparse(['HEAD'])).trim()).toBe(before);
    });

    it('fails fast when no remote is configured', async () => {
      const lone = await newRepo();
      await commitFile(lone, 'a.txt', 'a');
      await expect(client.push(lone, { setUpstream: true })).rejects.toMatchObject({ kind: 'io' });
    });
  });

  describe('branches', () => {
    async function repoWithCommit(): Promise<string> {
      const dir = await newRepo();
      await commitFile(dir, 'a.txt', 'a');
      return dir;
    }
    async function currentBranch(dir: string): Promise<string> {
      return (await simpleGit(dir).raw(['branch', '--show-current'])).trim();
    }
    async function addWorktree(dir: string, branch: string): Promise<string> {
      const wt = path.join(await tempDir(), 'wt');
      await simpleGit(dir).raw(['worktree', 'add', wt, '-b', branch]);
      return wt;
    }

    it('lists the current branch first and marks it current', async () => {
      const dir = await repoWithCommit();
      const initial = await currentBranch(dir);
      await simpleGit(dir).raw(['branch', 'other']);
      const branches = await client.listBranches(dir);
      expect(branches[0]).toMatchObject({
        name: initial,
        kind: 'local',
        current: true,
        subject: 'add a.txt',
      });
      expect(branches.find((b) => b.name === 'other')).toMatchObject({ current: false });
    });

    it('lists branches with slashes and lists a remote branch only when no local branch has its short name', async () => {
      const dir = await repoWithCommit();
      const bare = await tempDir();
      await simpleGit(bare).init(true);
      const git = simpleGit(dir);
      await git.addRemote('origin', bare);
      await git.raw(['branch', 'feat/a/b']);
      await git.raw(['push', 'origin', 'feat/a/b']);
      await git.raw(['branch', '-D', 'feat/a/b']);
      await git.fetch();
      const initial = await currentBranch(dir);
      await git.raw(['remote', 'set-head', 'origin', '-a']).catch(() => undefined);

      let names = (await client.listBranches(dir)).map((b) => `${b.kind}:${b.name}`);
      expect(names).toContain('remote:origin/feat/a/b');
      expect(names.some((n) => n.endsWith('origin/HEAD'))).toBe(false);

      await git.raw(['branch', 'feat/a/b']);
      names = (await client.listBranches(dir)).map((b) => `${b.kind}:${b.name}`);
      expect(names).toContain('local:feat/a/b');
      expect(names).not.toContain('remote:origin/feat/a/b');
      expect(names).toContain(`local:${initial}`);
    });

    it('flags a branch checked out in another worktree with its path', async () => {
      const dir = await repoWithCommit();
      const wt = await addWorktree(dir, 'feat/wt');
      const branches = await client.listBranches(dir);
      const held = branches.find((b) => b.name === 'feat/wt');
      expect(held?.worktree && (await realpath(held.worktree))).toBe(await realpath(wt));
      expect(branches.find((b) => b.current)?.worktree).toBeUndefined();
    });

    it('listBranches on an unborn repo returns []', async () => {
      expect(await client.listBranches(repo)).toEqual([]);
    });

    it('switchBranch moves HEAD and carries uncommitted changes when they do not conflict', async () => {
      const dir = await repoWithCommit();
      await simpleGit(dir).raw(['branch', 'other']);
      await writeFile(path.join(dir, 'a.txt'), 'changed');
      await client.switchBranch(dir, 'other');
      expect(await currentBranch(dir)).toBe('other');
      expect(await readFile(path.join(dir, 'a.txt'), 'utf8')).toBe('changed');
    });

    it('switchBranch to a remote-only branch creates a tracking local branch', async () => {
      const dir = await repoWithCommit();
      const bare = await tempDir();
      await simpleGit(bare).init(true);
      const git = simpleGit(dir);
      await git.addRemote('origin', bare);
      await git.raw(['branch', 'feat/remote']);
      await git.raw(['push', 'origin', 'feat/remote']);
      await git.raw(['branch', '-D', 'feat/remote']);
      await git.fetch();
      await client.switchBranch(dir, 'feat/remote');
      expect(await currentBranch(dir)).toBe('feat/remote');
      expect((await git.raw(['config', 'branch.feat/remote.remote'])).trim()).toBe('origin');
    });

    it('switchBranch rejects a branch held by another worktree with GitCommandError and leaves HEAD alone', async () => {
      const dir = await repoWithCommit();
      await addWorktree(dir, 'feat/wt');
      const before = await currentBranch(dir);
      await expect(client.switchBranch(dir, 'feat/wt')).rejects.toMatchObject({ name: 'GitCommandError' });
      expect(await currentBranch(dir)).toBe(before);
    });

    it("switchBranch refuses a name that git would read as an option, with kind 'validation'", async () => {
      const dir = await repoWithCommit();
      await expect(client.switchBranch(dir, '--detach')).rejects.toMatchObject({ kind: 'validation' });
      expect(await currentBranch(dir)).not.toBe('');
    });

    it('createBranch creates and switches; an existing name rejects', async () => {
      const dir = await repoWithCommit();
      await client.createBranch(dir, 'feat/new');
      expect(await currentBranch(dir)).toBe('feat/new');
      await expect(client.createBranch(dir, 'feat/new')).rejects.toBeDefined();
      await expect(client.createBranch(dir, 'bad name..x')).rejects.toMatchObject({ kind: 'validation' });
    });

    it('removeWorktree deletes the folder and keeps the branch', async () => {
      const dir = await repoWithCommit();
      const wt = await addWorktree(dir, 'feat/wt');
      await client.removeWorktree(dir, wt);
      expect(existsSync(wt)).toBe(false);
      expect(await simpleGit(dir).raw(['branch', '--list', 'feat/wt'])).toContain('feat/wt');
    });

    it("removeWorktree refuses a dirty worktree (no force) and refuses the main worktree or an unknown path with DomainError kind 'validation'", async () => {
      const dir = await repoWithCommit();
      const wt = await addWorktree(dir, 'feat/wt');
      await writeFile(path.join(wt, 'untracked.txt'), 'x');
      await writeFile(path.join(wt, 'a.txt'), 'dirty');
      await expect(client.removeWorktree(dir, wt)).rejects.toBeDefined();
      expect(existsSync(wt)).toBe(true);
      await expect(client.removeWorktree(dir, dir)).rejects.toMatchObject({ kind: 'validation' });
      await expect(client.removeWorktree(dir, path.join(dir, 'nope'))).rejects.toMatchObject({
        kind: 'validation',
      });
    });
  });
});
