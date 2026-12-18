import { Alert, Button } from '@mui/material';
import type { DiskFollow } from '../../../hooks/use-disk-follow.js';

export function DiskConflictNotice({ follow }: { follow: DiskFollow }): React.ReactElement | null {
  if (!follow.conflict) return null;
  return (
    <Alert
      severity="warning"
      sx={{ borderRadius: 0, py: 0, flexShrink: 0 }}
      action={
        <>
          <Button size="small" color="inherit" onClick={follow.reload}>
            Recarregar
          </Button>
          <Button size="small" color="inherit" onClick={follow.keep}>
            Manter o meu
          </Button>
        </>
      }
    >
      O arquivo mudou no disco
    </Alert>
  );
}
