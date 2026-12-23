import type { Page } from '@playwright/test';

/** Runs a row's action the way a user does: hover it, open its ⋯, pick the item. */
export async function rowAction(page: Page, sessionId: string, action: 'stop' | 'remove'): Promise<void> {
  await page.getByTestId(`tree-session-${sessionId}`).hover();
  await page.getByTestId(`row-actions-tree-session-${sessionId}-btn`).click();
  await page.getByTestId(`row-context-menu-${action}`).click();
}
