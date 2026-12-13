import { Alert } from '@mui/material';

interface ReadOnlyNoticeProps {
  pluginId: string;
}

export function ReadOnlyNotice({ pluginId }: ReadOnlyNoticeProps): React.ReactElement {
  return (
    <Alert severity="info" sx={{ mb: 2 }} data-testid="read-only-notice">
      Este item vem do plugin <strong>{pluginId}</strong> e é somente leitura. Para mudar, edite o plugin ou desvincule-o.
    </Alert>
  );
}
