import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { ApiError, api } from '../api';
import type { Principal } from '../types';
import { c, t } from '../theme';
import { Button, ErrorText, Field, Screen, haptic } from '../ui';

export function Login({ onLogin }: { onLogin: (token: string, p: Principal) => void }) {
  // Chỉ để phát triển: EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_PASSWORD điền sẵn form (bàn phím giả lập khó gõ ký tự đặc biệt).
  const [email, setEmail] = useState(process.env.EXPO_PUBLIC_DEV_EMAIL ?? '');
  const [password, setPassword] = useState(process.env.EXPO_PUBLIC_DEV_PASSWORD ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  async function submit() {
    if (!email || !password || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api.login(email.trim(), password);
      if (r.principal.role !== 'technician') throw new ApiError(403, 'forbidden', 'Tài khoản này không phải kỹ thuật viên');
      haptic.success();
      onLogin(r.token, r.principal);
    } catch (e) {
      haptic.error();
      setError(e instanceof ApiError ? e.message : 'Không đăng nhập được');
    } finally { setBusy(false); }
  }

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Screen>
        <View style={{ paddingTop: 72, paddingBottom: 32 }}>
          <Text accessibilityRole="header" style={[t.largeTitle, { color: c.label }]}>iVehicle</Text>
          <Text style={[t.body, { color: c.secondary, marginTop: 4 }]}>Dành cho kỹ thuật viên cứu hộ</Text>
        </View>
        <Field
          label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false}
          keyboardType="email-address" textContentType="emailAddress" autoComplete="email" returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <Field
          label="Mật khẩu" inputRef={passwordRef} value={password} onChangeText={setPassword} secureTextEntry textContentType="password"
          autoComplete="password" returnKeyType="go" onSubmitEditing={submit}
        />
        <ErrorText text={error} />
        <Button label="Đăng nhập" onPress={submit} busy={busy} disabled={!email || !password} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
