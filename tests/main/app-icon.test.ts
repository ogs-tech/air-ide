import { describe, expect, it, vi } from 'vitest';
import { applyDockIcon, windowIconOptions } from '../../src/main/app-icon.js';

describe('windowIconOptions', () => {
  it('sets no window icon on macOS', () => {
    expect(windowIconOptions('darwin', '/i.png')).toEqual({});
  });

  it('sets the window icon elsewhere', () => {
    expect(windowIconOptions('linux', '/i.png')).toEqual({ icon: '/i.png' });
  });
});

describe('applyDockIcon', () => {
  it('applies the dock icon when there is a dock', () => {
    const setIcon = vi.fn();
    applyDockIcon({ setIcon }, '/i.png');
    expect(setIcon).toHaveBeenCalledWith('/i.png');
  });

  it('does nothing without a dock', () => {
    expect(() => applyDockIcon(undefined, '/i.png')).not.toThrow();
  });
});
