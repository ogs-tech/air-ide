import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEVTOOLS_WIDTH_KEY,
  clampDevToolsWidth,
  getDevToolsWidth,
  setDevToolsWidth,
} from '../../../src/renderer/lib/devtools-width-store.js';

beforeEach(() => localStorage.clear());

describe('devtools-width-store', () => {
  it('defaults to 420', () => {
    expect(getDevToolsWidth()).toBe(420);
  });

  it('clamps between 280 and 70% of the container', () => {
    expect(clampDevToolsWidth(100, 1000)).toBe(280);
    expect(clampDevToolsWidth(900, 1000)).toBe(700);
    expect(clampDevToolsWidth(500, 1000)).toBe(500);
  });

  it('never goes below the minimum even in a tiny container', () => {
    expect(clampDevToolsWidth(500, 300)).toBe(280);
  });

  it('persists the width in localStorage', () => {
    setDevToolsWidth(512);
    expect(localStorage.getItem(DEVTOOLS_WIDTH_KEY)).toBe('512');
    expect(getDevToolsWidth()).toBe(512);
  });

  it.each(['abc', 'NaN', '', '-5', '0', 'Infinity'])('falls back to 420 for a corrupt stored value %j', (raw) => {
    localStorage.setItem(DEVTOOLS_WIDTH_KEY, raw);
    expect(getDevToolsWidth()).toBe(420);
  });
});
