import type { Theme } from '@mui/material/styles';

const FOOTER = '"Com “When relevant, read”, o agente só lê quando precisar."';

/** `sx` of the box around the editor: the classes the link extensions add. */
export function instructionLinkSx(theme: Theme): Record<string, object> {
  const { palette, ogs } = theme;
  return {
    '& .cm-instruction-link, & .cm-instruction-link span': { color: palette.info.main, textDecoration: 'underline' },
    '& .cm-instruction-broken, & .cm-instruction-broken span': { color: palette.error.main, textDecorationStyle: 'wavy' },
    '& .cm-instruction-path, & .cm-instruction-path span': { color: palette.text.disabled, textDecoration: 'none' },
    '& .cm-instruction-hover': { padding: '8px 10px', maxWidth: 360, fontSize: '0.75rem' },
    '& .cm-instruction-peek': {
      whiteSpace: 'pre-wrap',
      maxHeight: 160,
      overflow: 'auto',
      maxWidth: 360,
      fontFamily: ogs.fonts.mono,
      fontSize: '0.75rem',
      marginBottom: '6px',
    },
    '& .cm-instruction-title': { fontWeight: 600 },
    '& .cm-instruction-note': { color: palette.text.secondary, display: 'inline-block', margin: '0 8px 6px 0' },
    '& .cm-instruction-title + .cm-instruction-note': { display: 'block' },
    '& .cm-instruction-action': {
      font: 'inherit',
      marginRight: '6px',
      padding: '2px 8px',
      cursor: 'pointer',
      color: palette.text.primary,
      background: 'transparent',
      border: `1px solid ${palette.divider}`,
      borderRadius: `${ogs.radius.xs}px`,
    },
    '& .cm-instruction-extract': { padding: '6px 8px', display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.75rem' },
    '& .cm-instruction-extract input': {
      font: 'inherit',
      fontFamily: ogs.fonts.mono,
      width: 160,
      padding: '2px 6px',
      color: palette.text.primary,
      background: ogs.surfaces.input,
      border: `1px solid ${palette.divider}`,
      borderRadius: `${ogs.radius.xs}px`,
    },
    '& .cm-instruction-completion::after': {
      content: FOOTER,
      display: 'block',
      padding: '4px 8px',
      fontSize: '0.6875rem',
      color: palette.text.secondary,
      borderTop: `1px solid ${palette.divider}`,
    },
  };
}
