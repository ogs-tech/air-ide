import { describe, it, expect, vi } from 'vitest';
import { buildGuidanceHandlers } from '../../../src/main/ipc/guidance-handlers.js';

const seed = { urn: 'urn:instruction:default', kind: 'instruction', name: 'default', scopes: ['personal'], content: '' };

describe('guidance handlers', () => {
  it('guidance.save passes the level, the name, the text and the seed on', async () => {
    const service = { save: vi.fn(async () => 'part') };
    const handlers = buildGuidanceHandlers(service as never);
    const level = { scope: 'workspace', folder: '/w/api' };
    await expect(handlers['guidance.save']!({ level, name: 'tdd', content: '# TDD', seed })).resolves.toBe('part');
    expect(service.save).toHaveBeenCalledWith({ level, name: 'tdd', content: '# TDD', seed });
  });

  it.each([
    [{ level: { scope: 'other' }, name: 'tdd', content: '', seed }],
    [{ level: { scope: 'personal' }, content: '', seed }],
    [{ level: { scope: 'personal' }, name: 'tdd', content: '' }],
  ])('refuses invalid params %#', async (params) => {
    const handlers = buildGuidanceHandlers({ save: vi.fn() } as never);
    await expect(handlers['guidance.save']!(params)).rejects.toMatchObject({ kind: 'validation' });
  });
});
