/** What the app's own `air` plugin ships, as Customizações lists it (`agentPlugin.get`). */
import type { Skill } from './entity.js';
import type { McpServer } from './mcp.js';

/** Display name and tree key. Plugin ids are lowercase, so no installed plugin can have it. */
export const AGENT_PLUGIN_TITLE = 'AIR';

export interface AgentPluginHook {
  id: string;
  event: string;
  matcher: string;
  handler: { type: 'command'; command: string; timeout: number };
  source: { kind: 'plugin'; pluginId: string };
}

export interface AgentPluginInfo {
  skills: Skill[];
  mcps: McpServer[];
  hooks: AgentPluginHook[];
}
