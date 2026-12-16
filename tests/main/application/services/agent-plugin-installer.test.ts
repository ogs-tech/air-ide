import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AgentPluginInstaller } from '../../../../src/main/application/services/agent-plugin-installer.js';
import { NodeFsAdapter } from '../../../../src/main/infrastructure/filesystem/node-fs-adapter.js';

describe('AgentPluginInstaller', () => {
  let base: string;
  beforeEach(async () => {
    base = await mkdtemp(join(tmpdir(), 'agent-plugin-'));
  });
  afterEach(async () => {
    await rm(base, { recursive: true, force: true });
  });

  it('writes one plugin folder per channel, replacing whatever an older app left there', async () => {
    const installer = new AgentPluginInstaller(new NodeFsAdapter(), base);
    expect(installer.dirFor('claude')).toBe(join(base, 'claude', 'air'));
    await installer.install();
    const stale = join(installer.dirFor('claude'), 'stale');
    await writeFile(stale, 'x');
    await installer.install();
    await expect(stat(stale)).rejects.toThrow();
    for (const channel of ['claude', 'cursor'] as const) {
      await expect(readFile(join(installer.dirFor(channel), 'hooks', 'hooks.json'), 'utf8')).resolves.toContain('review-hook.js');
    }
  });
});
