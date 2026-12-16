import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { callIpc } from '../lib/ipc.js';
import type { ReviewDetail } from '../../shared/review.js';

/** Re-read while visible, to notice a file that changed on disk under the proposal. */
const STALE_CHECK_MS = 2000;

export function useReview(reviewId: string, visible: boolean): UseQueryResult<ReviewDetail> {
  return useQuery<ReviewDetail>({
    queryKey: ['review', reviewId],
    queryFn: () => callIpc<ReviewDetail>('review.get', { reviewId }),
    refetchInterval: visible ? STALE_CHECK_MS : false,
    retry: false,
  });
}
