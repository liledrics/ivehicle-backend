import * as Haptics from 'expo-haptics';
import { SymbolView } from 'expo-symbols';
import SegmentedControlNative from '@react-native-segmented-control/segmented-control';
import { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
  type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { c, money, radius, t } from './theme';

// Phản hồi xúc giác: thành công/lỗi cho kết quả thao tác, chạm nhẹ cho lựa chọn. Không có trên web nên nuốt lỗi.
export const haptic = {
  success: () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}); },
  error: () => { void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}); },
  select: () => { void Haptics.selectionAsync().catch(() => {}); },
};

export function Screen({ children, scroll = true, bottom = 0, refreshControl }: {
  children: React.ReactNode; scroll?: boolean; bottom?: number; refreshControl?: React.ReactElement<object>;
}) {
  const inset = useSafeAreaInsets();
  const pad = { paddingTop: inset.top + 8, paddingHorizontal: 16, paddingBottom: bottom + 24 };
  return scroll ? (
    <ScrollView style={s.fill} contentContainerStyle={pad} contentInsetAdjustmentBehavior="never" refreshControl={refreshControl} keyboardShouldPersistTaps="handled">
      {children}
    </ScrollView>
  ) : <View style={[s.fill, pad]}>{children}</View>;
}

export const LargeTitle = ({ children }: { children: React.ReactNode }) => (
  <Text accessibilityRole="header" numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.6} style={[t.largeTitle, { color: c.label, flexShrink: 1 }]}>{children}</Text>
);

