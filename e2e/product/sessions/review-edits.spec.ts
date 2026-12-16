import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from '../../fixtures/app.js';
import { useSessionsApp } from '../../fixtures/sessions-app.js';

// Journey: the agent proposes an edit, the diff opens in the Workbench, the developer answers it.

const app = useSessionsApp();
const { call, type } = app;

interface Snapshot {
  sessionId: string;
  status: string;
  activity?: string;
  pendingReviews?: { id: string }[];
}
const list = () => call<Snapshot[]>('session.list');
const find = async (id: string) => (await list()).find((s) => s.sessionId === id);
const page = () => app.session.page;

const read = (name: string) => readFileSync(join(app.acmeRoot, name), 'utf8');
const sessionTab = (id: string) => page().getByTestId(`workbench-tab-session:${id}`);
const reviewTab = (id: string) => page().getByTestId(`workbench-tab-review:${id}`);

/** A session with a readable title, opened from its row so its tab is in front. */
const openSession = async (title: string): Promise<string> => {
  const s = await app.idle('acme');
  await type(s.sessionId, `${title}\r`);
  const row = page().getByTestId(`tree-session-${s.sessionId}`);
  await expect(row).toContainText(title, { timeout: 15_000 });
  await row.click();
  await expect(sessionTab(s.sessionId)).toHaveAttribute('data-active', 'true');
  return s.sessionId;
};

const propose = async (sessionId: string, name: string): Promise<string> => {
  writeFile(join(app.acmeRoot, name), 'total = one\n');
  await type(sessionId, `edit ${name} one two\r`);
  await expect.poll(async () => (await find(sessionId))?.pendingReviews?.length ?? 0).toBe(1);
  return (await find(sessionId))!.pendingReviews![0]!.id;
};

test.describe('Sessions › reviewing an edit', () => {
  test('The diff opens in front, and Aceitar applies it', async () => {
    const id = await openSession('Ajustar o total');
    const review = await propose(id, 'accept.txt');

    await expect(reviewTab(review)).toHaveAttribute('data-active', 'true');
    await expect(reviewTab(review)).toContainText('Revisão: accept.txt');
    await expect(page().getByTestId('git-diff')).toContainText('total = two');
    expect(read('accept.txt')).toBe('total = one\n');

    await page().getByTestId('review-tab').getByRole('button', { name: 'Aceitar' }).click();
    await expect.poll(() => read('accept.txt')).toBe('total = two\n');
    await expect(reviewTab(review)).toHaveCount(0);
    await expect(sessionTab(id)).toHaveAttribute('data-active', 'true');
  });

  test('A closed diff reopens from the session row', async () => {
    const id = await openSession('Fechar e reabrir o diff');
    const review = await propose(id, 'reopen.txt');
    await page().getByTestId(`workbench-tab-close-review:${review}`).click();
    await expect(reviewTab(review)).toHaveCount(0);

    await page().getByTestId(`tree-session-${id}-review`).click();
    await expect(reviewTab(review)).toHaveAttribute('data-active', 'true');
    await page().getByTestId('review-tab').getByRole('button', { name: 'Recusar' }).click();
    await expect(reviewTab(review)).toHaveCount(0);
    expect(read('reopen.txt')).toBe('total = one\n');
  });

  test('A session that is not in front does not take the focus', async () => {
    const background = await openSession('Sessão em segundo plano');
    const front = await openSession('Sessão em foco');
    const review = await propose(background, 'background.txt');

    await expect(reviewTab(review)).toBeVisible();
    await expect(reviewTab(review)).not.toHaveAttribute('data-active', 'true');
    await expect(sessionTab(front)).toHaveAttribute('data-active', 'true');
    await call('review.answer', { reviewId: review, decision: 'reject' });
    await expect(reviewTab(review)).toHaveCount(0);
  });

  test('/clear removes the review and leaves the file alone', async () => {
    const id = await openSession('Limpar a conversa');
    const review = await propose(id, 'clear.txt');
    await type(id, '/clear\r');
    await expect(reviewTab(review)).toHaveCount(0);
    expect(read('clear.txt')).toBe('total = one\n');
  });

  test('Encerrar and then Apagar remove the review and leave the file alone', async () => {
    const id = await openSession('Encerrar durante a revisão');
    const review = await propose(id, 'stop.txt');
    const row = page().getByTestId(`tree-session-${id}`);
    await row.hover();
    await page().getByTestId(`tree-session-stop-${id}`).click();
    await expect.poll(async () => (await find(id))?.status).toBe('exited');
    await expect(reviewTab(review)).toHaveCount(0);

    await page().getByTestId('sessions-filter-exited').click();
    await row.hover();
    await page().getByTestId(`tree-session-remove-${id}`).click();
    await expect(row).toHaveCount(0);
    await expect(reviewTab(review)).toHaveCount(0);
    expect(read('stop.txt')).toBe('total = one\n');
    // Leave the list as the next test expects it.
    await page().getByTestId('sessions-filter-exited').click();
  });

  test('Switching to Início and back keeps the review pending and answerable', async () => {
    const id = await openSession('Trocar de escopo');
    const review = await propose(id, 'scope.txt');

    await page().getByTestId('nav-home').click();
    await expect(reviewTab(review)).toHaveCount(0);
    expect((await find(id))?.pendingReviews).toHaveLength(1);

    await page().getByTestId('context-switcher').click();
    await page().getByTestId('context-switcher-recent-acme').click();
    await page().getByTestId(`tree-session-${id}-review`).click();
    await expect(reviewTab(review)).toHaveAttribute('data-active', 'true');
    await page().getByTestId('review-tab').getByRole('button', { name: 'Aceitar' }).click();
    await expect.poll(() => read('scope.txt')).toBe('total = two\n');
  });
});
