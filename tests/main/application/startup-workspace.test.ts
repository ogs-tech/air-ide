import { describe, it, expect, vi } from 'vitest';
import { resolveStartupWorkspace } from '../../../src/main/application/startup-workspace.js';
import { WorkspaceService } from '../../../src/main/application/services/workspace-service.js';
import { InMemoryWorkspaceRegistry } from '../../../src/main/infrastructure/workspace/in-memory-workspace-registry.js';
import { FixedClock } from '../../../src/main/infrastructure/clock/fixed-clock.js';

const setup = () => {
  const dirs: Record<string, string> = { '/home/u': '/home/u', '/repos/acme': '/repos/acme' };
  const registry = new InMemoryWorkspaceRegistry();
  const bootstrap = { create: vi.fn().mockResolvedValue(undefined) };
  const service = new WorkspaceService(registry, new FixedClock(new Date('2026-12-23T10:00:00.000Z')), bootstrap, '/home/u', {
    realDirectory: async (path) => dirs[path] ?? null,
  });
  return { service, registry, bootstrap, dirs };
};

describe('resolveStartupWorkspace', () => {
  it('reopens a healthy active workspace', async () => {
    const { service } = setup();
    const ws = await service.open('/repos/acme');
    expect(await resolveStartupWorkspace(service)).toEqual({ active: ws, missingId: null });
  });

  it('starts at Início, recreating nothing, when a folder of the active workspace is missing', async () => {
    const { service, registry, bootstrap, dirs } = setup();
    const ws = await service.open('/repos/acme');
    delete dirs['/repos/acme'];
    bootstrap.create.mockClear();
    expect(await resolveStartupWorkspace(service)).toEqual({ active: null, missingId: ws.id });
    expect((await registry.load())?.activeWorkspaceId).toBeNull();
    expect(bootstrap.create).not.toHaveBeenCalled();
  });

  it('is Início with nothing to report when nothing was open', async () => {
    const { service } = setup();
    expect(await resolveStartupWorkspace(service)).toEqual({ active: null, missingId: null });
  });
});
