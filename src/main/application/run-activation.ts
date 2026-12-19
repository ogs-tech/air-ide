/**
 * The control flow of a workspace activation, apart from what it builds.
 *
 * `select` persists the new active pointer. Everything that can fail while
 * building the target's service graph (`prepare`) runs BEFORE anything of the
 * outgoing graph is torn down, so a failure leaves the old graph serving and
 * only the pointer has to be put back (`restore`). `commit` is the point of no
 * return: it kills the outgoing graph's terminals/entity sessions and swaps the
 * new one in.
 */
export interface ActivationSteps<T, P> {
  select: () => Promise<T>;
  prepare: (target: T) => Promise<P>;
  /** Puts the persisted active pointer back to where it was before `select`. */
  restore: () => Promise<void>;
  commit: (target: T, prepared: P) => Promise<void>;
  /** A failed `restore` must not hide the error that caused it. */
  onRestoreError?: (error: unknown) => void;
}

export async function runActivation<T, P>(steps: ActivationSteps<T, P>): Promise<T> {
  const target = await steps.select();
  let prepared: P;
  try {
    prepared = await steps.prepare(target);
  } catch (error) {
    try {
      await steps.restore();
    } catch (restoreError) {
      steps.onRestoreError?.(restoreError);
    }
    throw error;
  }
  await steps.commit(target, prepared);
  return target;
}
