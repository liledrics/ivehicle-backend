import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { api, setOnUnauthorized, setToken } from './src/api';
import { Jobs } from './src/screens/Jobs';
import { JobDetailScreen } from './src/screens/JobDetail';
import { Login } from './src/screens/Login';
import { clearToken, loadToken, saveToken } from './src/storage';
import type { User } from './src/types';
import { c } from './src/theme';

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

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  return (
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
  );
}
