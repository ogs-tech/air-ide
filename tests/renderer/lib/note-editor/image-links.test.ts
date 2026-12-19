import { describe, expect, it } from 'vitest';
import { findImageLinks, imageMarkdown } from '../../../../src/renderer/lib/note-editor/image-links.js';

describe('findImageLinks', () => {
  it('finds each image link with its line end', () => {
    expect(findImageLinks('a\n![x](b.png) c\n')).toEqual([{ src: 'b.png', alt: 'x', to: 15 }]);
  });

  it.each([
    ['![](<my file.png>)', 'my file.png'],
    ['![](my%20file.png "title")', 'my file.png'],
    ['![](100%.png)', '100%.png'],
  ])('reads the target of %s', (md, src) => expect(findImageLinks(md)[0]?.src).toBe(src));

  it('ignores plain links, inline code and fenced code', () => {
    expect(findImageLinks('[a](b.png) `![](b.png)`\n\n```\n![](b.png)\n```')).toEqual([]);
  });

  it.each(['Reunião (1)-1.excalidraw.svg', 'a b#c?.png', '50%.png'])('round-trips %s', (name) =>
    expect(findImageLinks(imageMarkdown(name))).toMatchObject([{ src: name }]),
  );

  it('keeps accents readable in the written link', () => {
    expect(imageMarkdown('Reunião (1).png')).toBe('![](Reunião%20%281%29.png)');
  });
});
