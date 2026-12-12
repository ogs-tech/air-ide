import { useRunLaunchConfig } from './use-launch-configs.js';
import { useFolderRouting } from './use-folder-routing.js';
import { pushLaunchRecent, type LaunchEntry } from '../lib/launch-picker.js';
import type { TerminalSnapshot } from '../../shared/terminal.js';

/**
 * Starts a launch config: passes `folder` only in a multi-folder workspace, remembers the run as a recent,
 * and hands the new terminal to the caller. Shared by the Overview card and the Terminais launch group.
 */
export function useLaunchRunner(
  workspaceId: string,
  onOpenTerminal: (terminal: TerminalSnapshot) => void,
  onError: (message: string) => void,
): (entry: LaunchEntry) => void {
  const routing = useFolderRouting();
  const runConfig = useRunLaunchConfig();
  return (entry) =>
    runConfig.mutate(
      { configName: entry.config.name, ...(routing.multi ? { folder: entry.folder } : {}) },
      {
        onSuccess: (terminal) => {
          pushLaunchRecent(workspaceId, { folder: entry.folder, name: entry.config.name });
          onOpenTerminal(terminal);
        },
        onError: (err) => onError(err instanceof Error ? err.message : String(err)),
      },
    );
}
