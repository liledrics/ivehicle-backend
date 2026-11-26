import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { authHeaders, setToken } from './api';
import { sendOrQueue } from './offline';
import { loadToken } from './storage';

export const LOCATION_TASK = 'ivehicle-tech-location';

// Định nghĩa ở phạm vi module (index.ts import file này) để iOS/Android gọi được khi mở app ở nền chỉ để giao vị trí.
// Callback phải xong nhanh (iOS cho khoảng 30 giây): chỉ gửi điểm mới nhất; mất mạng thì xếp hàng.
if (Platform.OS !== 'web') {
  TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
    const last = data?.locations?.at(-1);
    if (error || !last) return;
    if (!authHeaders().authorization) { const saved = await loadToken(); if (!saved) return; setToken(saved); }
    try { await sendOrQueue({ kind: 'location', at: { latitude: last.coords.latitude, longitude: last.coords.longitude } }); } catch { /* chưa được gán xe… lần sau gửi lại */ }
  });
}

export type TrackingMode = 'background' | 'foreground' | 'denied';

/**
 * Xin quyền hai bước (khi dùng app, rồi "Luôn cho phép") và bật gửi vị trí nền.
 * Không có quyền nền, hoặc chạy trong Expo Go (iOS không hỗ trợ vị trí nền ở đó), thì trả 'foreground': màn hình tự gửi khi đang mở.
 */
export async function startTracking(): Promise<TrackingMode> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (!foreground.granted) return 'denied';
  if (Platform.OS === 'web') return 'foreground';
  try {
    const background = await Location.requestBackgroundPermissionsAsync();
    if (!background.granted) return 'foreground';
    if (!(await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK))) {
      // shortcut: tần suất theo đặc tả (10 s hoặc 20 m), chưa đo pin thực tế; chỉnh sau khi chạy thử trên máy thật.
      await Location.startLocationUpdatesAsync(LOCATION_TASK, {
        accuracy: Location.Accuracy.High, timeInterval: 10_000, distanceInterval: 20,
        activityType: Location.ActivityType.AutomotiveNavigation, pausesUpdatesAutomatically: false,
        showsBackgroundLocationIndicator: true,
        foregroundService: { notificationTitle: 'iVehicle', notificationBody: 'Đang chia sẻ vị trí cho nhiệm vụ cứu hộ' },
      });
    }
    return 'background';
  } catch {
    return 'foreground';
  }
}

export async function stopTracking() {
  if (Platform.OS === 'web') return;
  try { if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK); } catch { /* chưa bật */ }
}

/** Vị trí hiện tại cho các bước cần ghi toạ độ (nhận ca, đã đến, SOS); null nếu không có quyền hoặc không lấy được. */
export async function currentPosition(): Promise<{ latitude: number; longitude: number } | null> {
  try {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
    return { latitude: p.coords.latitude, longitude: p.coords.longitude };
  } catch { return null; }
}
