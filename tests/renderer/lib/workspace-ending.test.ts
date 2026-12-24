import { describe, it, expect } from 'vitest';
import { endingSummary } from '../../../src/renderer/lib/workspace-ending.js';

describe('endingSummary', () => {
  it('counts what would end, and says nothing when nothing would', () => {
    expect(endingSummary(0, 0)).toBeNull();
    expect(endingSummary(1, 2)).toBe('Encerra 1 sessão e 2 terminais em execução.');
    expect(endingSummary(2, 0)).toBe('Encerra 2 sessões em execução.');
    expect(endingSummary(0, 1)).toBe('Encerra 1 terminal em execução.');
  });
});
