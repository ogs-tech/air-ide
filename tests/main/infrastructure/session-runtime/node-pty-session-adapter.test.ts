import { describe, it, expect, vi } from 'vitest';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CURSOR_PROFILE, LMSTUDIO_PROFILE } from '../../../../src/main/infrastructure/session-runtime/cli-profiles.js';
import { NodePtySessionAdapter } from '../../../../src/main/infrastructure/session-runtime/node-pty-session-adapter.js';

const fixturesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '__fixtures__');
const stub = (name: string): string => path.join(fixturesDir, name);

describe('NodePtySessionAdapter', () => {
  it('spawns a real PTY, relays written input back through onData, and reports the exit code on close', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-interactive.sh'));
    const chunks: string[] = [];
    const exits: Array<[string, number]> = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));
    adapter.onExit((sessionId, exitCode) => exits.push([sessionId, exitCode]));

    await adapter.spawn('sess-1', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'c-1' },
    });
    adapter.write('sess-1', 'hello\r');

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ECHO:hello');
    });
    await vi.waitFor(() => {
      expect(exits).toEqual([['sess-1', 7]]);
    });
  });

  it('write/resize/kill on an unknown sessionId are no-ops', () => {
    const adapter = new NodePtySessionAdapter(stub('stub-interactive.sh'));
    expect(() => adapter.write('nope', 'x')).not.toThrow();
    expect(() => adapter.resize('nope', 10, 10)).not.toThrow();
    expect(() => adapter.kill('nope')).not.toThrow();
  });

  it('spawn rejects when the binary does not exist', async () => {
    const adapter = new NodePtySessionAdapter('/definitely/not/a/real/binary-xyz');
    await expect(
      adapter.spawn('sess-2', process.cwd(), {
        cols: 80,
        rows: 24,
        conversation: { mode: 'start', conversationId: 'c-2' },
      }),
    ).rejects.toThrow();
  });

  it('falls back to creating the conversation when a resume finds none, without surfacing the failed attempt as an exit', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-no-conversation.sh'));
    const chunks: string[] = [];
    const exits: Array<[string, number]> = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));
    adapter.onExit((sessionId, exitCode) => exits.push([sessionId, exitCode]));

    await adapter.spawn('sess-3', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'resume', conversationId: 'c-3' },
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('READY');
    });
    expect(exits).toEqual([]);

    adapter.write('sess-3', 'hello\r');

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ECHO:hello');
    });
    await vi.waitFor(() => {
      expect(exits).toEqual([['sess-3', 7]]);
    });
  });

  it("with mode 'start', never attempts a resume — no failed-attempt flash, no retry, starts clean immediately", async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-no-conversation.sh'));
    const chunks: string[] = [];
    const exits: Array<[string, number]> = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));
    adapter.onExit((sessionId, exitCode) => exits.push([sessionId, exitCode]));

    await adapter.spawn('sess-4', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'c-4' },
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('READY');
    });
    expect(chunks.join('')).not.toContain('No conversation found');
    expect(exits).toEqual([]);
  });

  it("passes --session-id <uuid> for mode 'start', so the CLI writes the transcript at a path known before it runs", async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-echo-args.sh'));
    const chunks: string[] = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));

    await adapter.spawn('sess-5', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ARGV:--session-id aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
    });
  });

  it("passes --resume <uuid> for mode 'resume', reattaching to that exact conversation rather than the cwd's most recent one", async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-echo-args.sh'));
    const chunks: string[] = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));

    await adapter.spawn('sess-6', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'resume', conversationId: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' },
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ARGV:--resume aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee');
    });
  });

  it('appends --mcp-config <path> only when mcpConfigPath is supplied', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-echo-args.sh'));
    const chunks: string[] = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));

    await adapter.spawn('sess-7', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'c-7' },
      mcpConfigPath: '/tmp/browser-mcp-abc/config.json',
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain(
        'ARGV:--session-id c-7 --mcp-config /tmp/browser-mcp-abc/config.json',
      );
    });
  });

  it('omits --mcp-config entirely when mcpConfigPath is not supplied', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-echo-args.sh'));
    const chunks: string[] = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));

    await adapter.spawn('sess-8', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'c-8' },
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ARGV:--session-id c-8');
    });
    expect(chunks.join('')).not.toContain('--mcp-config');
  });

  it('carries --mcp-config into the resume-fallback retry too, so a first-run session does not lose its browser tool', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-resume-fallback-echo-args.sh'));
    const chunks: string[] = [];
    adapter.onData((sessionId, chunk) => chunks.push(chunk));

    await adapter.spawn('sess-9', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'resume', conversationId: 'c-9' },
      mcpConfigPath: '/tmp/browser-mcp-xyz/config.json',
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain(
        'ARGV:--session-id c-9 --mcp-config /tmp/browser-mcp-xyz/config.json',
      );
    });
  });

  it('spawns with the env from buildSessionEnv', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-env.sh'), () => ({ ...process.env, AIR_IDE_LINK_SOCKET: '/tmp/x.sock' }));
    const chunks: string[] = [];
    adapter.onData((_id, chunk) => chunks.push(chunk));
    adapter.onExit(() => undefined);
    await adapter.spawn('sess-env', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'c-env' },
    });
    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('SOCKET=/tmp/x.sock');
      expect(chunks.join('')).toContain(`HOME=${process.env['HOME']}`);
    });
  });

  it('with the Cursor profile, starts and resumes with --resume and never passes --mcp-config', async () => {
    const adapter = new NodePtySessionAdapter(stub('stub-echo-args.sh'), () => process.env, CURSOR_PROFILE);
    const chunks: string[] = [];
    adapter.onData((_sessionId, chunk) => chunks.push(chunk));
    adapter.onExit(() => undefined);

    await adapter.spawn('sess-cursor', process.cwd(), {
      cols: 80,
      rows: 24,
      conversation: { mode: 'start', conversationId: 'chat-9' },
      mcpConfigPath: '/tmp/mcp.json',
    });

    await vi.waitFor(() => {
      expect(chunks.join('')).toContain('ARGV:--resume chat-9');
    });
    expect(chunks.join('')).not.toContain('--mcp-config');
    adapter.write('sess-cursor', '\r');
  });

  it('adds one --add-dir per folder for Claude and Cursor; a profile without the flag ignores addDirs', async () => {
    const addDirs = ['/repos/web', '/repos/api'];
    const chunks: string[] = [];
    const run = async (adapter: NodePtySessionAdapter, sessionId: string): Promise<string> => {
      chunks.length = 0;
      adapter.onData((_sessionId, chunk) => chunks.push(chunk));
      adapter.onExit(() => undefined);
      await adapter.spawn(sessionId, process.cwd(), { cols: 80, rows: 24, conversation: { mode: 'start', conversationId: 'c-1' }, addDirs });
      await vi.waitFor(() => {
        expect(chunks.join('')).toContain('ARGV:');
      });
      adapter.write(sessionId, '\r');
      return chunks.join('');
    };
    const flags = '--add-dir /repos/web --add-dir /repos/api';

    const claude = new NodePtySessionAdapter(stub('stub-echo-args.sh'));
    expect(await run(claude, 'sess-add-dir-claude')).toContain(`ARGV:--session-id c-1 ${flags}`);
    const cursor = new NodePtySessionAdapter(stub('stub-echo-args.sh'), () => process.env, CURSOR_PROFILE);
    expect(await run(cursor, 'sess-add-dir-cursor')).toContain(`ARGV:--resume c-1 ${flags}`);
    const lms = new NodePtySessionAdapter(stub('stub-echo-args.sh'), () => process.env, LMSTUDIO_PROFILE);
    expect(await run(lms, 'sess-add-dir-lms')).not.toContain('--add-dir');
  });

  it('asks Claude to load the CLAUDE.md of added folders, only when folders are added', async () => {
    const env = (): NodeJS.ProcessEnv => ({ PATH: process.env['PATH'] });
    const run = async (addDirs?: string[]): Promise<string> => {
      const adapter = new NodePtySessionAdapter(stub('stub-add-dir-env.sh'), env);
      const chunks: string[] = [];
      adapter.onData((_sessionId, chunk) => chunks.push(chunk));
      adapter.onExit(() => undefined);
      await adapter.spawn('sess-env', process.cwd(), {
        cols: 80,
        rows: 24,
        conversation: { mode: 'start', conversationId: 'c-1' },
        ...(addDirs ? { addDirs } : {}),
      });
      await vi.waitFor(() => {
        expect(chunks.join('')).toContain('ADD_DIR_MD=');
      });
      adapter.write('sess-env', '\r');
      return chunks.join('');
    };

    expect(await run(['/repos/web', '/repos/api'])).toContain('ADD_DIR_MD=1');
    expect(await run()).not.toContain('ADD_DIR_MD=1');
  });

  it('reports whether its binary can be found', async () => {
    expect(await new NodePtySessionAdapter(stub('stub-echo-args.sh')).isAvailable()).toBe(true);
    expect(await new NodePtySessionAdapter('/definitely/not/a/real/binary-xyz').isAvailable()).toBe(false);
  });
});
