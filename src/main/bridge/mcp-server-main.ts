import { createInterface } from 'node:readline';
import { BRIDGE_DIR_ENV, type ToolAnswer } from '../../shared/ide-bridge.js';
import { request } from './bridge-client.js';
import { createMcpServer } from './mcp-server.js';

const TOOL_WAIT_MS = 10_000;
const NO_ANSWER: ToolAnswer = { ok: false, error: 'AIR IDE did not answer.' };

const server = createMcpServer(async (tool, args) => {
  const dir = process.env[BRIDGE_DIR_ENV];
  if (!dir) return NO_ANSWER;
  try {
    const answer = await request<ToolAnswer>(dir, { kind: 'tool', tool, args }, { waitMs: TOOL_WAIT_MS });
    return answer === 'timeout' || answer === 'app-closed' || answer === 'orphaned' ? NO_ANSWER : answer;
  } catch {
    return NO_ANSWER;
  }
});

// Not awaited line by line: a slow tool call must not stall the next request.
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim() === '') return;
  void server.handle(line).then((response) => {
    if (response !== null) process.stdout.write(`${response}\n`);
  });
});
