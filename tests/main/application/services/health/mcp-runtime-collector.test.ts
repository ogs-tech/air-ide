import { describe, expect, it } from 'vitest';
import { McpRuntimeCollector } from '../../../../../src/main/application/services/health/mcp-runtime-collector.js';
import { FakeClaudeRuntimePort } from '../../../../../src/main/application/services/__fixtures__/fake-claude-runtime-port.js';
import { FixedClock } from '../../../../../src/main/infrastructure/clock/fixed-clock.js';

const FROZEN = new Date('2026-06-05T10:00:00.000Z');

const setup = (pluginServers: readonly string[] = []) => {
  const runtime = new FakeClaudeRuntimePort();
  const collector = new McpRuntimeCollector(runtime, new FixedClock(FROZEN), async () => new Set(pluginServers));
  return { runtime, collector };
};

const byTarget = (
  checks: Awaited<ReturnType<McpRuntimeCollector['collect']>>,
  target: string,
) => checks.find((c) => c.target === target);

describe('McpRuntimeCollector', () => {
  it('reports category mcp-runtime', () => {
    const { collector } = setup();
    expect(collector.category).toBe('mcp-runtime');
  });

  it('returns no checks when nothing is configured or logged', async () => {
    const { collector } = setup();
    await expect(collector.collect()).resolves.toEqual([]);
  });

  it('reports a configured server with no logs as ok', async () => {
    const { runtime, collector } = setup();
    runtime.seedServers([{ name: 'gmail', source: 'global' }]);

    const checks = await collector.collect();

    expect(checks).toHaveLength(1);
    expect(byTarget(checks, 'gmail')).toMatchObject({
      category: 'mcp-runtime',
      severity: 'ok',
      observedAt: FROZEN.toISOString(),
    });
  });

  it('maps a failing log session to an error check with remediation', async () => {
    const { runtime, collector } = setup();
    runtime.seedServers([{ name: 'gmail', source: 'global' }]);
    runtime.seedRuntimeLogs([{ server: 'gmail', state: 'error', detail: 'timed out' }]);

    const check = byTarget(await collector.collect(), 'gmail');

    expect(check).toMatchObject({
      severity: 'error',
      cause: 'runtime-failed',
      detail: 'timed out',
      remediation: expect.stringContaining('restart'),
    });
  });

  it('includes servers seen only in logs (not in config)', async () => {
    const { runtime, collector } = setup();
    runtime.seedRuntimeLogs([{ server: 'orphan', state: 'warning' }]);

    const check = byTarget(await collector.collect(), 'orphan');
    expect(check?.severity).toBe('warning');
  });

  it.each(['ide', 'claude-ai-Google-Calendar'])(
    'treats the Claude-managed server %s as informational even when its logs fail',
    async (name) => {
      const { runtime, collector } = setup();
      runtime.seedRuntimeLogs([{ server: name, state: 'error', detail: 'Failed to connect' }]);

      const check = byTarget(await collector.collect(), name);

      expect(check).toMatchObject({ severity: 'ok', title: `MCP "${name}" managed by Claude`, detail: 'Failed to connect' });
      expect(check?.remediation).toBeUndefined();
    },
  );

  it('never reports the app’s own server, which only runs inside a session', async () => {
    const { runtime, collector } = setup();
    runtime.seedRuntimeLogs([
      { server: 'plugin:air:ide', state: 'error' },
      { server: 'plugin-air-ide', state: 'error' },
    ]);
    expect(await collector.collect()).toEqual([]);
  });

  it('ignores logs left by a plugin that is not installed, keeping those of an installed one', async () => {
    const { runtime, collector } = setup(['plugin-figma-figma']);
    runtime.seedRuntimeLogs([
      { server: 'plugin-serena-serena', state: 'warning' },
      { server: 'plugin-figma-figma', state: 'error' },
    ]);

    const checks = await collector.collect();

    expect(checks.map((c) => c.target)).toEqual(['plugin-figma-figma']);
  });
});
