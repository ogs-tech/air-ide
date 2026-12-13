import { stringify } from 'yaml';
import { parseMarkdown } from '../../../shared/frontmatter.js';
import type { Agent, Instruction, Skill } from '../../../shared/entity.js';
import { FRONTMATTER_KEYS, MANAGED_KEYS } from './frontmatter-keys.js';

/** The kinds that are edited as a Markdown file. */
export type EditableEntity = Skill | Agent | Instruction;

export interface ParsedText {
  entity: EditableEntity;
  /** `null` for an instruction and when the block could not be read. */
  frontmatter: Record<string, unknown> | null;
  yamlError: { line: number; message: string } | null;
  /** 1-based line of the closing `---`. */
  frontmatterEndLine: number | null;
}

const FENCE = '---';
const UNCLOSED = 'O frontmatter não fecha: falta a linha ---';

/** The text the editor shows for an entity: visible frontmatter and body; an instruction is its body only. */
export function toEditableText(entity: EditableEntity): string {
  if (entity.kind === 'instruction') return entity.content;
  const frontmatter: Record<string, unknown> = {
    name: entity.name,
    description: entity.description,
    ...(entity.kind === 'skill'
      ? entity.explicitOnly
        ? { 'disable-model-invocation': true }
        : {}
      : {
          ...(entity.model !== undefined ? { model: entity.model } : {}),
          ...(entity.tools !== undefined ? { tools: entity.tools } : {}),
          ...(entity.deniedTools !== undefined ? { deniedTools: entity.deniedTools } : {}),
        }),
    ...(entity.ext ?? {}),
  };
  const body = entity.kind === 'agent' ? entity.systemPrompt : entity.content;
  const terminator = body === '' || body.endsWith('\n') ? '' : '\n';
  // Unfolded: a wrapped long value would shift the line numbers problems point at.
  return `${FENCE}\n${stringify(frontmatter, { lineWidth: 0 })}${FENCE}\n\n${body}${terminator}`;
}

/** A YAML list, or the comma-separated string Claude Code also accepts. `undefined` when it is neither. */
export function toStringList(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.every((item) => typeof item === 'string') ? (value as string[]) : undefined;
  if (typeof value !== 'string' || value.startsWith('-')) return undefined;
  return value
    .replace(/^\[(.*)\]$/, '$1')
    .split(',')
    .map((item) => item.trim().replace(/^(["'])(.*)\1$/, '$2'))
    .filter((item) => item !== '');
}

function closingFence(lines: string[]): number {
  return lines[0] === FENCE ? lines.indexOf(FENCE, 1) : -1;
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function extOf(kind: 'skill' | 'agent', frontmatter: Record<string, unknown>): Record<string, unknown> | undefined {
  const known = new Set([...FRONTMATTER_KEYS[kind].map((k) => k.key), ...MANAGED_KEYS]);
  const entries = Object.entries(frontmatter).filter(([key]) => !known.has(key));
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function withVisibleFields(base: Skill | Agent, frontmatter: Record<string, unknown>, body: string): Skill | Agent {
  const ext = extOf(base.kind, frontmatter);
  const shared = {
    name: asText(frontmatter['name']),
    description: asText(frontmatter['description']),
    ...(ext !== undefined ? { ext } : {}),
  };
  if (base.kind === 'skill') {
    const { ext: _ext, explicitOnly: _explicitOnly, ...managed } = base;
    return {
      ...managed,
      ...shared,
      content: body,
      ...(frontmatter['disable-model-invocation'] === true ? { explicitOnly: true } : {}),
    };
  }
  const { ext: _ext, model: _model, tools: _tools, deniedTools: _deniedTools, ...managed } = base;
  const model = frontmatter['model'];
  const tools = toStringList(frontmatter['tools']);
  const deniedTools = toStringList(frontmatter['deniedTools']);
  return {
    ...managed,
    ...shared,
    systemPrompt: body,
    ...(typeof model === 'string' ? { model } : {}),
    ...(tools !== undefined ? { tools } : {}),
    ...(deniedTools !== undefined ? { deniedTools } : {}),
  };
}

function yamlProblem(err: unknown): { line: number; message: string } {
  const { message, linePos } = err as { message: string; linePos?: [{ line: number }] };
  const summary = (message.split('\n')[0] ?? '').replace(/ at line \d+, column \d+:?$/, '');
  // The YAML document starts on the line after the opening fence.
  return { line: (linePos?.[0].line ?? 1) + 1, message: `YAML inválido: ${summary}` };
}

/** Reads the editor text back into an entity. Managed fields always come from `base`. */
export function fromEditableText(base: EditableEntity, text: string): ParsedText {
  if (base.kind === 'instruction') {
    return { entity: { ...base, content: text }, frontmatter: null, yamlError: null, frontmatterEndLine: null };
  }
  const lines = text.split(/\r?\n/);
  const closing = closingFence(lines);
  if (lines[0] === FENCE && closing === -1) {
    return { entity: base, frontmatter: null, yamlError: { line: 1, message: UNCLOSED }, frontmatterEndLine: null };
  }
  const frontmatterEndLine = closing === -1 ? null : closing + 1;
  const body = closing === -1 ? text : lines.slice(closing + 1).join('\n').replace(/^\n/, '');
  const unreadable = (yamlError: { line: number; message: string }): ParsedText => ({
    entity: base.kind === 'agent' ? { ...base, systemPrompt: body } : { ...base, content: body },
    frontmatter: null,
    yamlError,
    frontmatterEndLine,
  });
  try {
    const { frontmatter } = parseMarkdown<unknown>(text);
    if (typeof frontmatter !== 'object' || frontmatter === null || Array.isArray(frontmatter)) {
      return unreadable({ line: 2, message: 'YAML inválido: use linhas no formato chave: valor' });
    }
    const record = frontmatter as Record<string, unknown>;
    return { entity: withVisibleFields(base, record, body), frontmatter: record, yamlError: null, frontmatterEndLine };
  } catch (err) {
    return unreadable(yamlProblem(err));
  }
}

/** 1-based line of a frontmatter key, or `null` when the frontmatter does not declare it. */
export function lineOfKey(text: string, key: string): number | null {
  const lines = text.split(/\r?\n/);
  const closing = closingFence(lines);
  for (let i = 1; i < closing; i++) {
    const match = /^([^\s:][^:]*?)[ \t]*:/.exec(lines[i] ?? '');
    if (match?.[1] === key) return i + 1;
  }
  return null;
}
