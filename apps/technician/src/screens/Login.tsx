import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import { ApiError, api } from '../api';
import type { User } from '../types';
import { c, t } from '../theme';
import { Button, ErrorText, Field, Screen, haptic } from '../ui';

export function Login({ onLogin }: { onLogin: (token: string, u: User) => void }) {
  // Chỉ để phát triển: EXPO_PUBLIC_DEV_EMAIL / EXPO_PUBLIC_DEV_CODE điền sẵn form.
  const [email, setEmail] = useState(__DEV__ ? process.env.EXPO_PUBLIC_DEV_EMAIL ?? '' : '');
  const [code, setCode] = useState(__DEV__ ? process.env.EXPO_PUBLIC_DEV_CODE ?? '' : '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  async function submit() {
    if (!email || !code || busy) return;
    setBusy(true); setError(null);
    try {
      const r = await api.login(email, code);
      if (r.user.role !== 'technician') throw new ApiError(403, 'Tài khoản này không phải kỹ thuật viên');
      haptic.success();
      onLogin(r.token, r.user);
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
          onSubmitEditing={() => codeRef.current?.focus()}
        />
        <Field
          label="Mã đăng nhập một lần" inputRef={codeRef} value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false}
          textContentType="oneTimeCode" returnKeyType="go" onSubmitEditing={submit}
        />
        <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }]}>
          Mã do quản trị viên gara cấp, dùng được một lần trong 24 giờ. Nhập sai 5 lần thì mã bị huỷ.
        </Text>
        <ErrorText text={error} />
        <Button label="Đăng nhập" onPress={submit} busy={busy} disabled={!email || !code} />
      </Screen>
    </KeyboardAvoidingView>
  );
}
