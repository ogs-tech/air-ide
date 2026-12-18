import { useState } from 'react';
import { Typography } from '@mui/material';
import { CustomizationRow } from './CustomizationRow.js';
import { RowLabel } from './RowBadgeSlot.js';
import type { TreeItem } from '../../lib/customization-tree.js';

interface AppPluginTreeRowProps {
  item: TreeItem;
  depth?: number;
  renderChild: (child: TreeItem, depth: number) => React.ReactNode;
  forceOpen?: boolean;
}

/** The app's own plugin: it expands like any other and has no menu, since it cannot be changed. */
export function AppPluginTreeRow({ item, depth = 1, renderChild, forceOpen = false }: AppPluginTreeRowProps): React.ReactElement | null {
  const [userOpen, setUserOpen] = useState(false);
  if (item.entity.kind !== 'app-plugin') return null;
  const open = forceOpen || userOpen;

  return (
    <>
      <CustomizationRow
        item={item}
        depth={depth}
        chevron={open ? 'expanded' : 'collapsed'}
        onOpen={() => setUserOpen((v) => !v)}
        label={<RowLabel item={item} />}
        menu={() => []}
        badge={
          <Typography component="span" sx={{ flexShrink: 0, fontSize: '0.75rem', color: 'text.secondary', whiteSpace: 'nowrap', mr: 0.5 }}>
            Do app
          </Typography>
        }
      />
      {open && item.entity.items.map((child) => renderChild(child, depth + 1))}
    </>
  );
}
