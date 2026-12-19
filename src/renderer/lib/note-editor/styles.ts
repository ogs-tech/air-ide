import type { Theme } from '@mui/material/styles';

/** `sx` of the box around a note's editor: the classes the inline image widgets use. */
export function noteImageSx(theme: Theme): Record<string, object> {
  const { palette, ogs } = theme;
  return {
    '& .cm-note-image': { padding: '4px 0 8px' },
    '& .cm-note-image img': { maxWidth: '100%', display: 'block', borderRadius: `${ogs.radius.xs}px` },
    '& .cm-note-image-missing': {
      display: 'inline-block',
      padding: '2px 8px',
      fontSize: '0.75rem',
      color: palette.text.secondary,
      border: `1px dashed ${palette.divider}`,
      borderRadius: `${ogs.radius.xs}px`,
    },
  };
}
