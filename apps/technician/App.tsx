import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { api, setOnUnauthorized, setToken } from './src/api';
import { Jobs } from './src/screens/Jobs';
import { JobDetailScreen } from './src/screens/JobDetail';
import { Login } from './src/screens/Login';
import { clearToken, loadToken, saveToken } from './src/storage';
import type { User } from './src/types';
import { c, t } from './src/theme';
import { configProblem } from './src/config';
import { ErrorBoundary } from './src/ErrorBoundary';

export default function App() {
  const [ready, setReady] = useState(false);
  const [me, setMe] = useState<User | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const logout = useCallback(() => {
    setToken(null); setMe(null); setOpenId(null);
    void clearToken();
  }, []);

  useEffect(() => {
    setOnUnauthorized(logout);
    (async () => {
      const t = await loadToken();
      if (t) {
        setToken(t);
        try { const p = await api.me(); if (p.role === 'technician') setMe(p); else logout(); } catch { /* 401 đã gọi logout; mất mạng thì về màn đăng nhập */ }
      }
      setReady(true);
    })();
  }, [logout]);

  const problem = configProblem();
  if (problem) {
    return (
      <View style={{ flex: 1, backgroundColor: c.bg as string, padding: 24, justifyContent: 'center', gap: 8 }}>
        <Text accessibilityRole="header" style={[t.title, { color: c.label }]}>Chưa kết nối được máy chủ</Text>
        <Text style={[t.body, { color: c.secondary }]}>{problem} Liên hệ quản trị viên gara để cài bản đúng.</Text>
      </View>
    );
  }
  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
    <ErrorBoundary>
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {!me ? (
        <Login onLogin={(token, u) => { setToken(token); void saveToken(token); setMe(u); }} />
      ) : openId ? (
        <JobDetailScreen id={openId} onBack={() => setOpenId(null)} />
      ) : (
        <Jobs onOpen={setOpenId} onLogout={logout} />
      )}
    </SafeAreaProvider>
    </ErrorBoundary>
  );
}
