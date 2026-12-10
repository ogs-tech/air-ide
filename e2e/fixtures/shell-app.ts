import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { launchApp, seedGitWorkspace, seedWorkspaceRegistry, writeFile, type AppSession } from './app.js';

/** The "acme-api" git workspace (branch `main`, two uncommitted files) opened at launch — the shell specs' common start. */
export function launchShellApp(): Promise<AppSession> {
  return launchApp({
    seed: (home) => {
      const root = join(home, 'Projects', 'acme-api');
      seedGitWorkspace(root);
      seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], 'acme');
    },
  });
}

/** Width in px of a panel/card; a collapsed panel stays in the DOM at width 0. */
export async function widthOf(session: AppSession, testId: string): Promise<number> {
  return (await session.page.getByTestId(testId).boundingBox())?.width ?? 0;
}

const GIT_ENV = {
  GIT_AUTHOR_NAME: 'Ada Dev',
  GIT_AUTHOR_EMAIL: 'ada@example.com',
  GIT_COMMITTER_NAME: 'Ada Dev',
  GIT_COMMITTER_EMAIL: 'ada@example.com',
};

/** A repo on `branch` with one commit; `dirty` adds an uncommitted `<name>.txt`; `ahead` publishes to a local bare remote, then commits once more. */
function seedRepo(root: string, name: string, branch: string, opts: { dirty?: boolean; ahead?: boolean } = {}): void {
  const git = (...args: string[]): void => void execFileSync('git', args, { cwd: root, env: { ...process.env, ...GIT_ENV } });
  writeFile(join(root, 'README.md'), `# ${name}\n`);
  git('init', '-q', '-b', branch);
  git('add', '.');
  git('commit', '-q', '-m', 'Initial commit');
  if (opts.ahead) {
    const remote = `${root}-remote.git`;
    execFileSync('git', ['init', '-q', '--bare', remote]);
    git('remote', 'add', 'origin', remote);
    git('push', '-q', '-u', 'origin', branch);
    writeFile(join(root, 'ahead.txt'), 'local only\n');
    git('add', '.');
    git('commit', '-q', '-m', 'Local commit');
  }
  if (opts.dirty) writeFile(join(root, `${name}.txt`), 'uncommitted\n');
}

/** A three-folder workspace: `alpha` clean on main, `beta` dirty + one commit ahead on develop, `gamma` dirty on next. */
export function launchMultiRepoApp(): Promise<AppSession> {
  return launchApp({
    seed: (home) => {
      const base = join(home, 'Projects', 'suite');
      const [alpha, beta, gamma] = ['alpha', 'beta', 'gamma'].map((n) => join(base, n)) as [string, string, string];
      seedRepo(alpha, 'alpha', 'main');
      seedRepo(beta, 'beta', 'develop', { dirty: true, ahead: true });
      seedRepo(gamma, 'gamma', 'next', { dirty: true });
      seedWorkspaceRegistry(home, [{ id: 'suite', name: 'suite', rootPath: alpha, extraFolders: [beta, gamma] }], 'suite');
    },
  });
}
