import { describe, it, expect, vi } from 'vitest';
import { buildInstructionPartHandlers } from '../../../src/main/ipc/instruction-part-handlers.js';

const setup = () => {
  const service = {
    list: vi.fn(async () => []),
    save: vi.fn(async () => 'saved'),
    usage: vi.fn(async () => 'usage'),
    rename: vi.fn(async () => 'renamed'),
    delete: vi.fn(async () => undefined),
    mainPath: vi.fn(() => '/h/.air-ide/instructions/instructions.md'),
  };
  return { service, handlers: buildInstructionPartHandlers(service as never) };
};
const level = { scope: 'workspace', folder: '/w/api' };

describe('instructionPart handlers', () => {
  it('instructionPart.mainPath answers the level’s file', async () => {
    const { service, handlers } = setup();
    await expect(handlers['instructionPart.mainPath']!({ level })).resolves.toEqual({ absolutePath: '/h/.air-ide/instructions/instructions.md' });
    expect(service.mainPath).toHaveBeenCalledWith(level);
  });

  it('passes each method its parameters', async () => {
    const { service, handlers } = setup();
    await handlers['instructionPart.list']!(undefined);
    await handlers['instructionPart.save']!({ level, name: 'a', content: '', isCreate: true });
    await handlers['instructionPart.usage']!({ level: { scope: 'personal' }, name: 'a' });
    await handlers['instructionPart.rename']!({ level, name: 'a', newName: 'b', updateLinks: false });
    await handlers['instructionPart.delete']!({ level, name: 'a' });
    expect(service.save).toHaveBeenCalledWith({ level, name: 'a', content: '', isCreate: true });
    expect(service.usage).toHaveBeenCalledWith({ level: { scope: 'personal' }, name: 'a' });
    expect(service.rename).toHaveBeenCalledWith({ level, name: 'a', newName: 'b', updateLinks: false });
    expect(service.delete).toHaveBeenCalledWith({ level, name: 'a' });
    expect(service.list).toHaveBeenCalled();
  });

  it.each([
    ['instructionPart.save', { level: { scope: 'other' }, name: 'a', content: '', isCreate: true }],
    ['instructionPart.save', { level, name: 'a', isCreate: true }],
    ['instructionPart.save', { level, name: 'a', content: '' }],
    ['instructionPart.rename', { level, name: 'a', newName: '', updateLinks: true }],
    ['instructionPart.delete', { name: 'a' }],
  ])('%s rejects %o', async (method, params) => {
    const { handlers } = setup();
    await expect(handlers[method]!(params)).rejects.toMatchObject({ kind: 'validation' });
  });
});
