import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import type { Account } from '../../shared/account.js';

export const ACCOUNT_QUERY_KEY = ['account'] as const;

export interface AccountPatch {
  name?: string;
  /** `null` removes the e-mail. */
  email?: string | null;
  color?: string;
}

export function useAccount() {
  const qc = useQueryClient();
  const query = useQuery<Account>({ queryKey: ACCOUNT_QUERY_KEY, queryFn: () => callIpc<Account>('account.get') });
  const mutation = useMutation({
    mutationFn: (patch: AccountPatch) => callIpc<Account>('account.update', patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY }),
  });
  return { account: query.data, update: mutation.mutateAsync };
}
