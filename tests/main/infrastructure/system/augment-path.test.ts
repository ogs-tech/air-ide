import { describe, expect, it } from 'vitest';
import { augmentPath } from '../../../../src/main/infrastructure/system/augment-path.js';

describe('augmentPath', () => {
  it("appends Homebrew bin dirs to launchd's minimal macOS PATH", () => {
    expect(augmentPath('/usr/bin:/bin:/usr/sbin:/sbin', 'darwin')).toBe(
      '/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin',
    );
  });

  it('keeps an inherited order and adds nothing already present', () => {
    expect(augmentPath('/opt/homebrew/bin:/usr/bin', 'darwin')).toBe(
      '/opt/homebrew/bin:/usr/bin:/usr/local/bin',
    );
  });

  it('handles a missing PATH on macOS', () => {
    expect(augmentPath(undefined, 'darwin')).toBe('/opt/homebrew/bin:/usr/local/bin');
  });

  it("adds the user's ~/.local/bin (native claude install) when a home is given", () => {
    expect(augmentPath('/usr/bin', 'darwin', '/Users/me')).toBe(
      '/usr/bin:/Users/me/.local/bin:/opt/homebrew/bin:/usr/local/bin',
    );
    expect(augmentPath('/Users/me/.local/bin:/usr/bin', 'darwin', '/Users/me')).toBe(
      '/Users/me/.local/bin:/usr/bin:/opt/homebrew/bin:/usr/local/bin',
    );
  });

  it('leaves other platforms untouched', () => {
    expect(augmentPath('/usr/bin', 'linux')).toBe('/usr/bin');
    expect(augmentPath(undefined, 'win32')).toBeUndefined();
  });
});
