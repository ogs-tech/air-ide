import { codeRanges } from '../../../shared/parts.js';

export interface ImageLink {
  /** The target, percent-decoded. */
  src: string;
  alt: string;
  /** End of the line the link sits on — where its image is drawn. */
  to: number;
}

// `![alt](target)`, target bare or in <…>, optional "title".
const IMAGE = /!\[((?:\\.|[^\]\\\n])*)\]\((?:<([^>\n]*)>|([^()\s]*))(?:[ \t]+"[^"\n]*")?\)/g;

/** Decodes each valid `%XX` run and keeps a malformed one as written. */
function decode(target: string): string {
  return target.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
}

export function findImageLinks(markdown: string): ImageLink[] {
  const code = codeRanges(markdown);
  const links: ImageLink[] = [];
  for (const match of markdown.matchAll(IMAGE)) {
    const from = match.index;
    if (code.some(([start, end]) => from >= start && from < end)) continue;
    const end = from + match[0].length;
    const lineEnd = markdown.indexOf('\n', end);
    links.push({ src: decode(match[2] ?? match[3] ?? ''), alt: match[1] ?? '', to: lineEnd === -1 ? markdown.length : lineEnd });
  }
  return links;
}

/** `![](…)` for a path, escaping only what would break the link so accents stay readable. */
export function imageMarkdown(src: string): string {
  const escaped = src.replace(/[\s()<>#?%]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
  return `![](${escaped})`;
}
