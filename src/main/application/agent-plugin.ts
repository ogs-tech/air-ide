/**
 * The static contents of the `air` plugin each channel is started with (`--plugin-dir`). Nothing here varies per
 * session: the scripts and the session directory arrive as env vars on the PTY.
 */
import {
  AGENT_PLUGIN_NAME,
  AGENT_PLUGIN_SERVER,
  BRIDGE_BIN_ENV,
  BRIDGE_DIR_ENV,
  BRIDGE_NODE_ENV,
  REVIEW_HOOK_TIMEOUT_S,
  type BridgeChannel,
} from '../../shared/ide-bridge.js';
import { APP_SKILL_NAMES } from '../../shared/app-skills.js';
import { agentSkillFile } from './agent-skills.js';
import { parseEntityFile } from './entity/entity-serializer.js';
import type { AgentPluginHook, AgentPluginInfo } from '../../shared/agent-plugin-info.js';
import type { EntitySource, Skill } from '../../shared/entity.js';

/** `|| exit 2`: Claude treats any other failure code as "carry on". */
const hookCommand = (channel: BridgeChannel): string =>
  `ELECTRON_RUN_AS_NODE=1 "$${BRIDGE_NODE_ENV}" "$${BRIDGE_BIN_ENV}/review-hook.js" ${channel} || exit 2`;

const toJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const manifest = toJson({ name: AGENT_PLUGIN_NAME, version: '1.0.0', description: 'Edit review, editor tools and contextual skills for AIR IDE sessions.' });

function mcpConfig(expand: (name: string) => string): string {
  return toJson({
    mcpServers: {
      [AGENT_PLUGIN_SERVER]: {
        command: expand(BRIDGE_NODE_ENV),
        args: [`${expand(BRIDGE_BIN_ENV)}/mcp-server.js`],
        env: { ELECTRON_RUN_AS_NODE: '1', [BRIDGE_DIR_ENV]: expand(BRIDGE_DIR_ENV) },
      },
    },
  });
}

const skillFiles = (channel: BridgeChannel): Record<string, string> =>
  Object.fromEntries(APP_SKILL_NAMES.map((name) => agentSkillFile(channel, name)).map((f) => [f.path, f.content]));

/** Relative path → content. */
export function agentPluginFiles(channel: BridgeChannel): Record<string, string> {
  if (channel === 'claude') {
    const hook = { type: 'command', command: hookCommand(channel), timeout: REVIEW_HOOK_TIMEOUT_S };
    return {
      '.claude-plugin/plugin.json': manifest,
      'hooks/hooks.json': toJson({ hooks: { PreToolUse: [{ matcher: 'Edit|MultiEdit|Write', hooks: [hook] }] } }),
      '.mcp.json': mcpConfig((name) => `\${${name}}`),
      ...skillFiles(channel),
    };
  }
  const hook = { command: hookCommand(channel), matcher: 'Write', timeout: REVIEW_HOOK_TIMEOUT_S, failClosed: true };
  const mcp = mcpConfig((name) => `\${env:${name}}`);
  return {
    '.cursor-plugin/plugin.json': manifest,
    'hooks/hooks.json': toJson({ version: 1, hooks: { preToolUse: [hook] } }),
    'mcp.json': mcp,
    '.mcp.json': mcp,
    ...skillFiles(channel),
  };
}

/** The plugin's items once each (not per channel), read back from the Claude files so the listing cannot drift. */
export function describeAgentPlugin(): AgentPluginInfo {
  const files = agentPluginFiles('claude');
  const source = { kind: 'plugin', pluginId: AGENT_PLUGIN_NAME, provenance: 'app' } as const satisfies EntitySource;
  // The prefix keeps these apart from a user's own `commit` and from Claude's built-in `ide`.
  const urn = (kind: string, name: string): string => `urn:${kind}:${AGENT_PLUGIN_NAME}:${name}`;

  const skills = APP_SKILL_NAMES.map((name): Skill => {
    const { path, content } = agentSkillFile('claude', name);
    const parsed = parseEntityFile({ kind: 'skill', name, raw: content, source }) as Skill;
    return { ...parsed, urn: urn('skill', name), scopes: ['personal'], ext: { ...parsed.ext, path } };
  });

  const server = (JSON.parse(files['.mcp.json'] ?? '{}') as { mcpServers: Record<string, Record<string, unknown>> }).mcpServers;
  const entries = (JSON.parse(files['hooks/hooks.json'] ?? '{}') as {
    hooks: Record<string, Array<{ matcher: string; hooks: AgentPluginHook['handler'][] }>>;
  }).hooks;

  return {
    skills,
    mcps: Object.entries(server).map(([name, def]) => ({
      id: urn('mcp', name),
      name,
      transport: 'stdio',
      def,
      scope: 'plugin',
      source,
      enabled: true,
    })),
    hooks: Object.entries(entries).flatMap(([event, matchers]) =>
      matchers.flatMap(({ matcher, hooks }) =>
        hooks.map((handler) => ({ id: urn('hook', 'review'), event, matcher, handler, source })),
      ),
    ),
  };
}
