import type { BridgeRequest, BridgeState, ReviewAnswer, ToolAnswer } from '../../../shared/ide-bridge.js';

/** The app's side of the per-session request/answer directory the agent plugin's scripts talk through. */
export interface IdeBridgePort {
  /** Creates the directory, or empties it, and returns its absolute path. */
  prepare(sessionId: string, state: BridgeState): Promise<string>;
  writeState(sessionId: string, state: BridgeState): Promise<void>;
  answer(sessionId: string, requestId: string, answer: ReviewAnswer | ToolAnswer): Promise<void>;
  release(sessionId: string): Promise<void>;
  /** Single listener, replaced on every call. */
  onRequest(listener: (sessionId: string, request: BridgeRequest) => void): void;
  /** The asking process died before it was answered. Single listener. */
  onWithdrawn(listener: (sessionId: string, requestId: string) => void): void;
}
