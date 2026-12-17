import { describe, it, expect, beforeEach, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { CustomizationPage } from '../../../../src/renderer/components/workspace/customization-page/CustomizationPage.js';
import { mockApi, ok, renderWithShell } from '../../test-utils.js';
import type { Skill } from '../../../../src/shared/entity.js';

const skill = (provenance: 'app' | 'workspace-managed', pluginId: string): Skill => ({
  urn: `urn:skill:${pluginId}:commit`,
  kind: 'skill',
  enabled: true,
  name: 'commit',
  description: 'Propose a commit',
  scopes: ['personal'],
  metadata: { version: '0.1.0', createdAt: '', updatedAt: '' },
  source: { kind: 'plugin', pluginId, provenance },
  content: 'Make one commit.',
  ...(provenance === 'app' ? { ext: { path: 'skills/commit/SKILL.md' } } : {}),
});

beforeEach(() => {
  mockApi().mockImplementation(async () => ok(undefined));
});

const open = (value: Skill) =>
  renderWithShell(<CustomizationPage initial={value} isCreate={false} workspaceId={null} onSaved={vi.fn()} onDirtyChange={vi.fn()} />);

describe('CustomizationPage of an AIR skill', () => {
  it('says it ships with the app, where it sits in the plugin, and offers no save or channel state', () => {
    open(skill('app', 'air'));
    expect(screen.getByTestId('read-only-notice')).toHaveTextContent('Esta skill vem com o app e é somente leitura.');
    expect(screen.getByText('Plugin AIR')).toBeInTheDocument();
    expect(screen.getByText('skills/commit/SKILL.md')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('channel-dots')).not.toBeInTheDocument();
  });

  it('keeps the current notice for another plugin’s skill', () => {
    open(skill('workspace-managed', 'superpowers'));
    expect(screen.getByTestId('read-only-notice')).toHaveTextContent('Este item vem do plugin superpowers e é somente leitura.');
  });
});
