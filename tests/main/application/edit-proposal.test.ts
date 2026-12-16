import { describe, expect, it } from 'vitest';
import { buildProposal, proposalPath } from '../../../src/main/application/edit-proposal.js';

const edit = (tool_input: Record<string, unknown>, tool_name = 'Edit') => ({ tool_name, tool_input });
const buf = (text: string) => Buffer.from(text, 'utf8');
const after = (payload: Record<string, unknown>, before: string | null) => {
  const result = buildProposal(payload, before === null ? null : buf(before));
  if (!result.ok) throw new Error(result.reason);
  return result.after.toString('utf8');
};
const reason = (payload: Record<string, unknown>, before: Buffer | null) => {
  const result = buildProposal(payload, before);
  if (result.ok) throw new Error('expected a failed proposal');
  return result.reason;
};

describe('buildProposal', () => {
  it('takes a Write’s content, with or without an existing file', () => {
    const payload = edit({ file_path: '/a', content: 'new\n' }, 'Write');
    expect(after(payload, null)).toBe('new\n');
    expect(after(payload, 'old\n')).toBe('new\n');
  });

  it('replaces one match, or all of them with replace_all', () => {
    expect(after(edit({ old_string: 'a', new_string: 'b' }), 'xax')).toBe('xbx');
    expect(after(edit({ old_string: 'a', new_string: 'b', replace_all: true }), 'aXa')).toBe('bXb');
  });

  it('applies MultiEdit in order, each on the previous result', () => {
    const edits = [
      { old_string: 'one', new_string: 'two' },
      { old_string: 'two', new_string: 'three' },
    ];
    expect(after(edit({ edits }, 'MultiEdit'), 'one')).toBe('three');
  });

  it('fails when old_string is absent or ambiguous', () => {
    expect(reason(edit({ old_string: 'z', new_string: 'b' }), buf('a'))).toContain('old_string was not found');
    expect(reason(edit({ old_string: 'a', new_string: 'b' }), buf('aa'))).toContain('matches more than once');
  });

  it('inserts replacement patterns literally', () => {
    expect(after(edit({ old_string: 'x', new_string: '$& $1' }), 'x')).toBe('$& $1');
  });

  it('matches LF input against a CRLF file and keeps it CRLF', () => {
    expect(after(edit({ old_string: 'a\nb', new_string: 'c\nd' }), 'a\r\nb\r\nz\r\n')).toBe('c\r\nd\r\nz\r\n');
    expect(after(edit({ old_string: 'z', new_string: 'y\nz' }), 'a\r\nz\r\n')).toBe('a\r\ny\r\nz\r\n');
  });

  it('keeps a byte order mark', () => {
    expect(after(edit({ old_string: 'a', new_string: 'b' }), '﻿a')).toBe('﻿b');
  });

  it('creates a file from an empty old_string only when there is nothing to overwrite', () => {
    const payload = edit({ old_string: '', new_string: 'hi' });
    expect(after(payload, null)).toBe('hi');
    expect(after(payload, '')).toBe('hi');
    expect(buildProposal(payload, buf('x')).ok).toBe(false);
  });

  it('fails an Edit on a missing or non-UTF-8 file, an unknown tool and a malformed input', () => {
    const payload = edit({ old_string: 'a', new_string: 'b' });
    expect(reason(payload, null)).toContain('does not exist');
    expect(reason(payload, Buffer.from([0xff, 0xfe, 0x61]))).toContain('UTF-8');
    expect(reason(edit({}, 'Other'), buf('a'))).toContain('Other');
    expect(buildProposal(edit({ content: 1 }, 'Write'), null).ok).toBe(false);
    expect(buildProposal(edit({ edits: [] }, 'MultiEdit'), buf('a')).ok).toBe(false);
  });
});

describe('proposalPath', () => {
  it('resolves against cwd, then the first workspace root', () => {
    expect(proposalPath({ tool_input: { file_path: '/abs/a' }, cwd: '/c' })).toBe('/abs/a');
    expect(proposalPath({ tool_input: { file_path: 'a' }, cwd: '/c', workspace_roots: ['/w'] })).toBe('/c/a');
    expect(proposalPath({ tool_input: { file_path: 'a' }, workspace_roots: ['/w'] })).toBe('/w/a');
  });

  it('is null without a path, or with a relative one and no base', () => {
    expect(proposalPath({ tool_input: {} })).toBeNull();
    expect(proposalPath({})).toBeNull();
    expect(proposalPath({ tool_input: { file_path: 'a' } })).toBeNull();
  });
});
