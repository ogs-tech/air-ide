import type { BridgeRequest, BridgeState, ReviewAnswer, ToolAnswer } from '../../../../shared/ide-bridge.js';
import type { IdeBridgePort } from '../../ports/ide-bridge-port.js';

export class FakeIdeBridgePort implements IdeBridgePort {
  readonly states = new Map<string, BridgeState>();
  readonly answers: Array<{ sessionId: string; requestId: string; answer: ReviewAnswer | ToolAnswer }> = [];
  readonly released: string[] = [];
  private requestListener: ((sessionId: string, request: BridgeRequest) => void) | null = null;
  private withdrawnListener: ((sessionId: string, requestId: string) => void) | null = null;

  async prepare(sessionId: string, state: BridgeState): Promise<string> {
    this.states.set(sessionId, state);
    return `/bridge/${sessionId}`;
  }

  async writeState(sessionId: string, state: BridgeState): Promise<void> {
    this.states.set(sessionId, state);
  }

  async answer(sessionId: string, requestId: string, answer: ReviewAnswer | ToolAnswer): Promise<void> {
    this.answers.push({ sessionId, requestId, answer });
  }

  async release(sessionId: string): Promise<void> {
    this.states.delete(sessionId);
    this.released.push(sessionId);
  }

  onRequest(listener: (sessionId: string, request: BridgeRequest) => void): void {
    this.requestListener = listener;
  }

  onWithdrawn(listener: (sessionId: string, requestId: string) => void): void {
    this.withdrawnListener = listener;
  }

  emitRequest(sessionId: string, request: BridgeRequest): void {
    this.requestListener?.(sessionId, request);
  }

  emitWithdrawn(sessionId: string, requestId: string): void {
    this.withdrawnListener?.(sessionId, requestId);
  }
}
