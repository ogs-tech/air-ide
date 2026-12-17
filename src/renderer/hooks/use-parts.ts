import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import type { LinkEntry, Part } from '../../shared/parts.js';

export const PARTS_QUERY_KEY = ['instruction-parts'] as const;

/** Every part file of Global and the open workspace, each level in its instruction's order. */
export function useParts(): UseQueryResult<Part[]> {
  return useQuery<Part[]>({
    queryKey: PARTS_QUERY_KEY,
    queryFn: async () => {
      const list = await callIpc<Part[]>('part.list', {});
      return Array.isArray(list) ? list : [];
    },
    refetchOnMount: 'always',
  });
}

/** Under the parts key, so whatever refreshes parts refreshes these. */
export const LINKED_CUSTOMIZATIONS_QUERY_KEY = [...PARTS_QUERY_KEY, 'customizations'] as const;

/** The skills and agents of Global and the open workspace, as link destinations. */
export function useLinkedCustomizations(): UseQueryResult<LinkEntry[]> {
  return useQuery<LinkEntry[]>({
    queryKey: LINKED_CUSTOMIZATIONS_QUERY_KEY,
    queryFn: async () => {
      const list = await callIpc<LinkEntry[]>('part.customizations', {});
      return Array.isArray(list) ? list : [];
    },
    refetchOnMount: 'always',
  });
}
