import { Paper } from '@mui/material';
import { Kicker } from '../../../components/ds/Kicker.js';

/** One outlined block of the Contas page. */
export function AccountSection({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }): React.ReactElement {
  return (
    <Paper component="section" variant="outlined" data-testid={testId} sx={{ p: 3 }}>
      <Kicker component="h2">{title}</Kicker>
      {children}
    </Paper>
  );
}
