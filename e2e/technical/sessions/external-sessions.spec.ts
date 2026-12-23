import { test } from '@playwright/test';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, launchApp, type AppSession } from '../../fixtures/app.js';
import { fireHook, installedHooks } from '../../fixtures/external-hooks.js';

// External sessions (Claude running in the user's own terminal), end to end:
// the REAL hook commands the app installed into ~/.claude/settings.json run in
// a shell with the CLI's stdin JSON, append to ~/.air-ide/signals/external,
// and the app's watcher → service → IPC reports the state. Isolated by a temp HOME.

interface ExternalSessionDto {
  id: string;
  cwd: string | null;
  closed: boolean;
  precision: 'measured' | 'estimated';
  activity: 'idle' | 'working' | 'needs-input';
  attention?: { kind: string };
}
interface StateDto {
  consent: 'unset' | 'exact' | 'estimated';
  hooksInstalled: { claude: boolean };
  sessions: ExternalSessionDto[];
}

let session: AppSession;
let home: string;
let hooks: Record<string, string>;

const CWD = '/tmp/e2e-project';

const call = <T>(method: string, params?: unknown): Promise<T> => session.call<T>(method, params);

const state = (): Promise<StateDto> => call<StateDto>('externalSession.state');
const sessions = async (): Promise<ExternalSessionDto[]> => (await state()).sessions;
const byId = async (id: string): Promise<ExternalSessionDto | undefined> =>
  (await sessions()).find((s) => s.id === id);

/** Fires one Claude hook for a conversation in `CWD` (see fixtures/external-hooks.ts). */
function fire(event: string, sessionId: string, extra: Record<string, unknown> = {}): void {
  fireHook(home, hooks, event, sessionId, { cwd: CWD, ...extra });
}

test.beforeAll(async () => {
  session = await launchApp({ externalConsent: 'unset' });
  home = session.home;

  const after = await call<StateDto>('externalSession.setConsent', { mode: 'exact' });
  expect(after.consent).toBe('exact');
  hooks = installedHooks(home);
});

test.afterAll(async () => {
  await session?.close();
});

test.describe.configure({ mode: 'serial' });

test.describe(
  'Sessions › conversations started outside the app (CLI hooks)',
  { tag: '@integration' },
  () => {
    test('Accepting the banner installs the CLI hooks the app listens to', async () => {
      expect((await state()).hooksInstalled.claude).toBe(true);
      expect(Object.keys(hooks).sort()).toEqual(
        expect.arrayContaining([
          'Notification',
          'PostToolUse',
          'PreToolUse',
          'SessionEnd',
          'SessionStart',
          'Stop',
          'UserPromptSubmit',
        ]),
      );
    });

    test('A new outside conversation is listed as idle, with its size, in its folder', async () => {
      fire('SessionStart', 'fresh', { source: 'startup' });
      await expect
        .poll(() => byId('fresh'))
        .toMatchObject({ activity: 'idle', precision: 'measured', cwd: CWD, closed: false });
    });

    test('A prompt makes an outside conversation work, and its end makes it idle', async () => {
      fire('UserPromptSubmit', 'fresh');
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('working');
      fire('Stop', 'fresh');
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('idle');
    });

    test('A permission request marks it as needing you; the next prompt clears it', async () => {
      fire('Notification', 'fresh', {
        notification_type: 'permission_prompt',
        message: 'Claude needs your permission to use Bash',
      });
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('needs-input');
      expect((await byId('fresh'))?.attention?.kind).toBe('permission');
      fire('UserPromptSubmit', 'fresh');
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('working');
      fire('Stop', 'fresh');
    });

    test('A "waiting for input" notification does not mark it as needing you', async () => {
      fire('Notification', 'fresh', {
        notification_type: 'idle_prompt',
        message: 'Claude is waiting for your input',
      });
      await session.page.waitForTimeout(500);
      expect((await byId('fresh'))?.activity).toBe('idle');
    });

    test('Resuming or compacting a conversation does not interrupt a turn in progress', async () => {
      fire('UserPromptSubmit', 'fresh');
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('working');
      fire('SessionStart', 'fresh', { source: 'compact' });
      await session.page.waitForTimeout(500);
      expect((await byId('fresh'))?.activity).toBe('working');
      fire('Stop', 'fresh');
      await expect.poll(async () => (await byId('fresh'))?.activity).toBe('idle');
    });

    test('An idle conversation stays idle and never adds a duplicate row', async () => {
      await session.page.waitForTimeout(1_000);
      expect((await sessions()).filter((s) => s.cwd === CWD).map((s) => s.id)).toEqual(['fresh']);
    });

    test('/clear replaces the old row with the new idle conversation', async () => {
      fire('UserPromptSubmit', 'fresh');
      fire('Stop', 'fresh');
      fire('SessionEnd', 'fresh', { reason: 'clear' });
      fire('SessionStart', 'cleared', { source: 'clear' });
      await expect.poll(async () => (await sessions()).map((s) => s.id)).toEqual(['cleared']);
      expect(await byId('cleared')).toMatchObject({
        activity: 'idle',
        closed: false,
        precision: 'measured',
      });
    });

    test('Exiting keeps the conversation listed as ended, and a late signal revives it', async () => {
      fire('SessionEnd', 'cleared', { reason: 'prompt_input_exit' });
      await expect.poll(async () => (await byId('cleared'))?.closed).toBe(true);
      expect((await byId('cleared'))?.activity).toBe('idle');
      fire('UserPromptSubmit', 'cleared');
      await expect.poll(async () => (await byId('cleared'))?.closed).toBe(false);
      fire('SessionEnd', 'cleared', { reason: 'prompt_input_exit' });
    });

    test('Conversations are tracked independently', async () => {
      fire('SessionStart', 'other', { source: 'startup', cwd: '/tmp/e2e-other' });
      fire('UserPromptSubmit', 'other', { cwd: '/tmp/e2e-other' });
      await expect.poll(async () => (await byId('other'))?.activity).toBe('working');
      expect((await byId('cleared'))?.closed).toBe(true);
      fire('SessionEnd', 'other', { reason: 'other' });
      await expect.poll(async () => (await byId('other'))?.closed).toBe(true);
    });

    test('Without consent the hooks do nothing', async () => {
      const marker = join(home, '.air-ide', 'signals', 'external-enabled');
      expect(existsSync(marker)).toBe(true);
      await call('externalSession.revokeConsent');
      expect(existsSync(marker)).toBe(false);
      // Hooks were removed from settings; fire the previously-captured command to prove the marker alone silences it.
      fire('SessionStart', 'ghost', { source: 'startup' });
      expect(existsSync(join(home, '.air-ide', 'signals', 'external', 'ghost.jsonl'))).toBe(
        false,
      );
      const after = await state();
      expect(after.consent).toBe('unset');
      expect(after.sessions).toEqual([]);
      expect(after.hooksInstalled.claude).toBe(false);
    });
  },
);
