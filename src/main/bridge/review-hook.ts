/** `PreToolUse`: asks the app to review a file edit and prints the channel's verdict. Every failure denies. */
import { BRIDGE_DIR_ENV, REVIEW_WAIT_MS, type BridgeChannel, type ReviewAnswer } from '../../shared/ide-bridge.js';
import { request, type BridgeDeps } from './bridge-client.js';

const NOT_REVIEWED = 'This edit could not be reviewed in AIR IDE, so it was not applied.';
const TIMED_OUT = 'The review timed out in AIR IDE, so this edit was not applied.';
const APP_CLOSED = 'AIR IDE was closed, so this edit was not applied.';

function verdict(channel: BridgeChannel, answer: ReviewAnswer): string {
  if (channel === 'claude') {
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: answer.decision,
        ...(answer.decision === 'deny' ? { permissionDecisionReason: answer.reason } : {}),
      },
    });
  }
  if (answer.decision === 'allow') return JSON.stringify({ permission: 'allow' });
  return JSON.stringify({ permission: 'deny', agent_message: answer.reason, user_message: answer.reason });
}

/** Leaves the CLI's own permission rules in charge. Cursor's `failClosed` blocks on empty output. */
const noDecision = (channel: BridgeChannel): string => (channel === 'claude' ? '' : '{}');

/** Claude's modes where the CLI alone settles an edit. Manual (`default`) and any mode unknown here are reviewed. */
const CLI_DECIDES = new Set<unknown>(['acceptEdits', 'auto', 'bypassPermissions', 'dontAsk', 'plan']);

/** Cursor's payload names no mode, so its edits are always reviewed. */
const needsReview = (channel: BridgeChannel, payload: Record<string, unknown>): boolean =>
  channel !== 'claude' || !CLI_DECIDES.has(payload['permission_mode']);

export async function runReviewHook(input: {
  channel: BridgeChannel;
  stdin: string;
  env: NodeJS.ProcessEnv;
  deps?: BridgeDeps;
}): Promise<string> {
  const { channel } = input;
  const deny = (reason: string) => verdict(channel, { decision: 'deny', reason });
  try {
    const dir = input.env[BRIDGE_DIR_ENV];
    if (!dir) return deny(NOT_REVIEWED);
    const payload = JSON.parse(input.stdin) as Record<string, unknown>;
    // No decision rather than "allow": an "allow" would bypass plan mode, `dontAsk` and auto mode's classifier.
    if (!needsReview(channel, payload)) return noDecision(channel);
    const answer = await request<ReviewAnswer>(
      dir,
      { kind: 'review', channel, payload },
      { waitMs: REVIEW_WAIT_MS, ...(input.deps ? { deps: input.deps } : {}) },
    );
    if (answer === 'timeout') return deny(TIMED_OUT);
    if (answer === 'app-closed') return deny(APP_CLOSED);
    if (answer === 'orphaned') return deny(NOT_REVIEWED);
    if (answer.decision === 'allow') return verdict(channel, { decision: 'allow' });
    return deny(answer.decision === 'deny' ? answer.reason : NOT_REVIEWED);
  } catch {
    return deny(NOT_REVIEWED);
  }
}
