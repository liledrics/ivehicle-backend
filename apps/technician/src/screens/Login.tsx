import { useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError, api } from '../api';
import type { Principal } from '../types';
import { Button, ErrorText, Field, s } from '../ui';

export function Login({ onLogin }: { onLogin: (token: string, p: Principal) => void }) {
  // Chỉ để phát triển: EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_PASSWORD điền sẵn form (bàn phím giả lập khó gõ ký tự đặc biệt).
  const [email, setEmail] = useState(process.env.EXPO_PUBLIC_DEV_EMAIL ?? '');
  const [password, setPassword] = useState(process.env.EXPO_PUBLIC_DEV_PASSWORD ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true); setError(null);
    try {
      const r = await api.login(email.trim(), password);
      if (r.principal.role !== 'technician') throw new ApiError(403, 'forbidden', 'Tài khoản này không phải kỹ thuật viên');
      onLogin(r.token, r.principal);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Không đăng nhập được');
    } finally { setBusy(false); }
  }

  return (
    <View style={s.screen}>
      <Text style={s.h1}>iVehicle Kỹ thuật viên</Text>
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      <Field label="Mật khẩu" value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" onSubmitEditing={submit} />
      <ErrorText text={error} />
      <Button label="Đăng nhập" onPress={submit} busy={busy} disabled={!email || !password} />
    </View>
  );
}
