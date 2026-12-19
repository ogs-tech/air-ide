import { describe, expect, it, vi } from 'vitest';
import { buildNotesHandlers } from '../../../src/main/ipc/notes-handlers.js';
import type { NotesService } from '../../../src/main/application/services/notes-service.js';

function fakeService() {
  return {
    list: vi.fn(async () => [{ name: 'a.md', kind: 'file' as const }]),
    create: vi.fn(async () => undefined),
    rename: vi.fn(async () => ({ path: 'b.md' })),
    trash: vi.fn(async () => ({ failed: [] })),
    open: vi.fn(async () => ({ absolutePath: '/n/a.md' })),
    saveDrawing: vi.fn(async () => undefined),
    saveAsset: vi.fn(async () => ({ src: '_assets/x.png' })),
    readAsset: vi.fn(async () => ({ dataUrl: 'data:image/png;base64,AA==' })),
  };
}
const asService = (s: ReturnType<typeof fakeService>) => s as unknown as NotesService;

describe('notes handlers', () => {
  it('delegates every method with validated params', async () => {
    const svc = fakeService();
    const h = buildNotesHandlers(() => asService(svc));
    expect(await h['notes.list']!({ dir: 'air' })).toEqual([{ name: 'a.md', kind: 'file' }]);
    expect(svc.list).toHaveBeenCalledWith('air');
    await h['notes.list']!(undefined);
    expect(svc.list).toHaveBeenLastCalledWith('');
    await h['notes.create']!({ path: 'a.md', kind: 'file' });
    expect(svc.create).toHaveBeenCalledWith('a.md', 'file');
    expect(await h['notes.rename']!({ path: 'a.md', newName: 'b.md' })).toEqual({ path: 'b.md' });
    expect(svc.rename).toHaveBeenCalledWith('a.md', 'b.md');
    await h['notes.trash']!({ paths: ['a.md'] });
    expect(svc.trash).toHaveBeenCalledWith(['a.md']);
    expect(await h['notes.open']!({ path: 'a.md' })).toEqual({ absolutePath: '/n/a.md' });
    expect(svc.open).toHaveBeenCalledWith('a.md');
    const bytes = new Uint8Array([1, 2]);
    expect(await h['notes.saveAsset']!({ notePath: 'a.md', mime: 'image/png', bytes })).toEqual({ src: '_assets/x.png' });
    expect(svc.saveAsset).toHaveBeenCalledWith('a.md', 'image/png', bytes);
    expect(await h['notes.readAsset']!({ notePath: 'a.md', src: 'x.png' })).toEqual({ dataUrl: 'data:image/png;base64,AA==' });
    expect(svc.readAsset).toHaveBeenCalledWith('a.md', 'x.png');
  });

  it('accepts the drawing kind and delegates saveDrawing', async () => {
    const svc = fakeService();
    const h = buildNotesHandlers(() => asService(svc));
    await h['notes.create']!({ path: 'a.excalidraw.svg', kind: 'drawing' });
    expect(svc.create).toHaveBeenCalledWith('a.excalidraw.svg', 'drawing');
    const png = new Uint8Array([1]);
    await h['notes.saveDrawing']!({ path: 'a.excalidraw.svg', svg: '<svg/>', png });
    expect(svc.saveDrawing).toHaveBeenCalledWith('a.excalidraw.svg', '<svg/>', png);
  });

  it('rejects saveDrawing with an empty svg or a non-bytes png', async () => {
    const svc = fakeService();
    const h = buildNotesHandlers(() => asService(svc));
    await expect(h['notes.saveDrawing']!({ path: 'a.excalidraw.svg', svg: '', png: new Uint8Array(1) })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.saveDrawing']!({ path: 'a.excalidraw.svg', svg: '<svg/>', png: 'x' })).rejects.toMatchObject({ kind: 'validation' });
    expect(svc.saveDrawing).not.toHaveBeenCalled();
  });

  it('rejects saveAsset with bad bytes or a missing notePath', async () => {
    const svc = fakeService();
    const h = buildNotesHandlers(() => asService(svc));
    await expect(h['notes.saveAsset']!({ notePath: 'a.md', mime: 'image/png', bytes: 'abc' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.saveAsset']!({ notePath: 'a.md', mime: 'image/png', bytes: new Uint8Array(0) })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.saveAsset']!({ mime: 'image/png', bytes: new Uint8Array(1) })).rejects.toMatchObject({ kind: 'validation' });
    expect(svc.saveAsset).not.toHaveBeenCalled();
  });

  it('rejects a missing or non-string path and an unknown kind', async () => {
    const svc = fakeService();
    const h = buildNotesHandlers(() => asService(svc));
    await expect(h['notes.create']!({ kind: 'file' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.open']!({ path: 3 })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.rename']!({ path: 'a.md' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.create']!({ path: 'a.md', kind: 'symlink' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(h['notes.trash']!({ paths: [] })).rejects.toMatchObject({ kind: 'validation' });
    expect(svc.create).not.toHaveBeenCalled();
  });

  it('resolves the service per call so a scope switch is picked up', async () => {
    const first = fakeService();
    const second = fakeService();
    let current = first;
    const h = buildNotesHandlers(() => asService(current));
    await h['notes.open']!({ path: 'a.md' });
    current = second;
    await h['notes.open']!({ path: 'a.md' });
    expect(first.open).toHaveBeenCalledTimes(1);
    expect(second.open).toHaveBeenCalledTimes(1);
  });
});
