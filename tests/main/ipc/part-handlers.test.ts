import { describe, it, expect, vi } from 'vitest';
import { buildPartHandlers } from '../../../src/main/ipc/part-handlers.js';

const setup = () => {
  const service = {
    list: vi.fn(async () => []),
    save: vi.fn(async () => 'saved'),
    usage: vi.fn(async () => 'usage'),
    rename: vi.fn(async () => 'renamed'),
    mainPath: vi.fn(() => '/h/.air-ide/instructions/instructions.md'),
  };
  // Deleting goes through guidance, which takes the instruction line a guide added with the part.
  const guidance = { delete: vi.fn(async () => undefined) };
  return { service, guidance, handlers: buildPartHandlers(service as never, guidance as never) };
};
const level = { scope: 'workspace', folder: '/w/api' };

describe('instructionPart handlers', () => {
  it('part.mainPath answers the level’s file', async () => {
    const { service, handlers } = setup();
    await expect(handlers['part.mainPath']!({ level })).resolves.toEqual({ absolutePath: '/h/.air-ide/instructions/instructions.md' });
    expect(service.mainPath).toHaveBeenCalledWith(level);
  });

  it('passes each method its parameters', async () => {
    const { service, guidance, handlers } = setup();
    await handlers['part.list']!(undefined);
    await handlers['part.save']!({ level, name: 'a', content: '', isCreate: true });
    await handlers['part.usage']!({ level: { scope: 'personal' }, name: 'a' });
    await handlers['part.rename']!({ level, name: 'a', newName: 'b', updateLinks: false });
    await handlers['part.delete']!({ level, name: 'a' });
    const owner = { kind: 'instruction' };
    expect(service.save).toHaveBeenCalledWith({ level, owner, name: 'a', content: '', isCreate: true });
    expect(service.usage).toHaveBeenCalledWith({ level: { scope: 'personal' }, owner, name: 'a' });
    expect(service.rename).toHaveBeenCalledWith({ level, owner, name: 'a', newName: 'b', updateLinks: false });
    expect(guidance.delete).toHaveBeenCalledWith({ level, owner, name: 'a' });
    expect(service.list).toHaveBeenCalled();
  });

  it.each([
    ['part.save', { level: { scope: 'other' }, name: 'a', content: '', isCreate: true }],
    ['part.save', { level, name: 'a', isCreate: true }],
    ['part.save', { level, name: 'a', content: '' }],
    ['part.rename', { level, name: 'a', newName: '', updateLinks: true }],
    ['part.delete', { name: 'a' }],
    ['part.delete', { level, name: 'a', owner: { kind: 'skill', name: '../x' } }],
    ['part.linkUsage', { from: { level, kind: 'mcp', name: 'a' } }],
  ])('%s rejects %o', async (method, params) => {
    const { handlers } = setup();
    await expect(handlers[method]!(params)).rejects.toMatchObject({ kind: 'validation' });
  });
});
