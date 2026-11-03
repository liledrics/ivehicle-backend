import type { Job, StockItem, User, Van } from './types';

// App nối thẳng vào backend iVehicle đang chạy sẵn (cổng 8080 trên máy dev). Máy thật không gọi được localhost của máy dev:
// đặt EXPO_PUBLIC_API_URL=http://<IP máy dev>:8080 (hoặc địa chỉ server khi đã triển khai).
export const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let token: string | null = null;
let onUnauthorized: () => void = () => {};
export const setToken = (t: string | null) => { token = t; };
export const setOnUnauthorized = (fn: () => void) => { onUnauthorized = fn; };
export const authHeaders = (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

async function request<T>(method: string, path: string, body?: unknown, raw?: { body: Blob; contentType: string }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { ...(raw ? { 'content-type': raw.contentType } : body !== undefined ? { 'content-type': 'application/json' } : {}), ...authHeaders() },
      body: raw ? raw.body : body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ iVehicle');
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    // Phiên hết hạn thì đăng xuất; riêng đăng nhập sai mã cũng trả 401 nhưng chưa có phiên nên không kích hoạt.
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, typeof json?.error === 'string' ? json.error : `Lỗi ${res.status}`);
  }
  return json as T;
}

export const api = {
  health: () => request<{ ok: boolean }>('GET', '/health'),
  // Tài khoản gara đăng nhập bằng mã một lần do quản trị viên cấp (24 giờ, 5 lần thử).
  login: (email: string, code: string) => request<{ token: string; user: User }>('POST', '/auth/code', { email: email.trim().toLowerCase(), code: code.trim() }),
  me: () => request<User>('GET', '/me'),
  jobs: () => request<Job[]>('GET', '/rescue/requests'),
  job: (id: string) => request<Job>('GET', `/rescue/requests/${id}`),
  accept: (id: string) => request<Job>('POST', `/rescue/requests/${id}/accept`, {}),
  onSite: (id: string) => request<Job>('POST', `/rescue/requests/${id}/status`, { status: 'on_site' }),
  complete: (id: string, note?: string) => request<Job>('POST', `/rescue/requests/${id}/complete`, note ? { note } : {}),
  addPart: (id: string, partId: string, quantity: number) => request<Job>('POST', `/rescue/requests/${id}/parts`, { partId, quantity }),
  uploadPhoto: (id: string, blob: Blob, contentType: string) => request<Job>('POST', `/rescue/requests/${id}/photos`, undefined, { body: blob, contentType }),
  stock: () => request<StockItem[]>('GET', '/stock'),
  myVan: () => request<Van[]>('GET', '/rescue-vehicles').then((vans) => vans[0] ?? null),
  location: (latitude: number, longitude: number) => request<Van>('POST', '/rescue-vehicles/mine/location', { latitude, longitude }),
};

// Ảnh cần tiêu đề xác thực nên truyền kèm headers cho <Image source>.
export const photoSource = (jobId: string, photoId: string) => ({ uri: `${BASE}/rescue/requests/${jobId}/photos/${photoId}`, headers: authHeaders() });
