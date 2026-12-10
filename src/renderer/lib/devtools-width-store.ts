// App-wide (not per tab) width of the DevTools dock inside a browser tab, remembered across restarts.

export const DEVTOOLS_WIDTH_KEY = 'air.devtools.width';
export const DEVTOOLS_DEFAULT_WIDTH = 420;
export const DEVTOOLS_MIN_WIDTH = 280;
const MAX_FRACTION = 0.7;

export function getDevToolsWidth(): number {
  const raw = localStorage.getItem(DEVTOOLS_WIDTH_KEY);
  const value = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : DEVTOOLS_DEFAULT_WIDTH;
}

export function setDevToolsWidth(px: number): void {
  localStorage.setItem(DEVTOOLS_WIDTH_KEY, String(Math.round(px)));
}

/** Keeps the dock between its minimum and 70% of the container (the minimum wins in a tiny container). */
export function clampDevToolsWidth(px: number, containerWidth: number): number {
  return Math.max(DEVTOOLS_MIN_WIDTH, Math.min(px, Math.floor(containerWidth * MAX_FRACTION)));
}
