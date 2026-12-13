import { useEffect, useRef, useState } from 'react';
import {
  directoryAge,
  directoryUpdate,
  loadHealth,
  readDirectory,
  saveDirectory,
  type Directory,
} from './sourceData';

export function useDirectory(hydrated: boolean, enabled: boolean) {
  const [data, setData] = useState<Directory>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const force = useRef(false);
  useEffect(() => {
    if (hydrated) void loadHealth().catch(() => {});
  }, [hydrated]);
  useEffect(() => {
    if (!hydrated || !enabled) return;
    const c = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let running = false;
    let current: Directory | undefined;
    const run = async () => {
      if (running || c.signal.aborted) return;
      running = true;
      clearTimeout(timer);
      current ??= await readDirectory().catch(() => undefined);
      if (c.signal.aborted) return;
      if (current) setData(current);
      const remaining = (current?.checked ?? 0) + directoryAge - Date.now();
      if (!force.current && remaining > 0 && remaining <= directoryAge) {
        running = false;
        timer = setTimeout(run, remaining);
        return;
      }
      force.current = false;
      setBusy(true);
      setError('');
      try {
        const fresh = await directoryUpdate(current, c.signal);
        if (c.signal.aborted) return;
        current = fresh;
        setData(fresh);
        await saveDirectory(fresh).catch(() => {
          if (!c.signal.aborted) setError('本次目录仅在当前页面可用');
        });
        if (!c.signal.aborted) timer = setTimeout(run, directoryAge);
      } catch {
        if (!c.signal.aborted) {
          setError(current ? '更新失败，沿用本地目录' : '公共目录暂不可用，已保留本地订阅');
          timer = setTimeout(run, 3600000);
        }
      } finally {
        running = false;
        if (!c.signal.aborted) setBusy(false);
      }
    };
    void run();
    return () => {
      c.abort();
      clearTimeout(timer);
      setBusy(false);
    };
  }, [hydrated, enabled, revision]);
  return {
    data,
    busy,
    error,
    refresh: () => {
      force.current = true;
      setRevision((n) => n + 1);
    },
  };
}
