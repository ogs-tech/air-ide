import { describe, expect, it } from 'vitest';
import { buildAgentPluginHandlers } from '../../../src/main/ipc/agent-plugin-handlers.js';
import { describeAgentPlugin } from '../../../src/main/application/agent-plugin.js';

describe('agentPlugin handlers', () => {
  it('agentPlugin.get answers what the app’s plugin ships', async () => {
    await expect(buildAgentPluginHandlers()['agentPlugin.get']!({})).resolves.toEqual(describeAgentPlugin());
  });
});
