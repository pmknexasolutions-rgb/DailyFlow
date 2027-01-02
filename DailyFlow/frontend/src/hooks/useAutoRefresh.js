import { useCallback, useEffect, useRef, useState } from "react";

export function useAutoRefresh(fetcher, intervalMs = 60000) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [lastSyncedAt, setLastSyncedAt] = useState(null);
  const current = useRef(null);

  const refresh = useCallback(() => current.current?.load(true), []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let pending;
    let timer;
    let lastAttempt = -Infinity;
    let lastSuccess = -Infinity;

    function schedule() {
      clearTimeout(timer);
      if (signal.aborted || document.hidden || intervalMs <= 0) return;
      timer = setTimeout(() => load(true), intervalMs * (0.9 + Math.random() * 0.2));
    }

    function load(silent) {
      if (pending || signal.aborted || document.hidden) return pending;
      clearTimeout(timer);
      lastAttempt = Date.now();
      if (silent) setRefreshing(true);
      else setLoading(true);
      setError("");
      pending = Promise.resolve().then(() => {
        if (!signal.aborted) return fetcher.length ? fetcher(signal) : fetcher();
      }).then(result => {
        if (signal.aborted) return;
        lastSuccess = Date.now();
        setData(result);
        setLastSyncedAt(new Date(lastSuccess));
      }).catch(err => {
        if (!signal.aborted && err?.name !== "AbortError" && err?.code !== "ERR_CANCELED") {
          setError(err?.response?.data?.error || err?.message || "Failed to load data.");
        }
      }).finally(() => {
        pending = null;
        if (signal.aborted) return;
        setLoading(false);
        setRefreshing(false);
        schedule();
      });
      return pending;
    }

    function onVisibility() {
      clearTimeout(timer);
      if (document.hidden || pending) return;
      if (Date.now() - lastSuccess >= intervalMs) load(true);
      else schedule();
    }

    function onFocus() {
      if (Date.now() - lastAttempt >= 15000) load(true);
    }

    current.current = { load };
    load(false);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    return () => {
      current.current = null;
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [fetcher, intervalMs]);

  return { data, loading, refreshing, error, lastSyncedAt, refresh };
}
