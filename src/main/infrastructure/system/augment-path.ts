/**
 * Where Homebrew (Apple silicon, then Intel) installs CLIs such as `git` and
 * `claude`. A packaged macOS app launched from Finder or the Dock inherits
 * launchd's minimal PATH (`/usr/bin:/bin:/usr/sbin:/sbin`), which has none of
 * them — `/usr/bin/git` is only the Xcode CLT shim.
 */
const HOME_BIN_DIR = '.local/bin';
const MAC_EXTRA_BIN_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];

/**
 * Appends the usual user bin dirs missing from `current` on macOS. Appended,
 * not prepended, so a PATH inherited from a terminal (`npm run dev`) keeps its
 * own precedence. When `home` is given, `~/.local/bin` is added too: it is where
 * the native `claude` installer puts the CLI. Other platforms are returned unchanged.
 */
export function augmentPath(
  current: string | undefined,
  platform: NodeJS.Platform,
  home?: string,
): string | undefined {
  if (platform !== 'darwin') return current;
  const entries = (current ?? '').split(':').filter((e) => e.length > 0);
  const wanted = home === undefined ? MAC_EXTRA_BIN_DIRS : [`${home}/${HOME_BIN_DIR}`, ...MAC_EXTRA_BIN_DIRS];
  const missing = wanted.filter((dir) => !entries.includes(dir));
  return [...entries, ...missing].join(':');
}
