/**
 * Turns a `PreToolUse` payload plus the file on disk into the content the tool would leave behind. It must mirror
 * what the CLI does when allowed: the user approves this text, the CLI is the one that writes.
 */
import { isAbsolute, resolve } from 'node:path';

export type Proposal = { ok: true; after: Buffer } | { ok: false; reason: string };

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

const toolInput = (payload: Record<string, unknown>): Record<string, unknown> => (isObject(payload['tool_input']) ? payload['tool_input'] : {});

/** Absolute path of the file a payload writes; null when it names none. */
export function proposalPath(payload: Record<string, unknown>): string | null {
  const path = toolInput(payload)['file_path'];
  if (typeof path !== 'string' || path === '') return null;
  if (isAbsolute(path)) return path;
  const roots = payload['workspace_roots'];
  const base: unknown = payload['cwd'] ?? (Array.isArray(roots) ? roots[0] : undefined);
  return typeof base === 'string' && base !== '' ? resolve(base, path) : null;
}

const fail = (reason: string): Proposal => ({ ok: false, reason });
const ok = (text: string): Proposal => ({ ok: true, after: Buffer.from(text, 'utf8') });

export function buildProposal(payload: Record<string, unknown>, before: Buffer | null): Proposal {
  const tool = payload['tool_name'];
  const input = toolInput(payload);
  if (tool === 'Write') {
    return typeof input['content'] === 'string' ? ok(input['content']) : fail('The Write call carries no content.');
  }
  if (tool !== 'Edit' && tool !== 'MultiEdit') return fail(`AIR IDE cannot review the tool ${String(tool)}.`);

  const edits = tool === 'Edit' ? [input] : input['edits'];
  if (!Array.isArray(edits) || edits.length === 0) return fail('The MultiEdit call carries no edits.');

  let text: string | null = null;
  if (before !== null) {
    try {
      // `ignoreBOM` keeps the mark in the string, so it survives the round trip.
      text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(before);
    } catch {
      return fail('The file is not valid UTF-8.');
    }
  }
  for (const edit of edits) {
    const next = applyEdit(text, edit);
    if (typeof next !== 'string') return fail(next.reason);
    text = next;
  }
  return ok(text ?? '');
}

function applyEdit(text: string | null, edit: unknown): string | { reason: string } {
  const fields = isObject(edit) ? edit : {};
  const oldString = fields['old_string'];
  const newString = fields['new_string'];
  if (typeof oldString !== 'string' || typeof newString !== 'string') return { reason: 'The edit is missing old_string or new_string.' };
  if (oldString === '') {
    return text === null || text === '' ? newString : { reason: 'An empty old_string cannot overwrite a file that has content.' };
  }
  if (text === null) return { reason: 'The file to edit does not exist.' };

  const crlf = text.includes('\r\n');
  const toCrlf = (value: string) => value.replace(/\r?\n/g, '\r\n');
  const search = crlf && !text.includes(oldString) ? toCrlf(oldString) : oldString;
  const parts = text.split(search);
  if (parts.length === 1) return { reason: 'old_string was not found in the file.' };
  if (parts.length > 2 && fields['replace_all'] !== true) {
    return { reason: 'old_string matches more than once; add context or set replace_all.' };
  }
  // `join`, not `replace`: `$&` in new_string is text, not a pattern.
  return parts.join(crlf ? toCrlf(newString) : newString);
}
