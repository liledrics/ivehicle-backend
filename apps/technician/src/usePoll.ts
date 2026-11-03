import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';

// shortcut: hỏi lại máy chủ mỗi vài giây thay vì mở luồng SSE (GET /events); chuyển sang react-native-sse khi cần tiết kiệm pin/dữ liệu.
export function usePoll<T>(load: () => Promise<T>, deps: unknown[], everyMs = 5000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const loadRef = useRef(load);
  loadRef.current = load;
  const refresh = useCallback(async () => {
    try { setData(await loadRef.current()); setError(null); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Lỗi không xác định'); }
  }, []);
  useEffect(() => {
    void refresh();
    const t = setInterval(() => { void refresh(); }, everyMs);
    return () => clearInterval(t);
  }, [refresh, everyMs, ...deps]);
  return { data, error, refresh };
}
