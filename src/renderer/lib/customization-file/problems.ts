import { lineOfKey, toStringList, type ParsedText } from './customization-text.js';
import { FRONTMATTER_KEYS, MANAGED_KEYS, type ValueType } from './frontmatter-keys.js';

export interface Problem {
  /** 1-based. */
  line: number;
  severity: 'error' | 'warning';
  /** pt-BR. */
  message: string;
}

export const NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
export const DESCRIPTION_MAX = 1024;

/** Legit Claude Code keys that sit close to a known one — never flagged as a typo. */
const NOT_A_TYPO: ReadonlySet<string> = new Set(['hooks']);

const EXPECTED: Record<ValueType, string> = { string: 'texto', boolean: 'sim/não', 'string-list': 'lista' };

export function slugify(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function nameMessage(name: string): string {
  return `Use minúsculas, números e hífen, como ${slugify(name) || 'review-pr'}`;
}

/** A required field not filled in yet — a draft says so in the footer, not on the line. */
export function isMissingRequired(problem: Problem): boolean {
  return problem.message === 'Falta name' || problem.message === 'Falta description';
}

function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] as number) + 1, (current[j - 1] as number) + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length] as number;
}

function hasType(value: unknown, type: ValueType): boolean {
  if (type === 'string') return typeof value === 'string';
  if (type === 'boolean') return typeof value === 'boolean';
  return toStringList(value) !== undefined;
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function byLine(a: Problem, b: Problem): number {
  return a.line - b.line;
}

export function analyzeCustomizationText(
  kind: 'skill' | 'agent' | 'instruction',
  text: string,
  parsed: ParsedText,
): Problem[] {
  // An instruction has no frontmatter; its name and description are page fields.
  if (kind === 'instruction') return [];
  if (parsed.yamlError !== null) return [{ ...parsed.yamlError, severity: 'error' }];

  const frontmatter = parsed.frontmatter ?? {};
  const keys = FRONTMATTER_KEYS[kind];
  const problems: Problem[] = [];
  const report = (key: string, message: string, severity: Problem['severity'] = 'error'): void => {
    problems.push({ line: lineOfKey(text, key) ?? 1, severity, message });
  };

  for (const { key, type } of keys) {
    const value = frontmatter[key];
    const required = key === 'name' || key === 'description';
    if (required && isEmpty(value)) report(key, `Falta ${key}`);
    else if (value === undefined || value === null) continue;
    else if (!hasType(value, type)) report(key, `${key} espera ${EXPECTED[type]}`);
    else if (key === 'name' && !NAME_PATTERN.test(value as string)) report(key, nameMessage(value as string));
    else if (key === 'description' && (value as string).length > DESCRIPTION_MAX) {
      report(key, `description passa de ${DESCRIPTION_MAX} caracteres`);
    }
  }

  const known = keys.map((k) => k.key);
  for (const key of Object.keys(frontmatter)) {
    if (known.includes(key) || MANAGED_KEYS.includes(key) || NOT_A_TYPO.has(key)) continue;
    const meant = known.find((candidate) => editDistance(key, candidate) <= 2);
    if (meant !== undefined) report(key, `Quis dizer ${meant}?`, 'warning');
  }

  return problems.sort(byLine);
}

/** Main's `details.errors` placed on the line of the key they name. */
export function serverProblems(text: string, errors: ReadonlyArray<{ path: string; message: string }>): Problem[] {
  return errors
    .map(({ path }): Problem => {
      const key = path.split('.')[0] ?? path;
      const line = lineOfKey(text, key);
      const source = line === null ? '' : (text.split(/\r?\n/)[line - 1] ?? '');
      const value = source.slice(source.indexOf(':') + 1).trim();
      let message = `Valor inválido em ${path}`;
      if (key === 'name') message = nameMessage(value);
      else if (key === 'description' && value === '') message = 'Falta description';
      else if (key === 'description' && value.length > DESCRIPTION_MAX) {
        message = `description passa de ${DESCRIPTION_MAX} caracteres`;
      }
      return { line: line ?? 1, severity: 'error', message };
    })
    .sort(byLine);
}

export function summarizeProblems(problems: Problem[]): string | null {
  if (problems.length === 0) return null;
  const lines = [...new Set(problems.map((p) => p.line))].sort((a, b) => a - b);
  const list = lines.length === 1 ? `${lines[0]}` : `${lines.slice(0, -1).join(', ')} e ${lines.at(-1)}`;
  const count = problems.length === 1 ? '1 problema' : `${problems.length} problemas`;
  return `${count} · ${lines.length === 1 ? 'linha' : 'linhas'} ${list}`;
}
