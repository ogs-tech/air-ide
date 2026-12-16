import { describe, expect, it, vi } from 'vitest';
import { buildIdeHandlers } from '../../../src/main/ipc/ide-handlers.js';

const setup = () => {
  const reviews = { get: vi.fn().mockResolvedValue({ id: 'r1' }), answer: vi.fn().mockResolvedValue(undefined) };
  return { reviews, handlers: buildIdeHandlers({ reviews, editor: { setEditorState: vi.fn() } }) };
};

describe('review.* handlers', () => {
  it('passes get and answer through', async () => {
    const { reviews, handlers } = setup();
    await expect(handlers['review.get']!({ reviewId: 'r1' })).resolves.toEqual({ id: 'r1' });
    await expect(handlers['review.answer']!({ reviewId: 'r1', decision: 'accept' })).resolves.toBeNull();
    expect(reviews.answer).toHaveBeenCalledWith('r1', 'accept');
  });

  it.each([
    ['review.get', {}],
    ['review.answer', { reviewId: 'r1' }],
    ['review.answer', { reviewId: 'r1', decision: 'allow' }],
    ['review.answer', { decision: 'accept' }],
  ])('validates %s %j', async (method, params) => {
    const { reviews, handlers } = setup();
    await expect(handlers[method]!(params)).rejects.toMatchObject({ kind: 'validation' });
    expect(reviews.answer).not.toHaveBeenCalled();
  });
});

describe('ide.setEditorState handler', () => {
  const file = { path: 'a', external: false };
  const valid = { workspaceId: 'w1', selection: { ...file, startLine: 1, endLine: 1, text: '' }, openFiles: [{ ...file, unsaved: true }] };

  it('passes a well-formed state through', async () => {
    const editor = { setEditorState: vi.fn() };
    const handlers = buildIdeHandlers({ reviews: setup().reviews, editor });
    await expect(handlers['ide.setEditorState']!(valid)).resolves.toBeNull();
    await expect(handlers['ide.setEditorState']!({ workspaceId: null, selection: null, openFiles: [] })).resolves.toBeNull();
    expect(editor.setEditorState).toHaveBeenNthCalledWith(1, valid);
  });

  it.each([
    {},
    { ...valid, workspaceId: 1 },
    { ...valid, selection: { ...valid.selection, startLine: '1' } },
    { ...valid, openFiles: [file] },
    { ...valid, openFiles: null },
  ])('rejects %j', async (params) => {
    const editor = { setEditorState: vi.fn() };
    const handlers = buildIdeHandlers({ reviews: setup().reviews, editor });
    await expect(handlers['ide.setEditorState']!(params)).rejects.toMatchObject({ kind: 'validation' });
    expect(editor.setEditorState).not.toHaveBeenCalled();
  });
});
