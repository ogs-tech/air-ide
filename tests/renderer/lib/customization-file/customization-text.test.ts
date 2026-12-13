import { describe, expect, it } from 'vitest';
import { fromEditableText, lineOfKey, toEditableText } from '../../../../src/renderer/lib/customization-file/customization-text.js';
import type { Agent, Skill } from '../../../../src/shared/entity.js';
import { agent, instruction, skill } from './fixtures.js';

describe('toEditableText', () => {
  it('renders a skill with only visible keys', () => {
    expect(toEditableText(skill({ name: 'review-pr', description: 'Revisa PRs', explicitOnly: true, content: 'Body\n' }))).toBe(
      '---\nname: review-pr\ndescription: Revisa PRs\ndisable-model-invocation: true\n---\n\nBody\n',
    );
  });

  it('omits disable-model-invocation when false and keeps ext keys after known ones', () => {
    const text = toEditableText(skill({ ext: { 'argument-hint': '[pr]' } }));
    expect(text).not.toContain('disable-model-invocation');
    expect(text.indexOf('argument-hint')).toBeGreaterThan(text.indexOf('description'));
  });

  it('keeps a long description on one line', () => {
    const description = 'word '.repeat(40).trim();
    expect(toEditableText(skill({ description }))).toContain(`description: ${description}\n`);
  });

  it('renders an instruction as its body only', () => {
    expect(toEditableText(instruction({ content: '# Regras\n' }))).toBe('# Regras\n');
  });
});

describe('fromEditableText', () => {
  it('preserves managed fields from base', () => {
    const base = skill({ scopes: ['workspace'], scopeId: 'w1', metadata: { version: '1.2.0', createdAt: 'c', updatedAt: 'u' } });
    const { entity } = fromEditableText(base, '---\nname: x\ndescription: d\nscopes: [personal]\n---\n\nB\n');
    expect(entity).toMatchObject({ name: 'x', scopes: ['workspace'], scopeId: 'w1', metadata: { version: '1.2.0' } });
    expect(entity.ext).toBeUndefined();
  });

  it('round-trips ext keys including lenient-YAML values', () => {
    const text = '---\nname: x\ndescription: Use when: reviewing\nargument-hint: [pr] [base]\n---\n\nB\n';
    const parsed = fromEditableText(skill(), text);
    expect(parsed.yamlError).toBeNull();
    expect(parsed.entity.ext).toEqual({ 'argument-hint': '[pr] [base]' });
    expect(toEditableText(parsed.entity)).toContain('argument-hint');
  });

  it('maps disable-model-invocation to explicitOnly and agent keys to fields', () => {
    const parsedSkill = fromEditableText(skill(), '---\nname: x\ndescription: d\ndisable-model-invocation: true\n---\n');
    expect((parsedSkill.entity as Skill).explicitOnly).toBe(true);
    const parsedAgent = fromEditableText(agent(), '---\nname: x\ndescription: d\nmodel: opus\ntools:\n  - Read\n---\n\nP\n');
    expect(parsedAgent.entity).toMatchObject({ model: 'opus', tools: ['Read'], systemPrompt: 'P\n' });
  });

  it('drops a known field once its key is removed', () => {
    const base = agent({ model: 'opus', tools: ['Read'], ext: { color: 'red' } });
    const { entity } = fromEditableText(base, '---\nname: x\ndescription: d\n---\n');
    expect((entity as Agent).model).toBeUndefined();
    expect((entity as Agent).tools).toBeUndefined();
    expect(entity.ext).toBeUndefined();
  });

  it.each(['tools: Read, Grep', 'tools: [Read, Grep]\ndescription2: Use when: x'])('reads comma-separated tools (%s)', (line) => {
    const { entity } = fromEditableText(agent(), `---\nname: x\ndescription: d\n${line}\n---\n`);
    expect((entity as Agent).tools).toEqual(['Read', 'Grep']);
  });

  it('only the first closing --- ends the frontmatter', () => {
    const { entity, frontmatterEndLine } = fromEditableText(skill(), '---\nname: x\ndescription: d\n---\n\nA\n---\nB\n');
    expect(frontmatterEndLine).toBe(4);
    expect((entity as Skill).content).toBe('A\n---\nB\n');
  });

  it('reports an unclosed frontmatter as yamlError on line 1', () => {
    const parsed = fromEditableText(skill(), '---\nname: x\n');
    expect(parsed.yamlError).toEqual({ line: 1, message: 'O frontmatter não fecha: falta a linha ---' });
    expect(parsed.frontmatter).toBeNull();
  });

  it('reports unreadable YAML on its line and still takes the body', () => {
    const parsed = fromEditableText(skill(), '---\n[oops\n---\n\nNew\n');
    expect(parsed.yamlError?.message).toMatch(/^YAML inválido: /);
    expect(parsed.yamlError?.line).toBeGreaterThan(1);
    expect((parsed.entity as Skill).content).toBe('New\n');
  });

  it('takes the whole text as body for an instruction', () => {
    const parsed = fromEditableText(instruction(), '---\nnot frontmatter\n');
    expect(parsed.yamlError).toBeNull();
    expect((parsed.entity as { content: string }).content).toBe('---\nnot frontmatter\n');
  });
});

describe('lineOfKey', () => {
  it('finds a key inside the frontmatter only', () => {
    const text = '---\nname: x\ndescription: d\n---\n\nmodel: y\n';
    expect(lineOfKey(text, 'description')).toBe(3);
    expect(lineOfKey(text, 'model')).toBeNull();
    expect(lineOfKey('name: x\n', 'name')).toBeNull();
  });
});