// Thanh điều hướng: nút quay lại kiểu iOS (chevron + tên màn trước) ở trái, hành động phụ dạng chữ ở phải.
export function NavBar({ back, onBack, action, onAction }: { back?: string; onBack?: () => void; action?: string; onAction?: () => void }) {
  return (
    <View style={s.nav}>
      {back ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Quay lại ${back}`} onPress={onBack} hitSlop={8} style={s.navBtn}>
          <SymbolView name="chevron.left" size={18} weight="semibold" tintColor={c.tint as never} fallback={<Text style={{ color: c.tint, fontSize: 20 }}>‹</Text>} />
          <Text style={[t.body, { color: c.tint }]} numberOfLines={1}>{back}</Text>
        </Pressable>
      ) : <View />}
      {action ? (
        <Pressable accessibilityRole="button" onPress={onAction} hitSlop={8} style={s.navBtn}>
          <Text style={[t.body, { color: c.tint }]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

type Tone = 'primary' | 'tinted' | 'destructive';
// Nút lớn 50pt (đủ cho ngón tay đeo găng). primary = tô màu tint; tinted = nền mờ, chữ tint; destructive = nền mờ, chữ đỏ.
export function Button({ label, onPress, tone = 'primary', busy, disabled, style }: {
  label: string; onPress: () => void; tone?: Tone; busy?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const filled = tone === 'primary';
  const fg = filled ? '#ffffff' : tone === 'destructive' ? c.red : c.tint;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      disabled={busy || disabled}
      onPress={() => { haptic.select(); onPress(); }}
      style={({ pressed }) => [s.btn, { backgroundColor: filled ? c.tintFill : c.field, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }, style]}
    >
      {busy ? <ActivityIndicator color={fg as string} /> : <Text maxFontSizeMultiplier={1.4} style={[t.headline, { color: fg, textAlign: 'center' }]}>{label}</Text>}
    </Pressable>
  );
}

// Kiểu của thư viện (lớp component) chưa khớp @types/react 19, nên khai báo lại đúng các prop app dùng.
const SegmentedControl = SegmentedControlNative as unknown as React.ComponentType<{
  values: string[]; selectedIndex: number; onChange: (e: { nativeEvent: { selectedSegmentIndex: number } }) => void;
}>;

// Segmented control gốc của iOS (tự theo Dark Mode, Dynamic Type); ngoài iOS thư viện dùng bản tương đương.
export function Segmented<T extends string>({ options, value, onChange }: { options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    // flex: 1 vì luôn nằm trong Row (hàng ngang): thiếu nó control co về rộng 0 và không hiện.
    <View style={{ flex: 1 }}>
      <SegmentedControl
        values={options.map(([, label]) => label)} selectedIndex={Math.max(0, options.findIndex(([id]) => id === value))}
        onChange={(e) => { haptic.select(); onChange(options[e.nativeEvent.selectedSegmentIndex]![0]); }}
      />
    </View>
  );
}

// Nhóm kiểu inset-grouped của iOS: nền surface, bo 10, các hàng cách nhau bằng đường kẻ mảnh thụt vào.
export function Section({ title, footer, compact, children }: { title?: string; footer?: string; compact?: boolean; children: React.ReactNode }) {
  const rows = Array.isArray(children) ? children.filter(Boolean) : [children];
  return (
    <View style={{ marginTop: compact ? 0 : 24 }}>
      {title ? <Text accessibilityRole="header" style={[t.footnote, s.sectionTitle]}>{title.toUpperCase()}</Text> : null}
      <View style={s.group}>
        {rows.map((r, i) => (
          <View key={i}>
            {i > 0 ? <View style={s.hairline} /> : null}
            {r}
          </View>
        ))}
      </View>
      {footer ? <Text style={[t.footnote, { color: c.secondary, marginTop: 6, marginHorizontal: 16 }]}>{footer}</Text> : null}
    </View>
  );
}

export function Row({ label, value, onPress, chevron, tabular, children }: {
  label?: string; value?: string; onPress?: () => void; chevron?: boolean; tabular?: boolean; children?: React.ReactNode;
}) {
  // Cỡ chữ rất lớn (Dynamic Type trợ năng): xếp nhãn trên giá trị như các hàng của iOS, thay vì ép hai cột.
  const stacked = useWindowDimensions().fontScale >= 1.6 && !children;
  const body = (
    <View style={[s.row, stacked && { flexDirection: 'column', alignItems: 'flex-start', gap: 2 }]}>
      {children ?? (
        <>
          <Text style={[t.body, { color: c.label }]}>{label}</Text>
          {value != null ? <Text style={[t.body, { color: c.secondary, flexShrink: 1, textAlign: stacked ? 'left' : 'right' }, tabular && money]}>{value}</Text> : null}
        </>
      )}
      {chevron ? <SymbolView name="chevron.right" size={14} weight="semibold" tintColor={c.tertiary as never} fallback={<Text style={{ color: c.tertiary }}>›</Text>} style={{ marginLeft: 8 }} /> : null}
    </View>
  );
  return onPress ? (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}>{body}</Pressable>
  ) : body;
}

// Trạng thái = chấm màu + chữ (không chỉ dựa vào màu). Chữ luôn dùng màu label để đủ tương phản ở mọi chế độ.
export function Pill({ text, tone = 'mute' }: { text: string; tone?: 'mute' | 'ok' | 'warn' | 'danger' }) {
  const dot = tone === 'ok' ? c.green : tone === 'warn' ? c.orange : tone === 'danger' ? c.red : c.tertiary;
  return (
    <View style={s.pill} accessible accessibilityLabel={`Trạng thái: ${text}`}>
      <View style={[s.dot, { backgroundColor: dot }]} />
      <Text maxFontSizeMultiplier={1.3} style={[t.footnote, { fontWeight: '600', color: c.label, flexShrink: 1 }]}>{text}</Text>
    </View>
  );
}

export function Field({ label, inputRef, ...p }: { label: string; inputRef?: React.Ref<React.ComponentRef<typeof TextInput>> } & TextInputProps) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[t.footnote, { color: c.secondary, marginBottom: 6, marginLeft: 4 }]}>{label}</Text>
      <TextInput
        ref={inputRef} accessibilityLabel={label} placeholderTextColor={c.tertiary as string} selectionColor={c.tint as string}
        onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
        style={[s.input, t.body, { color: c.label as string, borderColor: focus ? (c.tint as string) : 'transparent' }]} {...p}
      />
    </View>
  );
}

// Lưu ý nổi bật: biểu tượng màu + chữ màu label (chữ màu cam/đỏ trên nền sáng không đủ tương phản).
export function Notice({ tone, children }: { tone: 'warn' | 'danger'; children: React.ReactNode }) {
  const tint = tone === 'danger' ? c.red : c.orange;
  return (
    <View accessibilityRole="alert" style={[s.group, { flexDirection: 'row', gap: 10, padding: 14, marginTop: 12, alignItems: 'flex-start' }]}>
      <SymbolView name="exclamationmark.triangle.fill" size={20} tintColor={tint as never} fallback={<Text style={{ color: tint, fontWeight: '700' }}>!</Text>} />
      <Text style={[t.subhead, { color: c.label, flex: 1 }]}>{children}</Text>
    </View>
  );
}

export const ErrorText = ({ text }: { text: string | null }) => (
  text ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={[t.subhead, { color: c.red, marginBottom: 12 }]}>{text}</Text> : null
);

export function Spinner({ label }: { label: string }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 48, gap: 12 }}>
      <ActivityIndicator />
      <Text style={[t.subhead, { color: c.secondary }]}>{label}</Text>
    </View>
  );
}

// Sheet của iOS (pageSheet): kéo xuống để đóng, "Huỷ" ở trái. Dùng cho việc tự trọn vẹn như báo giá, kết quả, thu tiền.
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[s.fill]}>
        <View style={s.sheetHeader}>
          <Pressable accessibilityRole="button" accessibilityLabel="Huỷ" onPress={onClose} hitSlop={8} style={s.sheetCancel}>
            <Text style={[t.body, { color: c.tint }]}>Huỷ</Text>
          </Pressable>
          <Text accessibilityRole="header" style={[t.headline, { color: c.label }]}>{title}</Text>
          <View style={s.sheetCancel} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Thanh hành động ghim đáy màn hình, nằm trong tầm ngón cái và tránh vạch Home.
export function ActionBar({ children, onHeight }: { children: React.ReactNode; onHeight: (h: number) => void }) {
  const inset = useSafeAreaInsets();
  return (
    <View onLayout={(e) => onHeight(e.nativeEvent.layout.height)} style={[s.actionBar, { paddingBottom: Math.max(inset.bottom, 12) }]}>
      {children}
    </View>
  );
}

export const s = StyleSheet.create({
  fill: { flex: 1, backgroundColor: c.bg },
  nav: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginHorizontal: -4 },
  navBtn: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, flexShrink: 1 },
  btn: { minHeight: 50, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 10 },
  sectionTitle: { color: c.secondary, marginBottom: 6, marginLeft: 16 },
  group: { backgroundColor: c.surface, borderRadius: radius.group, overflow: 'hidden' },
  hairline: { height: StyleSheet.hairlineWidth, backgroundColor: c.separator, marginLeft: 16 },
  row: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.field, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start', flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  input: { minHeight: 46, backgroundColor: c.surface, borderRadius: radius.group, borderWidth: 1.5, paddingHorizontal: 14, paddingVertical: 10 },
  sheetHeader: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.separator },
  sheetCancel: { minWidth: 64, minHeight: 44, justifyContent: 'center' },
  actionBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 16, paddingTop: 12, gap: 8, backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.separator },
});
