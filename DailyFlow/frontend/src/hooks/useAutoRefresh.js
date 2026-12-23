import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Periodically re-runs an async data loader and refreshes when the tab regains focus.
 */
export function useAutoRefresh(fetcher, intervalMs = 15000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const mountedRef = useRef(true);

  const load = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError("");

      try {
        const result = await fetcher();
        if (mountedRef.current) {
          setData(result);
          setLastSyncedAt(new Date());
        }
      } catch (err) {
        if (mountedRef.current) {
          const message =
            err?.response?.data?.error || err?.message || "Failed to load data.";
          setError(message);
        }
      } finally {
        if (mountedRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [fetcher]
  );

  useEffect(() => {
    mountedRef.current = true;
    load(false);
    const timer = setInterval(() => {
      load(true);
    }, intervalMs);
    const onFocus = () => {
      load(true);
    };
    window.addEventListener("focus", onFocus);
    return () => {
      mountedRef.current = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load, intervalMs]);

  return {
    data,
    loading,
    refreshing,
    error,
    lastSyncedAt,
    refresh: () => load(true),
  };
}
