import type { Coords } from './types';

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
