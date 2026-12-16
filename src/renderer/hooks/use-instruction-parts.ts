import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import type { InstructionPart } from '../../shared/instruction-parts.js';

export const INSTRUCTION_PARTS_QUERY_KEY = ['instruction-parts'] as const;

/** Every part file of Global and the open workspace, each level in its instruction's order. */
export function useInstructionParts(): UseQueryResult<InstructionPart[]> {
  return useQuery<InstructionPart[]>({
    queryKey: INSTRUCTION_PARTS_QUERY_KEY,
    queryFn: async () => {
      const list = await callIpc<InstructionPart[]>('instructionPart.list', {});
      return Array.isArray(list) ? list : [];
    },
    refetchOnMount: 'always',
  });
}
