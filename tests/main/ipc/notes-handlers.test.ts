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
