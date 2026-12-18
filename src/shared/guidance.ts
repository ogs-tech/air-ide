import { partSlug } from './parts.js';

/**
 * How the AI should use a plugin, skill or agent is written in a part of the
 * level's instruction; the instruction gets one line pointing at it. These are
 * the pure rules for that part's name and that line.
 */

const RESERVED = 'instructions';

/** The part's name: the slug of what it is about; the reserved name gets a suffix. */
export function guidePartName(name: string): string {
  const slug = partSlug(name);
  return slug === RESERVED ? `${RESERVED}-uso` : slug;
}

export function guideLine(name: string, target: string): string {
  return `Ao usar ${name}, leia [${name}](${target})`;
}

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Adds the line on its own paragraph, unless the text already links `target`. */
export function addGuideLine(content: string, name: string, target: string): string {
  if (content.includes(`](${target})`)) return content;
  const base = content.replace(/\n+$/, '');
  const line = guideLine(name, target);
  return base === '' ? `${line}\n` : `${base}\n\n${line}\n`;
}

/** Removes the line `addGuideLine` wrote; one the user has edited is theirs and stays. */
export function removeGuideLine(content: string, target: string): string {
  const own = new RegExp(`^Ao usar (.+), leia \\[\\1\\]\\(${escapeRegExp(target)}\\)$`);
  const lines = content.split('\n');
  const at = lines.findIndex((line) => own.test(line));
  if (at === -1) return content;
  // The blank line that set the paragraph apart goes with it.
  const from = at > 0 && lines[at - 1] === '' ? at - 1 : at;
  lines.splice(from, at - from + 1);
  return lines.join('\n');
}

/** Whether the text has a guide line for `name`. */
export function hasGuide(content: string, name: string): boolean {
  return content.split('\n').some((line) => line.startsWith(`Ao usar ${name}, leia [${name}](`));
}
