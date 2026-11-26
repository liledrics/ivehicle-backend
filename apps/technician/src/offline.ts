import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { ApiError, api } from './api';
import type { Coords } from './types';

// Thao tác làm lại được khi mất mạng: gửi lại khi có mạng, theo đúng thứ tự. Máy chủ tự từ chối (409) nếu đã làm rồi, nên gửi lại không gây trùng.
// Không xếp hàng: ghi phụ tùng, hoàn phụ tùng, thu tiền, báo giá, ảnh — gửi lại có thể bị ghi trùng hoặc cần xem kết quả ngay.
export type Pending =
  | { kind: 'accept'; jobId: string; at?: Coords }
  | { kind: 'arrive'; jobId: string; at: Coords | null; note?: string }
  | { kind: 'result'; jobId: string; note: string; at?: Coords }
  | { kind: 'location'; at: Coords };

const KEY = 'ivehicle.pending';
// shortcut: SecureStore giữ tối đa ~2 KB mỗi khoá, nên chỉ giữ 10 thao tác; đổi sang expo-sqlite nếu cần làm việc offline lâu.
export const MAX_PENDING = 10;

/** Thêm vào hàng đợi: vị trí chỉ giữ bản mới nhất; quá giới hạn thì bỏ vị trí cũ trước, rồi mới bỏ thao tác cũ nhất. */
export function enqueue(queue: Pending[], item: Pending): Pending[] {
  const next = item.kind === 'location' ? [...queue.filter((p) => p.kind !== 'location'), item] : [...queue, item];
  while (next.length > MAX_PENDING) next.splice(Math.max(0, next.findIndex((p) => p.kind === 'location')), 1);
  return next;
}

let queue: Pending[] = [];
let loaded = false;
const read = async () => {
  const raw = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : await SecureStore.getItemAsync(KEY);
  try { return raw ? (JSON.parse(raw) as Pending[]) : []; } catch { return []; }
};
const write = async () => {
  const raw = JSON.stringify(queue);
  if (Platform.OS === 'web') globalThis.localStorage?.setItem(KEY, raw); else await SecureStore.setItemAsync(KEY, raw);
};
async function load() { if (!loaded) { queue = await read(); loaded = true; } }

const offline = (e: unknown) => e instanceof ApiError && e.status === 0;
const send = (p: Pending) => {
  switch (p.kind) {
    case 'accept': return api.accept(p.jobId, p.at);
    case 'arrive': return api.arrive(p.jobId, p.at, p.note);
    case 'result': return api.result(p.jobId, p.note, p.at);
    case 'location': return api.location(p.at.latitude, p.at.longitude);
  }
};

/** Gửi ngay; mất mạng thì xếp hàng và trả 'queued'. Lỗi khác (sai bước, quá xa…) ném ra để màn hình báo. */
export async function sendOrQueue(p: Pending): Promise<'sent' | 'queued'> {
  await load();
  if (queue.length === 0) {
    try { await send(p); return 'sent'; } catch (e) { if (!offline(e)) throw e; }
  }
  queue = enqueue(queue, p); // còn hàng đợi thì xếp sau để giữ thứ tự
  await write();
  return 'queued';
}

/** Gửi lại hàng đợi; dừng khi vẫn mất mạng. Trả các lỗi máy chủ đã từ chối (thao tác đó bị bỏ) để báo cho kỹ thuật viên. */
export async function flushPending(): Promise<{ left: number; rejected: string[] }> {
  await load();
  const rejected: string[] = [];
  while (queue.length) {
    try { await send(queue[0]!); } catch (e) {
      if (offline(e)) break;
      if (queue[0]!.kind !== 'location' && !(e instanceof ApiError && e.status === 409)) rejected.push(e instanceof Error ? e.message : 'Không gửi được');
    }
    queue = queue.slice(1);
    await write();
  }
  return { left: queue.length, rejected };
}
export const pendingCount = async () => { await load(); return queue.length; };
export async function clearPending() { queue = []; loaded = true; await write(); }
