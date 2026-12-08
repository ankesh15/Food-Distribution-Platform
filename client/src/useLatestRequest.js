import { useCallback, useEffect, useRef } from 'react';

export default function useLatestRequest() {
  const current = useRef();
  const cancel = useCallback(() => current.current?.abort(), []);
  const start = useCallback(() => {
    cancel();
    current.current = new AbortController();
    return current.current.signal;
  }, [cancel]);
  useEffect(() => cancel, [cancel]);
  return { start, cancel };
}
