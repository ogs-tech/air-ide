/**
 * Wire contract between the app and the two scripts its agent plugin runs (the review hook and the MCP server).
 * A session directory holds `state.json`, `<id>.request.json` and `<id>.answer.json`; every write is a temp file
 * plus rename, so a reader never sees a partial one.
 */
import { brandEnv } from './brand.js';

/** Set per session. */
export const BRIDGE_DIR_ENV = brandEnv('BRIDGE_DIR');
/** `process.execPath`: the app's Electron binary, run as Node. */
export const BRIDGE_NODE_ENV = brandEnv('NODE');
/** Folder of the built scripts. */
export const BRIDGE_BIN_ENV = brandEnv('BRIDGE_BIN');

export const AGENT_PLUGIN_NAME = 'air';
export const AGENT_PLUGIN_SERVER = 'ide';

export const REVIEW_WAIT_MS = 3_600_000;
/** The CLI's own hook timeout, above {@link REVIEW_WAIT_MS} so the hook always answers first. */
export const REVIEW_HOOK_TIMEOUT_S = 3_900;

export type BridgeChannel = 'claude' | 'cursor';

export interface BridgeState {
  appPid: number;
  reviewEnabled: boolean;
}

export type BridgeRequest =
  | { id: string; pid: number; kind: 'review'; channel: BridgeChannel; payload: Record<string, unknown> }
  | { id: string; pid: number; kind: 'tool'; tool: string; args: Record<string, unknown> };

export type ReviewAnswer = { decision: 'allow' } | { decision: 'deny'; reason: string };
export type ToolAnswer = { ok: true; text: string } | { ok: false; error: string };
