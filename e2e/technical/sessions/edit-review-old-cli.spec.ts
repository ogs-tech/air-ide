import { expect, test } from '@playwright/test';
import { join } from 'node:path';
import { launchApp, seedGitWorkspace, seedWorkspaceRegistry, type AppSession } from '../../fixtures/app.js';

// Its own file: it needs an app launched against a CLI too old for the app's plugin.

test.describe('Sessions › edit review protocol › a CLI without --plugin-dir', () => {
  let old: AppSession;

  test.beforeAll(async () => {
    old = await launchApp({
      cli: { claude: { signedIn: true, interactive: true, pluginDir: false } },
      seed: (home) => {
        const root = join(home, 'Projects', 'acme-api');
        seedGitWorkspace(root);
        seedWorkspaceRegistry(home, [{ id: 'acme', name: 'acme-api', rootPath: root }], 'acme');
      },
    });
  });
  test.afterAll(async () => {
    await old?.close();
  });

  test('still starts, and says it has no review', async () => {
    const s = await old.call<{ sessionId: string }>('session.spawn', { anchor: { kind: 'workspace', workspaceId: 'acme' }, harness: 'claude' });
    const snapshot = async () => (await old.call<{ sessionId: string; activity?: string; reviewAvailable?: boolean }[]>('session.list')).find((x) => x.sessionId === s.sessionId);
    await expect.poll(async () => (await snapshot())?.activity).toBe('idle');
    expect((await snapshot())?.reviewAvailable).toBeUndefined();
  });
});
