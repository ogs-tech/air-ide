import { Box, ThemeProvider } from '@mui/material';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { instructionLinkSx } from '../../../../src/renderer/lib/instruction-links/styles.js';
import { createAppTheme } from '../../../../src/renderer/theme.js';

describe('instructionLinkSx', () => {
  it('keeps the tooltip spacing in pixels, not theme spacing units', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <Box sx={instructionLinkSx(theme)}>
          <div className="cm-instruction-peek" data-testid="peek" />
          <button className="cm-instruction-action" data-testid="action" />
          <div className="cm-instruction-extract" data-testid="extract" />
        </Box>
      </ThemeProvider>,
    );
    expect(getComputedStyle(screen.getByTestId('peek')).marginBottom).toBe('6px');
    expect(getComputedStyle(screen.getByTestId('action')).marginRight).toBe('6px');
    // jsdom does not compute the `border-radius` shorthand, so the declared value is what can be checked.
    expect(instructionLinkSx(theme)['& .cm-instruction-action']).toMatchObject({ borderRadius: `${theme.ogs.radius.xs}px` });
    expect(getComputedStyle(screen.getByTestId('extract')).gap).toBe('4px');
  });

  it('gives the broken-link explanation its own line, so both actions sit together', () => {
    const theme = createAppTheme('light');
    render(
      <ThemeProvider theme={theme}>
        <Box sx={instructionLinkSx(theme)}>
          <div className="cm-instruction-title" />
          <div className="cm-instruction-note" data-testid="explanation" />
        </Box>
      </ThemeProvider>,
    );
    expect(getComputedStyle(screen.getByTestId('explanation')).display).toBe('block');
  });
});
