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

/** `|| exit 2`: Claude treats any other failure code as "carry on". */
const hookCommand = (channel: BridgeChannel): string =>
  `ELECTRON_RUN_AS_NODE=1 "$${BRIDGE_NODE_ENV}" "$${BRIDGE_BIN_ENV}/review-hook.js" ${channel} || exit 2`;

const toJson = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

const manifest = toJson({ name: AGENT_PLUGIN_NAME, version: '1.0.0', description: 'Edit review and editor tools for AIR IDE sessions.' });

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

/** Relative path → content. */
export function agentPluginFiles(channel: BridgeChannel): Record<string, string> {
  if (channel === 'claude') {
    const hook = { type: 'command', command: hookCommand(channel), timeout: REVIEW_HOOK_TIMEOUT_S };
    return {
      '.claude-plugin/plugin.json': manifest,
      'hooks/hooks.json': toJson({ hooks: { PreToolUse: [{ matcher: 'Edit|MultiEdit|Write', hooks: [hook] }] } }),
      '.mcp.json': mcpConfig((name) => `\${${name}}`),
    };
  }
  const hook = { command: hookCommand(channel), matcher: 'Write', timeout: REVIEW_HOOK_TIMEOUT_S, failClosed: true };
  const mcp = mcpConfig((name) => `\${env:${name}}`);
  return {
    '.cursor-plugin/plugin.json': manifest,
    'hooks/hooks.json': toJson({ version: 1, hooks: { preToolUse: [hook] } }),
    'mcp.json': mcp,
    '.mcp.json': mcp,
  };
}
