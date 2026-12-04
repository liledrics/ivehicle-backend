import type { Branch, Coords, Job } from './types';

// Khớp backend (src/rescueFlow.ts): "Đã đến" không cần lý do khi cách xe khách tối đa 100 m.
export const ARRIVAL_RADIUS_M = 100;

// Khoảng cách theo đường tròn lớn (Haversine), đơn vị mét.
export function distanceMeters(a: Coords, b: Coords): number {
  const rad = Math.PI / 180, earth = 6_371_000;
  const dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.sqrt(h));
}

export const formatDistance = (m: number) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

// Dẫn đường bằng app bản đồ ngoài; bản đầu không tự dẫn đường từng chặng trong app.
export const directionsUrl = (to: Coords, app: 'apple' | 'google') => app === 'apple'
  ? `http://maps.apple.com/?daddr=${to.latitude},${to.longitude}`
  : `https://www.google.com/maps/dir/?api=1&destination=${to.latitude},${to.longitude}`;

// Vùng bản đồ ôm vừa mọi điểm (thêm lề 40%); không có điểm nào thì lấy trung tâm TP.HCM.
export function regionFor(points: Coords[]) {
  if (!points.length) return { latitude: 10.7769, longitude: 106.7009, latitudeDelta: 0.12, longitudeDelta: 0.12 };
  const lats = points.map((p) => p.latitude), lons = points.map((p) => p.longitude);
  const [minLat, maxLat, minLon, maxLon] = [Math.min(...lats), Math.max(...lats), Math.min(...lons), Math.max(...lons)];
  return {
    latitude: (minLat + maxLat) / 2, longitude: (minLon + maxLon) / 2,
    latitudeDelta: Math.max(0.02, (maxLat - minLat) * 1.4), longitudeDelta: Math.max(0.02, (maxLon - minLon) * 1.4),
  };
}

/**
 * Xưởng cần kéo xe về: chi nhánh máy chủ đã chọn khi khách gọi kéo xe; nếu chưa có mà chẩn đoán là kéo xe / chuyển xưởng
 * thì lấy chi nhánh gần xe khách nhất. Các trường hợp khác: null.
 */
export function towDestination(job: Pick<Job, 'branch' | 'diagnosis' | 'latitude' | 'longitude'>, branches: Branch[]): Branch | null {
  if (job.branch) return branches.find((b) => b.id === job.branch!.id) ?? null;
  if (!job.diagnosis || !['tow', 'garage'].includes(job.diagnosis.resolution) || job.latitude == null || job.longitude == null) return null;
  const scene = { latitude: job.latitude, longitude: job.longitude };
  return branches.reduce<Branch | null>((best, b) => (!best || distanceMeters(scene, b) < distanceMeters(scene, best) ? b : best), null);
}
