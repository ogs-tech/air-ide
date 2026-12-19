import { describe, expect, it } from 'vitest';
import { imageProblem, MAX_IMAGE_BYTES, resolveNoteSrc } from '../../src/shared/notes.js';

describe('resolveNoteSrc', () => {
  it.each([
    ['a.md', '_assets/x.png', '_assets/x.png'],
    ['daily/a.md', '../_assets/x.png', '_assets/x.png'],
    ['daily/a.md', './b.png', 'daily/b.png'],
    ['a.md', '../x.png', null],
    ['a.md', '/etc/x.png', null],
    ['a.md', 'file:///etc/x.png', null],
    ['a.md', '', null],
  ])('resolves %s + %s', (note, src, expected) => expect(resolveNoteSrc(note, src)).toBe(expected));
});

describe('imageProblem', () => {
  it('names what is wrong with an image', () => {
    expect(imageProblem('image/png', MAX_IMAGE_BYTES)).toBeNull();
    expect(imageProblem('image/png', MAX_IMAGE_BYTES + 1)).toBe('Imagem maior que 10 MB.');
    expect(imageProblem('image/tiff', 10)).toBe('Formato de imagem não suportado. Use PNG, JPG, GIF ou WebP.');
  });
});
