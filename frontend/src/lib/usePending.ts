import { useCallback, useRef, useState } from "react";

/**
 * Serializes async UI actions and tracks which action is in flight. `run`
 * ignores calls while another action is pending and always clears the lock in
 * finally, so double submits and stale spinners are avoided.
 */
export function usePending<A = true>() {
  const [pendingAction, setPendingAction] = useState<A | null>(null);
  const pendingRef = useRef(false);

  const run = useCallback(async <T>(action: A, task: () => Promise<T>): Promise<T | undefined> => {
    if (pendingRef.current) return undefined;
    pendingRef.current = true;
    setPendingAction(action);
    try {
      return await task();
    } finally {
      pendingRef.current = false;
      setPendingAction(null);
    }
  }, []);

  return { pending: pendingAction !== null, pendingAction, run };
}
