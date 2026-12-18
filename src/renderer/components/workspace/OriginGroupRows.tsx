import { TreeRow } from '../ds/TreeRow.js';
import { treeIndent } from './TreeGroup.js';

interface OriginGroupRowsProps {
  testId: string;
  label: string;
  depth: number;
  children: React.ReactNode;
}

/** One origin of a type: a quiet sub-header that is always open, then its rows. */
export function OriginGroupRows({ testId, label, depth, children }: OriginGroupRowsProps): React.ReactElement {
  return (
    <>
      <TreeRow
        testId={testId}
        pl={treeIndent(depth)}
        primary={label}
        labelVariant="origin"
        density="comfortable"
        rowProps={{ component: 'div', role: 'presentation', tabIndex: -1, disableRipple: true, sx: { cursor: 'default', '&:hover': { bgcolor: 'transparent' } } }}
      />
      {children}
    </>
  );
}
