import { describe, expect, it } from 'vitest';
import { reconcileWithDisk } from '../../../../src/renderer/lib/customization-file/reconcile.js';

const r = (mine: string, base: string, seen: string, disk: string) => reconcileWithDisk({ mine, base, seen, disk });

describe('reconcileWithDisk', () => {
  it('leaves the editor alone when the disk has not moved', () => {
    expect(r('a', 'a', 'a', 'a')).toEqual({ kind: 'unchanged' });
    expect(r('mine', 'a', 'a', 'a')).toEqual({ kind: 'unchanged' });
  });

  it('reloads a clean editor, and one that already holds the disk text', () => {
    expect(r('a', 'a', 'a', 'b')).toEqual({ kind: 'reload', text: 'b' });
    expect(r('b', 'a', 'a', 'b')).toEqual({ kind: 'reload', text: 'b' });
  });

  it('asks when both sides changed', () => {
    expect(r('mine', 'a', 'a', 'b')).toEqual({ kind: 'conflict', disk: 'b' });
  });

  it('knows its own save: a list still holding the old text, then catching up', () => {
    expect(r('new', 'new', 'old', 'old')).toEqual({ kind: 'unchanged' });
    expect(r('newer', 'new', 'old', 'new')).toEqual({ kind: 'unchanged' });
  });
});
