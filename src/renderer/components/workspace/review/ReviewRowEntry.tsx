import { Box, alpha } from '@mui/material';

/** The waiting row's pill: opens the oldest pending diff, even after its tab was closed. */
export function ReviewRowEntry({
  label,
  pending,
  onOpen,
  testId,
}: {
  label: string;
  pending: number;
  onOpen: () => void;
  testId: string;
}): React.ReactElement {
  // The row is itself a button: keep the click and the keys from opening the session too.
  const open = (event: React.SyntheticEvent): void => {
    event.stopPropagation();
    event.preventDefault();
    onOpen();
  };
  return (
    <Box
      component="span"
      role="button"
      tabIndex={0}
      data-testid={testId}
      onClick={open}
      onKeyDown={(event: React.KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') open(event);
      }}
      sx={(theme) => ({
        flexShrink: 0,
        maxWidth: '70%',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        bgcolor: alpha(theme.palette.warning.main, 0.15),
        color: 'warning.main',
        borderRadius: '9px',
        px: 0.875,
        fontSize: '0.625rem',
        cursor: 'pointer',
        textDecoration: 'underline',
      })}
    >
      {pending > 1 ? `${label} +${pending - 1}` : label}
    </Box>
  );
}
