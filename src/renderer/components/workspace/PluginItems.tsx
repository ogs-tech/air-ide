import { Fragment, useState } from 'react';
import { Typography } from '@mui/material';
import { TreeGroupRow } from './TreeGroup.js';
import type { TreeItem } from '../../lib/customization-tree.js';
import { kindSpec } from '../../../shared/customization-kind.js';

/** The kinds a plugin can ship, in the tree's group order: its items are listed under one sub-header per kind. */
const SHIPPED_KINDS = ['skill', 'agent', 'mcp', 'hook'] as const;
type ShippedKind = (typeof SHIPPED_KINDS)[number];

function groupByKind(items: readonly TreeItem[]): Array<{ kind: ShippedKind; items: TreeItem[] }> {
  return SHIPPED_KINDS.map((kind) => ({
    kind,
    items: items.filter((i) => i.entity.kind === kind),
  })).filter((g) => g.items.length > 0);
}

interface PluginItemsProps {
  /** Names the sub-headers: `tree-plugin-kind-<pluginKey>-<kind>`. */
  pluginKey: string;
  items: readonly TreeItem[];
  /** The plugin row is expanded. Stays mounted while closed, so it remembers which kinds were open. */
  open: boolean;
  depth: number;
  renderChild: (child: TreeItem, depth: number) => React.ReactNode;
  forceOpen: boolean;
}

/** What a plugin row expands to: one collapsible sub-header per kind, closed until clicked. */
export function PluginItems({ pluginKey, items, open, depth, renderChild, forceOpen }: PluginItemsProps): React.ReactElement | null {
  const [openKinds, setOpenKinds] = useState<ReadonlySet<ShippedKind>>(new Set());
  const toggleKind = (kind: ShippedKind): void =>
    setOpenKinds((prev) => {
      const next = new Set(prev);
      if (next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  if (!open) return null;

  return (
    <>
      {groupByKind(items).map((group) => {
        const kindOpen = forceOpen || openKinds.has(group.kind);
        return (
          <Fragment key={group.kind}>
            <TreeGroupRow
              testId={`tree-plugin-kind-${pluginKey}-${group.kind}`}
              depth={depth + 1}
              heading
              chevron={kindOpen ? 'expanded' : 'collapsed'}
              onClick={() => toggleKind(group.kind)}
              primary={kindSpec(group.kind).label}
              badge={
                <Typography component="span" sx={{ flexShrink: 0, fontSize: '0.75rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                  {group.items.length}
                </Typography>
              }
            />
            {kindOpen && group.items.map((child) => renderChild(child, depth + 2))}
          </Fragment>
        );
      })}
    </>
  );
}
