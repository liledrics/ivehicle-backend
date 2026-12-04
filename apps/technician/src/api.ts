import type { Branch, Coords, DiagnosisCategory, Duty, Job, PhotoStage, QuoteLine, Resolution, StockItem, User, Van } from './types';

import { BASE, configProblem } from './config';

export { BASE };

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let token: string | null = null;
let onUnauthorized: () => void = () => {};
export const setToken = (t: string | null) => { token = t; };
export const setOnUnauthorized = (fn: () => void) => { onUnauthorized = fn; };
export const authHeaders = (): Record<string, string> => (token ? { authorization: `Bearer ${token}` } : {});

async function request<T>(method: string, path: string, body?: unknown, raw?: { body: Blob; contentType: string }): Promise<T> {
  // Không gửi thông tin đăng nhập qua HTTP thường ở bản phát hành.
  const problem = configProblem();
  if (problem) throw new ApiError(0, problem);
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
  branches: () => request<Branch[]>('GET', '/catalog/branches'),
  // Tài khoản gara đăng nhập bằng mã một lần do quản trị viên cấp (24 giờ, 5 lần thử).
  login: (email: string, code: string) => request<{ token: string; user: User }>('POST', '/auth/code', { email: email.trim().toLowerCase(), code: code.trim() }),
  me: () => request<User>('GET', '/me'),
  setPhone: (phone: string) => request<User>('PATCH', '/me', { phone }),
  jobs: () => request<Job[]>('GET', '/rescue/requests'),
  job: (id: string) => request<Job>('GET', `/rescue/requests/${id}`),
  accept: (id: string, at?: Coords) => request<Job>('POST', `/rescue/requests/${id}/accept`, { ...at }),
  // Sau khi từ chối, ca không còn là của mình: máy chủ chỉ trả { id, status }.
  decline: (id: string, reason: string) => request<{ id: string; status: string }>('POST', `/rescue/requests/${id}/decline`, { reason }),
  // Dưới 100 m thì không cần lý do; xa hơn phải có `note` (máy chủ kiểm tra lại).
  arrive: (id: string, at: Coords | null, note?: string) => request<Job>('POST', `/rescue/requests/${id}/status`, { status: 'on_site', ...at, ...(note ? { note } : {}) }),
  vehicleCheck: (id: string, c: { plateMatches: boolean; modelMatches: boolean; sceneSafe: boolean; note?: string }) => request<Job>('POST', `/rescue/requests/${id}/vehicle-check`, c),
  diagnose: (id: string, d: { category: DiagnosisCategory; note: string; safetyNote: string; plateConfirmed: boolean; resolution: Resolution }) => request<Job>('POST', `/rescue/requests/${id}/diagnosis`, d),
  quote: (id: string, lines: QuoteLine[], note?: string) => request<Job>('POST', `/rescue/requests/${id}/quote`, { lines, ...(note ? { note } : {}) }),
  unresolved: (id: string, reason: string, at?: Coords) => request<Job>('POST', `/rescue/requests/${id}/unresolved`, { reason, ...at }),
  addPart: (id: string, partId: string, quantity: number) => request<Job>('POST', `/rescue/requests/${id}/parts`, { partId, quantity }),
  returnPart: (id: string, partId: string, quantity: number) => request<Job>('POST', `/rescue/requests/${id}/parts/return`, { partId, quantity }),
  result: (id: string, note: string, at?: Coords) => request<Job>('POST', `/rescue/requests/${id}/result`, { note, ...at }),
  payment: (id: string, method: 'cash' | 'transfer', amountVnd: number, reference?: string) => request<Job>('POST', `/rescue/requests/${id}/payments`, { method, amountVnd, ...(reference ? { reference } : {}) }),
  uploadPhoto: (id: string, blob: Blob, contentType: string, stage: PhotoStage) => request<Job>('POST', `/rescue/requests/${id}/photos?stage=${stage}`, undefined, { body: blob, contentType }),
  sos: (at: Coords | null, note?: string) => request<{ id: string }>('POST', '/rescue-vehicles/mine/sos', { ...at, ...(note ? { note } : {}) }),
  stock: () => request<StockItem[]>('GET', '/stock'),
  duty: () => request<Duty>('GET', '/duty'),
  // Vào ca phải chọn một xe đang trống; máy chủ chặn nếu thợ khác vừa chọn xe đó.
  startDuty: (vehicleId: string) => request<Duty>('POST', '/duty/start', { vehicleId }),
  // Máy chủ chặn hết ca khi còn việc đang mở và trả lý do.
  endDuty: () => request<Duty>('POST', '/duty/end'),
  myVan: () => request<Van[]>('GET', '/rescue-vehicles').then((vans) => vans[0] ?? null),
  location: (latitude: number, longitude: number) => request<Van>('POST', '/rescue-vehicles/mine/location', { latitude, longitude }),
};

// Ảnh cần tiêu đề xác thực nên truyền kèm headers cho <Image source>.
export const photoSource = (jobId: string, photoId: string) => ({ uri: `${BASE}/rescue/requests/${jobId}/photos/${photoId}`, headers: authHeaders() });
