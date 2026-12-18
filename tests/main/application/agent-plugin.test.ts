import { execFile } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { agentPluginFiles, describeAgentPlugin } from '../../../src/main/application/agent-plugin.js';
import { isAppSource } from '../../../src/shared/entity.js';

interface PluginFile {
  name?: string;
  version?: number;
  hooks: { PreToolUse: Array<{ matcher: string; hooks: Array<{ command: string }> }>; preToolUse: Array<{ command: string }> };
  mcpServers: { ide: { command: string } };
}

const json = (channel: 'claude' | 'cursor', file: string) => JSON.parse(agentPluginFiles(channel)[file] ?? 'null') as PluginFile;

const exitCode = (command: string) =>
  new Promise<number>((resolve) => {
    execFile('sh', ['-c', command], { env: { AIR_IDE_NODE: '/nope/node' } }, (err) => resolve((err?.code as number | undefined) ?? 0));
  });

describe('describeAgentPlugin', () => {
  it('describes each item once, read-only, under its own urn', () => {
    const air = describeAgentPlugin();
    expect(air.skills.map((s) => [s.urn, s.name, s.explicitOnly])).toEqual([
      ['urn:skill:air:commit', 'commit', true],
      ['urn:skill:air:instructions', 'instructions', true],
    ]);
    expect(air.mcps.map((m) => m.name)).toEqual(['ide']);
    expect(air.mcps[0]?.health).toBeUndefined();
    expect(air.hooks.map((h) => h.event)).toEqual(['PreToolUse']);
    expect(air.skills.every((s) => isAppSource(s.source))).toBe(true);
    expect(air.skills[0]?.content).toMatch(/^Prepare one commit/);
    expect(air.skills[0]?.file?.path).toMatch(/commit/);
    expect(air.skills[0]?.file?.content).toContain('Prepare one commit');
    expect(air.skills[0]?.ext ?? {}).not.toHaveProperty('path');
  });
});

describe('agentPluginFiles', () => {
  it('lays out the Claude plugin', () => {
    expect(Object.keys(agentPluginFiles('claude')).sort()).toEqual([
      '.claude-plugin/plugin.json',
      '.mcp.json',
      'hooks/hooks.json',
      'skills/commit/SKILL.md',
      'skills/instructions/SKILL.md',
    ]);
    expect(json('claude', '.claude-plugin/plugin.json').name).toBe('air');
    const entry = json('claude', 'hooks/hooks.json').hooks.PreToolUse[0]!;
    expect(entry.matcher).toBe('Edit|MultiEdit|Write');
    expect(entry.hooks[0]).toMatchObject({ type: 'command', timeout: 3900 });
    expect(json('claude', '.mcp.json').mcpServers.ide).toEqual({
      command: '${AIR_IDE_NODE}',
      args: ['${AIR_IDE_BRIDGE_BIN}/mcp-server.js'],
      env: { ELECTRON_RUN_AS_NODE: '1', AIR_IDE_BRIDGE_DIR: '${AIR_IDE_BRIDGE_DIR}' },
    });
  });

  it('lays out the Cursor plugin, failing closed', () => {
    expect(Object.keys(agentPluginFiles('cursor')).sort()).toEqual([
      '.cursor-plugin/plugin.json',
      '.mcp.json',
      'hooks/hooks.json',
      'mcp.json',
      'skills/air-commit/SKILL.md',
      'skills/air-instructions/SKILL.md',
    ]);
    const hooks = json('cursor', 'hooks/hooks.json');
    expect(hooks.version).toBe(1);
    expect(hooks.hooks.preToolUse[0]).toMatchObject({ matcher: 'Write', timeout: 3900, failClosed: true });
    expect(agentPluginFiles('cursor')['mcp.json']).toBe(agentPluginFiles('cursor')['.mcp.json']);
    expect(json('cursor', 'mcp.json').mcpServers.ide.command).toBe('${env:AIR_IDE_NODE}');
  });

  it('exits 2 when the hook cannot run at all, which both CLIs treat as a block', async () => {
    for (const [channel, command] of [
      ['claude', json('claude', 'hooks/hooks.json').hooks.PreToolUse[0]!.hooks[0]!.command],
      ['cursor', json('cursor', 'hooks/hooks.json').hooks.preToolUse[0]!.command],
    ] as const) {
      expect(command).toContain(`review-hook.js" ${channel} || exit 2`);
      expect(await exitCode(command)).toBe(2);
    }
  });
});
