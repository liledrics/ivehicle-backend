import Constants from 'expo-constants';

// Địa chỉ máy chủ. Bản phát hành phải dùng HTTPS: mã đăng nhập và phiên đi qua đường này, và iOS chặn HTTP thường (ATS).
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

const isLocalHost = (url: string) => /^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/i.test(url);
const isPlaceholder = (url: string) => /REPLACE-WITH/i.test(url);

// Trả lý do không dùng được địa chỉ này (tiếng Việt) hoặc null. Khi phát triển (dev) cho phép http và localhost.
export function baseProblem(url: string, dev: boolean): string | null {
  if (isPlaceholder(url)) return 'Chưa cấu hình địa chỉ máy chủ iVehicle cho bản này.';
  if (/^https:\/\//i.test(url)) return null;
  if (dev && /^http:\/\//i.test(url)) return null;
  if (isLocalHost(url)) return 'Bản phát hành không được trỏ tới localhost.';
  return 'Bản phát hành chỉ kết nối máy chủ qua HTTPS.';
}

export const configProblem = (): string | null => baseProblem(BASE, __DEV__);
export const appVersion = `${Constants.expoConfig?.version ?? '0.0.0'}`;
export const privacyUrl: string | undefined = process.env.EXPO_PUBLIC_PRIVACY_URL;
export const serverHost = (() => { try { return new URL(BASE).host; } catch { return BASE; } })();
