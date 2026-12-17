import { describe, expect, it, vi } from 'vitest';
import { createMcpServer } from '../../../src/main/bridge/mcp-server.js';
import type { ToolAnswer } from '../../../src/shared/ide-bridge.js';

const setup = (answer: ToolAnswer = { ok: true, text: 'hi' }) => {
  const call = vi.fn().mockResolvedValue(answer);
  const server = createMcpServer(call);
  const send = async (message: object) => {
    const line = await server.handle(JSON.stringify({ jsonrpc: '2.0', ...message }));
    return line === null ? null : (JSON.parse(line) as { id: unknown; result?: Record<string, unknown>; error?: { code: number } });
  };
  return { call, server, send };
};

describe('createMcpServer', () => {
  it('echoes the client’s protocol version and names the server ide', async () => {
    const { send } = setup();
    await expect(send({ id: 1, method: 'initialize', params: { protocolVersion: '2030-01-01' } })).resolves.toMatchObject({
      id: 1,
      result: { protocolVersion: '2030-01-01', serverInfo: { name: 'ide' }, capabilities: { tools: {} } },
    });
  });

  it('lists the tools with their schemas', async () => {
    const { send } = setup();
    const response = await send({ id: 2, method: 'tools/list' });
    const tools = response?.result?.['tools'] as Array<{ name: string; inputSchema: { required?: string[]; properties: Record<string, unknown> } }>;
    expect(tools.map((t) => t.name)).toEqual(['get_selection', 'list_open_files', 'open_file', 'propose_commit']);
    expect(tools[3]?.inputSchema.required).toEqual(['message']);
    expect(tools[2]?.inputSchema.required).toEqual(['path']);
    expect(tools[2]?.inputSchema.properties['line']).toMatchObject({ type: 'integer', minimum: 1 });
  });

  it('returns a tool’s text, flagging an error', async () => {
    const good = setup();
    await expect(good.send({ id: 3, method: 'tools/call', params: { name: 'open_file', arguments: { path: 'a' } } })).resolves.toMatchObject({
      result: { content: [{ type: 'text', text: 'hi' }] },
    });
    expect(good.call).toHaveBeenCalledWith('open_file', { path: 'a' });
    const bad = setup({ ok: false, error: 'nope' });
    await expect(bad.send({ id: 4, method: 'tools/call', params: { name: 'get_selection' } })).resolves.toMatchObject({
      result: { content: [{ type: 'text', text: 'nope' }], isError: true },
    });
  });

  it('answers unknown methods with -32601 instead of hanging', async () => {
    const { send } = setup();
    await expect(send({ id: 5, method: 'server/discover' })).resolves.toMatchObject({ id: 5, error: { code: -32601 } });
  });

  it('says nothing to notifications', async () => {
    const { send } = setup();
    await expect(send({ method: 'notifications/initialized' })).resolves.toBeNull();
  });

  it('reports invalid JSON and keeps working', async () => {
    const { server, send } = setup();
    expect(JSON.parse((await server.handle('nope'))!)).toMatchObject({ id: null, error: { code: -32700 } });
    await expect(send({ id: 6, method: 'ping' })).resolves.toMatchObject({ result: {} });
  });
});
