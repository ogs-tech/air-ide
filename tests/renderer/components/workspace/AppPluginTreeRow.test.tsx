import { describe, it, expect, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppPluginTreeRow } from '../../../../src/renderer/components/workspace/AppPluginTreeRow.js';
import { mockApi, ok, renderWithShell } from '../../test-utils.js';
import { rowId, treeItem } from './tree-item-fixture.js';

const app = { kind: 'plugin' as const, pluginId: 'air', provenance: 'app' as const };
const child = (kind: 'skill' | 'mcp' | 'hook', name: string) =>
  treeItem({ kind, value: { name, source: app } } as never, { urn: `urn:${kind}:air:${name}`, name });
const item = treeItem(
  { kind: 'app-plugin', items: [child('skill', 'commit'), child('skill', 'instructions'), child('mcp', 'ide'), child('hook', 'review')] },
  { urn: 'urn:app-plugin:AIR', name: 'AIR' },
);

beforeEach(() => {
  mockApi().mockImplementation(async () => ok(undefined));
});

describe('AppPluginTreeRow', () => {
  it('reads AIR · Do app and expands to what it ships, with no menu', async () => {
    renderWithShell(<AppPluginTreeRow item={item} renderChild={(c) => <div key={c.key}>{c.name}</div>} />);
    const row = screen.getByTestId(rowId(item));
    expect(row).toHaveTextContent('AIR');
    expect(row).toHaveTextContent('Do app');
    expect(screen.queryByTestId(`row-actions-${rowId(item)}-btn`)).not.toBeInTheDocument();
    fireEvent.contextMenu(row);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(row);
    expect(screen.getByTestId('tree-plugin-kind-AIR-skill')).toHaveTextContent('2');
    expect(screen.getByTestId('tree-plugin-kind-AIR-mcp')).toHaveTextContent('1');
    expect(screen.getByTestId('tree-plugin-kind-AIR-hook')).toHaveTextContent('1');
    await user.click(screen.getByTestId('tree-plugin-kind-AIR-skill'));
    expect(screen.getByText('commit')).toBeInTheDocument();
  });
});
