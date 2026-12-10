import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_COLORS,
  DEFAULT_PROFILE,
  DEFAULT_PROFILE_ID,
  PROFILE_COLORS,
  PROFILE_NAME_MAX,
  accountInitials,
  profileColor,
  validateProfileName,
} from '../../src/shared/account.js';

describe('accountInitials', () => {
  it('takes the first letter of the first two words', () => {
    expect(accountInitials({ name: 'Odenir Gomes', color: '#000' })).toBe('OG');
  });
  it('uses one letter for a single word', () => {
    expect(accountInitials({ name: 'odenir', color: '#000' })).toBe('O');
  });
  it('falls back to ? for a blank name', () => {
    expect(accountInitials({ name: '   ', color: '#000' })).toBe('?');
    expect(accountInitials({ name: '', color: '#000' })).toBe('?');
  });
});

describe('validateProfileName', () => {
  it('returns the trimmed name', () => {
    expect(validateProfileName('  Trabalho ', [], undefined)).toBe('Trabalho');
  });
  it('rejects an empty name', () => {
    expect(() => validateProfileName('   ', [])).toThrow();
  });
  it('rejects a name longer than the max', () => {
    expect(() => validateProfileName('x'.repeat(PROFILE_NAME_MAX + 1), [])).toThrow();
    expect(validateProfileName('x'.repeat(PROFILE_NAME_MAX), [])).toHaveLength(PROFILE_NAME_MAX);
  });
  it('rejects a case-insensitive duplicate', () => {
    expect(() => validateProfileName('trabalho', [{ id: 'a', name: 'Trabalho' }])).toThrow();
  });
  it('lets a profile keep its own name via selfId', () => {
    expect(validateProfileName('Trabalho', [{ id: 'a', name: 'Trabalho' }], 'a')).toBe('Trabalho');
  });
});

describe('profile model', () => {
  it('wraps the colour palette past its length', () => {
    const profiles = Array.from({ length: PROFILE_COLORS.length + 1 }, (_, i) => ({ id: `p${i}`, name: `P${i}` }));
    expect(profileColor(profiles, `p${PROFILE_COLORS.length}`)).toBe(PROFILE_COLORS[0]);
    expect(profileColor(profiles, 'p1')).toBe(PROFILE_COLORS[1]);
  });
  it('falls back to the first colour for an unknown profile', () => {
    expect(profileColor([], 'missing')).toBe(PROFILE_COLORS[0]);
  });
  it('exposes Padrão as the default profile', () => {
    expect(DEFAULT_PROFILE).toEqual({ id: DEFAULT_PROFILE_ID, name: 'Padrão' });
    expect(DEFAULT_PROFILE_ID).toBe('default');
    expect(ACCOUNT_COLORS.length).toBeGreaterThan(0);
  });
});
