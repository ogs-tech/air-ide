/** The names the Claude runtime reports a plugin's server under: `plugin:<plugin>:<server>`, or its hyphenated CLI form. */
export function runtimeAliases(s: { pluginId: string; name: string }): string[] {
  return [`plugin:${s.pluginId}:${s.name}`, `plugin-${s.pluginId}-${s.name}`];
}

/** Whether the runtime name belongs to some plugin, installed or not. */
export function isPluginRuntimeName(name: string): boolean {
  return name.startsWith('plugin:') || name.startsWith('plugin-');
}

/**
 * Claude's runtime caches also name servers of plugins the app knows nothing about — synced from claude.ai /
 * Claude Desktop, or already uninstalled. The user can neither see nor fix those here, so they are not reported.
 */
export function isForeignPluginServer(name: string, installed: ReadonlySet<string>): boolean {
  return isPluginRuntimeName(name) && !installed.has(name);
}
