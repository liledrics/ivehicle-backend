import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';

export const color = {
  bg: '#f4f5f7', card: '#ffffff', ink: '#14181f', mute: '#5b6472', line: '#dfe3e8',
  primary: '#0b5fff', danger: '#c62828', ok: '#1b7f3b', warn: '#b45309',
};

// Nút lớn: kỹ thuật viên thao tác ngoài trời, có thể đang đeo găng.
export function Button({ label, onPress, tone = 'primary', busy, disabled }: {
  label: string; onPress: () => void; tone?: 'primary' | 'secondary' | 'danger'; busy?: boolean; disabled?: boolean;
}) {
  const bg = tone === 'primary' ? color.primary : tone === 'danger' ? color.danger : color.card;
  const fg = tone === 'secondary' ? color.primary : '#fff';
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled} onPress={onPress}
      style={({ pressed }) => [s.btn, { backgroundColor: bg, borderColor: tone === 'secondary' ? color.primary : bg, opacity: pressed || disabled ? 0.6 : 1 }]}
    >
      {busy ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

export function Field({ label, ...p }: { label: string } & TextInputProps) {
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={color.mute} style={s.input} {...p} />
    </View>
  );
}

export const Card = ({ children }: { children: React.ReactNode }) => <View style={s.card}>{children}</View>;

export function Pill({ text, tone = 'mute' }: { text: string; tone?: 'mute' | 'ok' | 'warn' | 'danger' }) {
  const c = tone === 'ok' ? color.ok : tone === 'warn' ? color.warn : tone === 'danger' ? color.danger : color.mute;
  return <Text style={[s.pill, { color: c, borderColor: c }]}>{text}</Text>;
}

export const ErrorText = ({ text }: { text: string | null }) => (text ? <Text accessibilityRole="alert" style={s.err}>{text}</Text> : null);

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: color.bg, paddingTop: 56, paddingHorizontal: 16 },
  h1: { fontSize: 24, fontWeight: '700', color: color.ink, marginBottom: 12 },
  h2: { fontSize: 17, fontWeight: '600', color: color.ink, marginBottom: 6 },
  text: { fontSize: 16, color: color.ink },
  mute: { fontSize: 14, color: color.mute },
  card: { backgroundColor: color.card, borderRadius: 12, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: color.line },
  btn: { minHeight: 52, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, marginBottom: 10 },
  btnText: { fontSize: 17, fontWeight: '600' },
  label: { fontSize: 14, color: color.mute, marginBottom: 4 },
  input: { minHeight: 48, borderWidth: 1, borderColor: color.line, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, color: color.ink, backgroundColor: '#fff' },
  pill: { fontSize: 13, fontWeight: '600', borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' },
  err: { color: color.danger, fontSize: 15, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
