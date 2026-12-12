/** macOS takes the app icon from the Dock, so only other platforms set it on the window. */
export function windowIconOptions(platform: NodeJS.Platform, iconPath: string): { icon?: string } {
  return platform === 'darwin' ? {} : { icon: iconPath };
}

/** `app.dock` is undefined off macOS. */
export function applyDockIcon(
  dock: { setIcon(path: string): void } | undefined,
  iconPath: string,
): void {
  dock?.setIcon(iconPath);
}
