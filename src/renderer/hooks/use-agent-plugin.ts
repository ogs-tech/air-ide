import { useQuery } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import type { AgentPluginInfo } from '../../shared/agent-plugin-info.js';

/** What the app's own plugin ships. It is part of the build, so it is read once. */
export function useAgentPlugin(): AgentPluginInfo | undefined {
  const { data } = useQuery({
    queryKey: ['agent-plugin'],
    queryFn: async () => (await callIpc<AgentPluginInfo | undefined>('agentPlugin.get', {})) ?? null,
    staleTime: Infinity,
  });
  return Array.isArray((data as Partial<AgentPluginInfo> | null | undefined)?.skills) ? (data as AgentPluginInfo) : undefined;
}
