import { afterEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { insertImages } from '../../../../src/renderer/lib/note-editor/insert-images.js';
import { MAX_IMAGE_BYTES } from '../../../../src/shared/notes.js';

const views: EditorView[] = [];

function mount(save: (mime: string, bytes: Uint8Array) => Promise<{ src: string }>, options: { readOnly?: boolean; doc?: string } = {}) {
  const onError = vi.fn();
  const parent = document.body.appendChild(document.createElement('div'));
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: options.doc ?? '',
      extensions: [insertImages({ save, onError }), EditorState.readOnly.of(options.readOnly ?? false)],
    }),
  });
  views.push(view);
  return { view, onError };
}

afterEach(() => {
  views.splice(0).forEach((v) => {
    v.destroy();
    v.dom.parentElement?.remove();
  });
});

const image = (name: string, type = 'image/png', bytes = [1, 2, 3]) => new File([new Uint8Array(bytes)], name, { type });

function fire(view: EditorView, type: 'paste' | 'drop', payload: { files: File[]; data?: Record<string, string> }): Event {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const transfer = {
    files: payload.files,
    types: Object.keys(payload.data ?? {}),
    getData: (kind: string) => payload.data?.[kind] ?? '',
  };
  Object.defineProperty(event, type === 'paste' ? 'clipboardData' : 'dataTransfer', { value: transfer });
  Object.defineProperty(event, 'clientX', { value: 0 });
  Object.defineProperty(event, 'clientY', { value: 0 });
  view.contentDOM.dispatchEvent(event);
  return event;
}

const savedAs = (n: number) => `_assets/x${n}.png`;

describe('insertImages — paste', () => {
  it('saves a pasted PNG and inserts its link at the cursor', async () => {
    const save = vi.fn(async () => ({ src: savedAs(1) }));
    const { view } = mount(save, { doc: 'ab' });
    view.dispatch({ selection: { anchor: 1 } });
    const event = fire(view, 'paste', { files: [image('a.png')] });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(view.state.doc.toString()).toBe('a![](_assets/x1.png)b'));
    expect(save).toHaveBeenCalledWith('image/png', new Uint8Array([1, 2, 3]));
  });

  it('puts two images on two lines, in order', async () => {
    let n = 0;
    const { view } = mount(async () => ({ src: savedAs(++n) }));
    fire(view, 'paste', { files: [image('a.png'), image('b.png')] });
    await waitFor(() => expect(view.state.doc.toString()).toBe('![](_assets/x1.png)\n![](_assets/x2.png)'));
  });

  it('pastes the text when the clipboard also carries plain text', () => {
    const save = vi.fn();
    const { view } = mount(save);
    fire(view, 'paste', { files: [image('cells.png')], data: { 'text/plain': 'a\tb' } });
    expect(save).not.toHaveBeenCalled();
  });

  it('saves the image when the clipboard carries only html next to it', async () => {
    const save = vi.fn(async () => ({ src: savedAs(1) }));
    const { view } = mount(save);
    fire(view, 'paste', { files: [image('a.png')], data: { 'text/html': '<img src="x">' } });
    await waitFor(() => expect(save).toHaveBeenCalled());
  });

  it('reports an unsupported or oversized image and inserts nothing', async () => {
    const save = vi.fn();
    const { view, onError } = mount(save);
    fire(view, 'paste', { files: [image('a.tiff', 'image/tiff')] });
    const big = image('big.png');
    Object.defineProperty(big, 'size', { value: MAX_IMAGE_BYTES + 1 });
    fire(view, 'paste', { files: [big] });
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(2));
    expect(onError).toHaveBeenNthCalledWith(1, 'Formato de imagem não suportado. Use PNG, JPG, GIF ou WebP.');
    expect(onError).toHaveBeenNthCalledWith(2, 'Imagem maior que 10 MB.');
    expect(save).not.toHaveBeenCalled();
    expect(view.state.doc.toString()).toBe('');
  });

  it('reports a failed save and inserts nothing', async () => {
    const { view, onError } = mount(async () => {
      throw new Error('disco cheio');
    });
    fire(view, 'paste', { files: [image('a.png')] });
    await waitFor(() => expect(onError).toHaveBeenCalledWith('disco cheio'));
    expect(view.state.doc.toString()).toBe('');
  });

  it('ignores a paste in a read-only editor', () => {
    const save = vi.fn();
    const { view } = mount(save, { readOnly: true });
    fire(view, 'paste', { files: [image('a.png')] });
    expect(save).not.toHaveBeenCalled();
  });

  it('does not touch a destroyed view when the save ends late', async () => {
    let finish: (v: { src: string }) => void = () => undefined;
    const { view } = mount(() => new Promise((resolve) => (finish = resolve)));
    const dispatch = vi.spyOn(view, 'dispatch');
    fire(view, 'paste', { files: [image('a.png')] });
    await Promise.resolve();
    view.destroy();
    finish({ src: savedAs(1) });
    await new Promise((r) => setTimeout(r, 10));
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('insertImages — drop', () => {
  it('inserts at the drop position and stops the event from reaching the Workbench', async () => {
    const { view } = mount(async () => ({ src: savedAs(1) }), { doc: 'abc' });
    vi.spyOn(view, 'posAtCoords').mockReturnValue(2);
    const reachedParent = vi.fn();
    view.dom.parentElement!.addEventListener('drop', reachedParent);
    const event = fire(view, 'drop', { files: [image('a.png')] });
    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(view.state.doc.toString()).toBe('ab![](_assets/x1.png)c'));
    expect(reachedParent).not.toHaveBeenCalled();
  });

  it('leaves a drop alone when any file is not an image', () => {
    const save = vi.fn();
    const { view } = mount(save);
    const reachedParent = vi.fn();
    view.dom.parentElement!.addEventListener('drop', reachedParent);
    fire(view, 'drop', { files: [image('a.png'), new File(['x'], 'a.md', { type: 'text/markdown' })] });
    expect(save).not.toHaveBeenCalled();
    expect(reachedParent).toHaveBeenCalled();
  });

  it('ignores a drop in a read-only editor', () => {
    const save = vi.fn();
    const { view } = mount(save, { readOnly: true });
    fire(view, 'drop', { files: [image('a.png')] });
    expect(save).not.toHaveBeenCalled();
  });
});
