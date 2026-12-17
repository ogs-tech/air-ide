/** A small MCP server over newline-delimited JSON-RPC. Every request gets a response: a silent one hangs the CLI. */
import { AGENT_PLUGIN_SERVER, type ToolAnswer } from '../../shared/ide-bridge.js';

const DEFAULT_PROTOCOL = '2025-06-18';

const TOOLS = [
  {
    name: 'get_selection',
    description: 'Text currently selected in the AIR IDE editor, with its file path and 1-based line range.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'list_open_files',
    description: 'Files open in AIR IDE editor tabs, and whether each has unsaved changes.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'open_file',
    description: 'Open a file of the workspace in an AIR IDE editor tab, optionally at a line.',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or workspace-relative path.' },
        line: { type: 'integer', minimum: 1 },
      },
      required: ['path'],
    },
  },
  {
    name: 'propose_commit',
    description: 'Put a proposed commit message in the AIR IDE commit box, where the user reviews it and commits. Does not commit.',
    inputSchema: {
      type: 'object',
      properties: { message: { type: 'string', description: 'The full commit message: subject, then a blank line and the body if it needs one.' } },
      required: ['message'],
    },
  },
];

type Id = string | number | null;

const reply = (id: Id, result: unknown): string => JSON.stringify({ jsonrpc: '2.0', id, result });
const failure = (id: Id, code: number, message: string): string => JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

export function createMcpServer(call: (tool: string, args: Record<string, unknown>) => Promise<ToolAnswer>): {
  handle(line: string): Promise<string | null>;
} {
  return {
    async handle(line) {
      let message: unknown;
      try {
        message = JSON.parse(line);
      } catch {
        return failure(null, -32700, 'Parse error');
      }
      if (!isObject(message) || typeof message['method'] !== 'string') return failure(null, -32600, 'Invalid request');
      const { method } = message;
      const id = message['id'];
      // A notification: nothing is expected back.
      if (typeof id !== 'string' && typeof id !== 'number') return null;
      const params = isObject(message['params']) ? message['params'] : {};
      if (method === 'initialize') {
        const version = params['protocolVersion'];
        return reply(id, {
          protocolVersion: typeof version === 'string' ? version : DEFAULT_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: { name: AGENT_PLUGIN_SERVER, version: '1.0.0' },
        });
      }
      if (method === 'ping') return reply(id, {});
      if (method === 'tools/list') return reply(id, { tools: TOOLS });
      if (method === 'tools/call') {
        const args = isObject(params['arguments']) ? params['arguments'] : {};
        const answer = await call(String(params['name']), args);
        return reply(id, {
          content: [{ type: 'text', text: answer.ok ? answer.text : answer.error }],
          ...(answer.ok ? {} : { isError: true }),
        });
      }
      return failure(id, -32601, `Method not found: ${method}`);
    },
  };
}
