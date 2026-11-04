import { afterEach, describe, expect, test, vi } from 'vitest';

// Môi trường Node: không có module native của Expo và biến __DEV__ của React Native.
vi.hoisted(() => { (globalThis as { __DEV__?: boolean }).__DEV__ = true; });
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));

import { ACTIVE_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, validateQuantity } from '../src/actions';
import { ApiError, api, authHeaders, photoSource, setOnUnauthorized, setToken } from '../src/api';
import { baseProblem } from '../src/config';
import { HINT, PROBLEM_LABEL, STATUS_LABEL } from '../src/labels';
import type { JobStatus, Problem } from '../src/types';

const ids = (s: JobStatus) => actionsFor(s).map((a) => a.id);

describe('hành động theo trạng thái (khớp thứ tự của backend iVehicle)', () => {
  test('assigned → en_route → on_site → completed', () => {
    expect(ids('assigned')).toEqual(['accept']);
    expect(ids('en_route')).toEqual(['on_site', 'photo']);
    expect(ids('on_site')).toEqual(['complete', 'parts', 'photo']);
  });
  test('không có nút từ chối: backend không có thao tác đó', () => {
    for (const s of ['assigned', 'en_route', 'on_site'] as const) expect(ids(s)).not.toContain('reject');
  });
  test('ca chưa giao hoặc đã kết thúc không có nút', () => {
    for (const s of ['requested', 'completed', 'cancelled'] as const) expect(ids(s)).toEqual([]);
  });
  test('ghi phụ tùng chỉ khi đã tới nơi (backend trả 409 ở bước khác)', () => {
    for (const s of ['assigned', 'en_route'] as const) expect(ids(s)).not.toContain('parts');
    expect(ids('on_site')).toContain('parts');
  });
  test('mọi trạng thái và sự cố đều có nhãn tiếng Việt; ca đang làm có chỉ dẫn', () => {
    for (const s of Object.keys(STATUS_LABEL)) expect(STATUS_LABEL[s as JobStatus]).toBeTruthy();
    const problems: Problem[] = ['wontStart', 'battery', 'flatTire', 'outOfFuel', 'evDepleted', 'accident', 'towing', 'locked', 'other'];
    for (const p of problems) expect(PROBLEM_LABEL[p]).toBeTruthy();
    for (const s of ACTIVE_STATUSES) expect(HINT[s], s).toBeTruthy();
  });
  test('chỉ gửi vị trí xe khi đang trên đường hoặc đã tới nơi', () => {
    expect([...SHARE_LOCATION_STATUSES].sort()).toEqual(['en_route', 'on_site']);
    for (const s of SHARE_LOCATION_STATUSES) expect(ACTIVE_STATUSES.has(s)).toBe(true);
  });
});

test('số lượng phụ tùng: nguyên, 1–100, không vượt tồn', () => {
  expect(validateQuantity('3', 5)).toBeNull();
  expect(validateQuantity('', 5)).toMatch(/số nguyên/);
  expect(validateQuantity('1.5', 5)).toMatch(/số nguyên/);
  expect(validateQuantity('0', 5)).toMatch(/tối thiểu/);
  expect(validateQuantity('101', 500)).toMatch(/tối đa 100/);
  expect(validateQuantity('6', 5)).toMatch(/còn 5/);
});

