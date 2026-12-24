/* eslint-disable @typescript-eslint/no-require-imports -- run by Electron-as-Node as a plain CommonJS script */
/* global require, process, console, setTimeout */
/**
 * The agent half of the channel stubs: what `claude` / `cursor-agent` do with a `--plugin-dir`. Reads the hook command
 * and the MCP entry from that folder, sends the channel's real payload shape, and writes the file only on allow.
 *
 * Run as `"$AIR_IDE_NODE" stub-agent.cjs <edit|auto-edit|interrupt-edit|write|tool> <pluginDir> ...` with ELECTRON_RUN_AS_NODE=1.
 */
const { spawn } = require('node:child_process');
const { existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { createInterface } = require('node:readline');

const [action, pluginDir, ...rest] = process.argv.slice(2);
const readJson = (file) => JSON.parse(readFileSync(join(pluginDir, file), 'utf8'));
const isClaude = existsSync(join(pluginDir, '.claude-plugin'));

function hookCommand() {
  const { hooks } = readJson('hooks/hooks.json');
  return isClaude ? hooks.PreToolUse[0].hooks[0].command : hooks.preToolUse[0].command;
}

function payload(path, before, after, oldString, newString, mode = 'default') {
  const cwd = process.cwd();
  return isClaude
    ? {
        session_id: 'stub',
        cwd,
        hook_event_name: 'PreToolUse',
        permission_mode: mode,
        tool_name: 'Edit',
        tool_input: { file_path: path, old_string: oldString, new_string: newString },
      }
    : { hook_event_name: 'preToolUse', cwd, workspace_roots: [cwd], tool_name: 'Write', tool_input: { file_path: path, content: after } };
}

function verdictOf(code, stdout) {
  if (code !== 0) return { allow: false, reason: `hook exited ${code}` };
  if (stdout.trim() === '' || stdout.trim() === '{}') return { allow: true };
  const out = JSON.parse(stdout);
  if (isClaude) {
    const specific = out.hookSpecificOutput;
    return { allow: specific.permissionDecision === 'allow', reason: specific.permissionDecisionReason };
  }
  return { allow: out.permission === 'allow', reason: out.agent_message };
}

/** The app's review hook, asked about one tool call; `interrupt` kills the shell over it while it waits. */
function review(call, apply, interrupt) {
  const hook = spawn('/bin/sh', ['-c', hookCommand()], { stdio: ['pipe', 'pipe', 'inherit'] });
  let stdout = '';
  hook.stdout.on('data', (chunk) => (stdout += chunk));
  hook.stdin.end(JSON.stringify(call));
  if (interrupt) {
    setTimeout(() => {
      // Only the shell, the harder case: the hook under it must notice by itself.
      hook.kill('SIGKILL');
      console.log('edit interrupted');
    }, 1000);
    return;
  }
  hook.on('close', (code) => {
    const verdict = verdictOf(code, stdout);
    if (!verdict.allow) return console.log(`edit denied: ${verdict.reason}`);
    apply();
  });
}

function edit([file, oldString, newString], interrupt, mode) {
  const path = resolve(process.cwd(), file);
  const before = readFileSync(path, 'utf8');
  const after = before.replace(oldString, () => newString);
  review(
    payload(path, before, after, oldString, newString, mode),
    () => {
      writeFileSync(path, after);
      console.log('edit applied');
    },
    interrupt,
  );
}

function write([file, ...words]) {
  const path = resolve(process.cwd(), file);
  const content = `${words.join(' ')}\n`;
  const cwd = process.cwd();
  const call = isClaude
    ? { session_id: 'stub', cwd, hook_event_name: 'PreToolUse', permission_mode: 'default', tool_name: 'Write', tool_input: { file_path: path, content } }
    : payload(path, '', content);
  review(call, () => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
    console.log('file written');
  });
}

function tool([name, json]) {
  const config = readJson(isClaude ? '.mcp.json' : 'mcp.json').mcpServers.ide;
  const expand = (value) => value.replace(/\$\{(?:env:)?(\w+)\}/g, (_, key) => process.env[key] ?? '');
  const env = Object.fromEntries(Object.entries(config.env).map(([key, value]) => [key, expand(value)]));
  const server = spawn(expand(config.command), config.args.map(expand), {
    stdio: ['pipe', 'pipe', 'inherit'],
    env: { ...process.env, ...env },
  });
  const send = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  createInterface({ input: server.stdout }).on('line', (line) => {
    const { id, result, error } = JSON.parse(line);
    if (id === 1) {
      send({ method: 'notifications/initialized' });
      send({ id: 2, method: 'tools/call', params: { name, arguments: json ? JSON.parse(json) : {} } });
    } else if (id === 2) {
      console.log(error ? `tool error: ${error.message}` : `tool ${result.isError ? 'error' : 'result'}: ${result.content[0].text}`);
      server.kill();
    }
  });
  send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'stub', version: '1' } } });
}

if (action === 'tool') tool(rest);
else if (action === 'write') write(rest);
else edit(rest, action === 'interrupt-edit', action === 'auto-edit' ? 'auto' : 'default');
