import { Alert } from '@mui/material';

interface ReadOnlyNoticeProps {
  pluginId: string;
  /** A skill of the app's own plugin: there is nothing to edit or unlink. */
  app?: boolean;
}

export function ReadOnlyNotice({ pluginId, app = false }: ReadOnlyNoticeProps): React.ReactElement {
  return (
    <Alert severity="info" sx={{ mb: 2 }} data-testid="read-only-notice">
      {app ? (
        'Esta skill vem com o app e é somente leitura.'
      ) : (
        <>
          Este item vem do plugin <strong>{pluginId}</strong> e é somente leitura. Para mudar, edite o plugin ou desvincule-o.
        </>
      )}
    </Alert>
  );
}