describe('API client', () => {
  const mock = (status: number, body: unknown) => {
    const fn = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body === undefined ? null : JSON.stringify(body), { status }));
    vi.stubGlobal('fetch', fn);
    return fn;
  };
  afterEach(() => { vi.unstubAllGlobals(); setToken(null); setOnUnauthorized(() => {}); });

  test('đăng nhập bằng mã: gửi email chữ thường, không kèm tiêu đề xác thực', async () => {
    const fn = mock(200, { token: 't', user: { id: 'u', email: 'k@x.vn', displayName: 'K', role: 'technician' } });
    await api.login(' KTV@Garage.VN ', ' ABCD234567 ');
    const [url, init] = fn.mock.calls[0]!;
    expect(url).toMatch(/\/auth\/code$/);
    expect(JSON.parse(init!.body as string)).toEqual({ email: 'ktv@garage.vn', code: 'ABCD234567' });
    expect((init!.headers as Record<string, string>).authorization).toBeUndefined();
  });
  test('lỗi của backend là chuỗi tiếng Việt trong { error }', async () => {
    mock(409, { error: 'Chỉ ghi phụ tùng khi đã tới nơi' });
    await expect(api.addPart('j', 'p', 1)).rejects.toMatchObject({ status: 409, message: 'Chỉ ghi phụ tùng khi đã tới nơi' });
  });
  test('401 khi đã có phiên thì đăng xuất; sai mã khi chưa có phiên thì không', async () => {
    const out = vi.fn();
    setOnUnauthorized(out);
    mock(401, { error: 'Mã đăng nhập không đúng hoặc đã hết hạn' });
    await expect(api.login('a@b.vn', 'x')).rejects.toBeInstanceOf(ApiError);
    expect(out).not.toHaveBeenCalled();
    setToken('abc');
    await expect(api.jobs()).rejects.toBeInstanceOf(ApiError);
    expect(out).toHaveBeenCalledTimes(1);
  });
  test('mất mạng báo lỗi dễ hiểu', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    await expect(api.health()).rejects.toMatchObject({ status: 0, message: expect.stringMatching(/máy chủ iVehicle/) });
  });
  test('đường dẫn và nội dung khớp API sẵn có', async () => {
    const fn = mock(200, {});
    setToken('tk');
    await api.accept('J1'); await api.onSite('J1'); await api.complete('J1', 'xong'); await api.addPart('J1', 'P1', 2); await api.location(10.7, 106.6);
    const calls = fn.mock.calls.map(([u, i]) => `${i!.method} ${String(u).replace(/^https?:\/\/[^/]+/, '')} ${i!.body}`);
    expect(calls).toEqual([
      'POST /rescue/requests/J1/accept {}',
      'POST /rescue/requests/J1/status {"status":"on_site"}',
      'POST /rescue/requests/J1/complete {"note":"xong"}',
      'POST /rescue/requests/J1/parts {"partId":"P1","quantity":2}',
      'POST /rescue-vehicles/mine/location {"latitude":10.7,"longitude":106.6}',
    ]);
    expect(fn.mock.calls[0]![1]!.headers).toMatchObject({ authorization: 'Bearer tk' });
  });
  test('ảnh: gửi nguyên khối ảnh với đúng content-type', async () => {
    const fn = mock(201, {});
    const blob = new Blob(['x'], { type: 'image/jpeg' });
    await api.uploadPhoto('J1', blob, 'image/jpeg');
    const init = fn.mock.calls[0]![1]!;
    expect(init.body).toBe(blob);
    expect(init.headers).toMatchObject({ 'content-type': 'image/jpeg' });
  });
  test('ảnh xem được cần tiêu đề xác thực', () => {
    setToken('tk');
    expect(authHeaders()).toEqual({ authorization: 'Bearer tk' });
    expect(photoSource('J1', 'P9')).toMatchObject({ uri: expect.stringMatching(/\/rescue\/requests\/J1\/photos\/P9$/), headers: { authorization: 'Bearer tk' } });
  });
});

describe('địa chỉ máy chủ', () => {
  test('bản phát hành chỉ nhận HTTPS', () => {
    expect(baseProblem('https://api.ivehicle.vn', false)).toBeNull();
    expect(baseProblem('http://api.ivehicle.vn', false)).toMatch(/HTTPS/);
    expect(baseProblem('http://localhost:8080', false)).toMatch(/localhost/);
    expect(baseProblem('http://192.168.1.5:8080', false)).toMatch(/HTTPS/);
    expect(baseProblem('https://REPLACE-WITH-PRODUCTION-API', false)).toMatch(/Chưa cấu hình/);
    expect(baseProblem('', false)).toMatch(/HTTPS/);
  });
  test('khi phát triển cho phép http (Simulator, mạng LAN)', () => {
    expect(baseProblem('http://localhost:8080', true)).toBeNull();
    expect(baseProblem('http://192.168.1.5:8080', true)).toBeNull();
    expect(baseProblem('ftp://x', true)).toMatch(/HTTPS/);
  });
});
