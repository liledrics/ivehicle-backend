import { DynamicColorIOS, Platform, PlatformColor, type ColorValue, type TextStyle } from 'react-native';

// Màu ngữ nghĩa của hệ thống: tự đổi theo Dark Mode và Tăng độ tương phản. Ngoài iOS dùng bản sáng cố định.
const ios = Platform.OS === 'ios';
const sys = (name: string, fallback: string): ColorValue => (ios ? PlatformColor(name) : fallback);

export const c = {
  label: sys('label', '#000000'),
  secondary: sys('secondaryLabel', '#6c6c70'),
  tertiary: sys('tertiaryLabel', '#8e8e93'),
  bg: sys('systemGroupedBackground', '#f2f2f7'),
  surface: sys('secondarySystemGroupedBackground', '#ffffff'),
  field: sys('tertiarySystemFill', '#e9e9ed'),
  separator: sys('separator', '#c6c6c8'),
  // Màu thương hiệu iVehicle (cùng bảng màu app khách): xanh #1D4ED8 làm nền nút (chữ trắng 6.7:1), #60A5FA khi nền tối.
  tint: ios ? DynamicColorIOS({ light: '#1D4ED8', dark: '#60A5FA' }) : '#1D4ED8',
  tintFill: '#1D4ED8',
  red: sys('systemRed', '#ff3b30'),
  green: sys('systemGreen', '#34c759'),
  orange: sys('systemOrange', '#ff9500'),
} as const;

// Kiểu chữ theo Text Styles của iOS (cỡ mặc định); Text của React Native tự co giãn theo Dynamic Type.
export const t = {
  largeTitle: { fontSize: 34, fontWeight: '700', letterSpacing: 0.3 },
  title: { fontSize: 22, fontWeight: '700' },
  headline: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 17 },
  subhead: { fontSize: 15 },
  footnote: { fontSize: 13 },
} satisfies Record<string, TextStyle>;

export const money: TextStyle = { fontVariant: ['tabular-nums'] };
export const radius = { group: 10, button: 14 } as const;
