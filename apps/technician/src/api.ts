import type { Job, JobDetail, Offer, Principal, Quote } from './types';

// Máy thật không gọi được localhost của máy dev: đặt EXPO_PUBLIC_API_URL=http://<IP máy dev>:3000.
const BASE = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

let token: string | null = null;
let onUnauthorized: () => void = () => {};
export const setToken = (t: string | null) => { token = t; };
export const setOnUnauthorized = (fn: () => void) => { onUnauthorized = fn; };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', 'Không kết nối được máy chủ');
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, json?.error?.code ?? 'error', json?.error?.message ?? `Lỗi ${res.status}`);
  }
  return json as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ token: string; principal: Principal }>('POST', '/auth/staff/login', { email, password }),
  me: () => request<Principal>('GET', '/me'),
  jobs: () => request<{ items: Job[] }>('GET', '/jobs?limit=100').then((r) => r.items),
  job: (id: string) => request<JobDetail>('GET', `/jobs/${id}`),
  offer: (jobId: string) => request<Offer>('GET', `/jobs/${jobId}/offer`).catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; }),
  quotes: (jobId: string) => request<{ items: Quote[] }>('GET', `/jobs/${jobId}/quotes`).then((r) => r.items),
  post: <T = Job>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  location: (vehicleId: string, lat: number, lng: number) => request('PUT', `/vehicles/${vehicleId}/location`, { lat, lng }),
};
