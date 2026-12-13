import type { Agent, Instruction, Skill } from '../../../../src/shared/entity.js';

const base = {
  description: 'd',
  scopes: ['personal' as const],
  metadata: { version: '1.0.0', createdAt: 'c', updatedAt: 'u' },
  source: { kind: 'workspace' as const },
  enabled: true,
};

export const skill = (over: Partial<Skill> = {}): Skill => ({ ...base, urn: 'urn:skill:x', kind: 'skill', name: 'x', content: 'B\n', ...over });

export const agent = (over: Partial<Agent> = {}): Agent => ({ ...base, urn: 'urn:agent:x', kind: 'agent', name: 'x', systemPrompt: 'B\n', ...over });

export const instruction = (over: Partial<Instruction> = {}): Instruction => ({
  ...base,
  urn: 'urn:instruction:default',
  kind: 'instruction',
  name: 'default',
  content: 'B\n',
  ...over,
});
