import { dirname, join } from 'node:path';
import { AGENT_PLUGIN_NAME, type BridgeChannel } from '../../../shared/ide-bridge.js';
import { agentPluginFiles } from '../agent-plugin.js';
import type { WritableFileSystemPort } from '../ports/writable-filesystem-port.js';

const CHANNELS_WITH_PLUGIN: readonly BridgeChannel[] = ['claude', 'cursor'];

/** Writes the `air` plugin folders under the app's own data dir — never into the user's `~/.claude` or `~/.cursor`. */
export class AgentPluginInstaller {
  constructor(
    private readonly fs: Pick<WritableFileSystemPort, 'mkdir' | 'writeFile' | 'remove'>,
    private readonly baseDir: string,
  ) {}

  dirFor(channel: BridgeChannel): string {
    return join(this.baseDir, channel, AGENT_PLUGIN_NAME);
  }

  async install(): Promise<void> {
    for (const channel of CHANNELS_WITH_PLUGIN) {
      const dir = this.dirFor(channel);
      await this.fs.remove(dir);
      for (const [path, content] of Object.entries(agentPluginFiles(channel))) {
        const file = join(dir, path);
        await this.fs.mkdir(dirname(file), { recursive: true });
        await this.fs.writeFile(file, content);
      }
    }
  }
}
