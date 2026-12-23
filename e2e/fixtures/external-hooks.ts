import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The hook commands the app installed in `<home>/.claude/settings.json`, by event — as Claude Code would find them. */
export function installedHooks(home: string): Record<string, string> {
  const settings = JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8')) as {
    hooks: Record<string, Array<{ hooks: Array<{ command: string }> }>>;
  };
  const found: Record<string, string> = {};
  for (const [event, groups] of Object.entries(settings.hooks)) {
    const command = groups
      .flatMap((g) => g.hooks)
      .find((h) => h.command.includes('external-enabled'))?.command;
    if (command) found[event] = command;
  }
  return found;
}

/** Fires one Claude hook the way the CLI does: the command in a shell, the event JSON on stdin. */
export function fireHook(
  home: string,
  hooks: Record<string, string>,
  event: string,
  sessionId: string,
  extra: Record<string, unknown> = {},
): void {
  const command = hooks[event];
  if (!command) throw new Error(`hook ${event} was not installed`);
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env))
    if (v !== undefined && k !== 'AIR_IDE_SIGNAL_FILE') env[k] = v;
  env.HOME = home;
  execFileSync('sh', ['-c', command], { input: JSON.stringify({ session_id: sessionId, ...extra }), env });
}
