import { Box, FormControlLabel, Switch, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';

export type PageMode = 'file' | 'preview';

interface PageHeaderProps {
  title: string;
  kindLabel: string;
  /** A draft whose name lives outside the file: the title is an input. */
  nameField?: { value: string; error: string | undefined; onChange: (value: string) => void } | undefined;
  mode: PageMode;
  onModeChange: (mode: PageMode) => void;
  /** Omitted when the item cannot be turned off (plugin items). */
  enabled?: { value: boolean; onChange: (value: boolean) => void } | undefined;
}

export function PageHeader({ title, kindLabel, nameField, mode, onModeChange, enabled }: PageHeaderProps): React.ReactElement {
  return (
    <Box sx={{ display: 'flex', alignItems: nameField ? 'flex-start' : 'center', gap: 1.5, flexWrap: 'wrap' }}>
      {nameField ? (
        <TextField
          label="Nome"
          placeholder="nome-da-instrucao"
          size="small"
          autoFocus
          value={nameField.value}
          onChange={(e) => nameField.onChange(e.target.value)}
          error={nameField.error !== undefined}
          helperText={nameField.error}
        />
      ) : (
        <Typography variant="subtitle1" component="h2" data-testid="page-title" sx={{ fontWeight: 600 }}>
          {title}
        </Typography>
      )}
      <Typography variant="body2" color="text.secondary">
        {kindLabel}
      </Typography>
      <Box sx={{ flex: 1 }} />
      <ToggleButtonGroup exclusive size="small" value={mode} onChange={(_, value: PageMode | null) => value && onModeChange(value)}>
        <ToggleButton value="file">Arquivo</ToggleButton>
        <ToggleButton value="preview">Visualizar</ToggleButton>
      </ToggleButtonGroup>
      {enabled && (
        <FormControlLabel
          label="Ativa"
          labelPlacement="start"
          sx={{ mr: 0 }}
          control={<Switch size="small" checked={enabled.value} onChange={(e) => enabled.onChange(e.target.checked)} />}
        />
      )}
    </Box>
  );
}
