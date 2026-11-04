import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { ApiError } from './api';

// shortcut: hỏi lại máy chủ mỗi vài giây thay vì mở luồng SSE (GET /rescue/stream, React Native không có EventSource);
// chuyển sang react-native-sse khi cần tiết kiệm pin/dữ liệu. Vào lại app (từ nền) thì làm mới ngay.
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
    const timer = setInterval(() => { void refresh(); }, everyMs);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refresh(); });
    return () => { clearInterval(timer); sub.remove(); };
  }, [refresh, everyMs, ...deps]);
  return { data, error, refresh };
}
