import type { IpcHandlers } from './dispatcher.js';
import { describeAgentPlugin } from '../application/agent-plugin.js';

export function buildAgentPluginHandlers(): IpcHandlers {
  return {
    'agentPlugin.get': async () => describeAgentPlugin(),
  };
}
