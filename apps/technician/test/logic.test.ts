import { afterEach, describe, expect, test, vi } from 'vitest';

// Môi trường Node: không có module native của Expo và biến __DEV__ của React Native.
vi.hoisted(() => { (globalThis as { __DEV__?: boolean }).__DEV__ = true; });
vi.mock('expo-constants', () => ({ default: { expoConfig: { version: '1.0.0' } } }));

vi.mock('expo-secure-store', () => ({ getItemAsync: vi.fn(async () => null), setItemAsync: vi.fn(async () => {}), deleteItemAsync: vi.fn(async () => {}) }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));

import { OPEN_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, findBySku, progressSteps, needsMe, parseVnd, validateQuantity, normalizePhone } from '../src/actions';
import { ApiError, api, authHeaders, photoSource, setOnUnauthorized, setToken } from '../src/api';
import { baseProblem } from '../src/config';
import { ARRIVAL_RADIUS_M, directionsUrl, distanceMeters, regionFor, towDestination } from '../src/geo';
import { HINT, PROBLEM_LABEL, STATUS_LABEL } from '../src/labels';
import { MAX_PENDING, enqueue, type Pending } from '../src/offline';
import type { Job, JobStatus, Problem } from '../src/types';

type View = Parameters<typeof actionsFor>[0];
const job = (status: JobStatus, over: Partial<View> = {}): View => ({ status, diagnosis: null, photos: [], parts: [], paymentStatus: 'none', latitude: 10.77, ...over });
const ids = (v: View) => actionsFor(v).map((a) => a.id);
const photo = (stage: 'before' | 'after') => ({ id: stage, stage, createdAt: '' });
const diagnosis = (resolution: NonNullable<Job['diagnosis']>['resolution']) => ({ category: 'battery' as const, note: 'x', safetyNote: '', plateConfirmed: true, resolution });

describe('hành động theo bước (khớp src/rescueFlow.ts của backend)', () => {
  test('nhận hoặc từ chối; trên đường: đã đến và dẫn đường', () => {
    expect(ids(job('assigned'))).toEqual(['accept', 'decline']);
    expect(ids(job('en_route'))).toEqual(['arrive', 'navigate']);
    expect(ids(job('en_route', { latitude: null }))).toEqual(['arrive']); // khách không chia sẻ vị trí: không có dẫn đường
  });
  test('tại chỗ: xác nhận xe → ảnh hiện trạng → chẩn đoán → báo giá; ngoài phạm vi thì báo không xử lý được', () => {
    const vehicleCheck = { plateMatches: true, modelMatches: true, sceneSafe: true, note: '', checkedAt: '' };
    expect(ids(job('on_site'))[0]).toBe('verify');
    expect(ids(job('on_site', { vehicleCheck }))[0]).toBe('photo_before');
    expect(ids(job('on_site', { vehicleCheck, photos: [photo('before')] }))[0]).toBe('diagnose');
    expect(ids(job('on_site', { vehicleCheck, photos: [photo('before')], diagnosis: diagnosis('repair') }))).toEqual(['quote', 'photo_before', 'verify', 'diagnose', 'unresolved']);
    expect(ids(job('on_site', { vehicleCheck, photos: [photo('before')], diagnosis: diagnosis('out_of_scope') }))).toEqual(['unresolved', 'photo_before', 'verify', 'diagnose']);
  });
  test('không có nút làm việc tính phí trước khi khách duyệt', () => {
    for (const s of ['on_site', 'quote_review', 'quote_sent'] as const) expect(ids(job(s, { photos: [photo('before')], diagnosis: diagnosis('repair') }))).not.toContain('parts');
    expect(ids(job('quote_review'))).toEqual([]);
    expect(ids(job('quote_sent'))).toEqual([]);
  });
  test('đang xử lý: bàn giao cần ảnh sau xử lý; hoàn phụ tùng chỉ khi đã ghi', () => {
    expect(ids(job('in_progress'))).toEqual(['photo_after', 'parts', 'extra_quote']);
    const used = [{ id: 'p', sku: 's', name: 'n', quantity: 1, unitPriceVnd: 1, totalVnd: 1 }];
    expect(ids(job('in_progress', { photos: [photo('after')], parts: used }))).toEqual(['result', 'parts', 'return_part', 'photo_after', 'extra_quote']);
  });
  test('thu tiền sau bàn giao, tới khi đủ; ca đã kết thúc không có nút', () => {
    expect(ids(job('awaiting_acceptance'))).toEqual(['payment']);
    expect(ids(job('completed'))).toEqual(['payment']);
    expect(ids(job('completed', { paymentStatus: 'paid' }))).toEqual([]);
    for (const s of ['requested', 'unresolved', 'cancelled'] as const) expect(ids(job(s))).toEqual([]);
    expect(needsMe({ status: 'completed', paymentStatus: 'pending' })).toBe(true);
    expect(needsMe({ status: 'completed', paymentStatus: 'paid' })).toBe(false);
  });
  test('mọi trạng thái và sự cố đều có nhãn tiếng Việt; ca đang làm có chỉ dẫn', () => {
    for (const s of Object.keys(STATUS_LABEL)) expect(STATUS_LABEL[s as JobStatus]).toBeTruthy();
    const problems: Problem[] = ['wontStart', 'battery', 'flatTire', 'outOfFuel', 'evDepleted', 'accident', 'towing', 'locked', 'other'];
    for (const p of problems) expect(PROBLEM_LABEL[p]).toBeTruthy();
    for (const s of OPEN_STATUSES) expect(HINT[s], s).toBeTruthy();
  });
  test('chỉ theo dõi vị trí khi đang trên đường tới khách', () => {
    expect([...SHARE_LOCATION_STATUSES]).toEqual(['en_route']);
  });
});

describe('vị trí', () => {
  test('Haversine: ~100 m giữa hai điểm cách 0,0009° vĩ độ; bán kính "Đã đến" khớp backend', () => {
    expect(Math.abs(distanceMeters({ latitude: 10.7725, longitude: 106.698 }, { latitude: 10.7734, longitude: 106.698 }) - 100)).toBeLessThan(2);
    expect(ARRIVAL_RADIUS_M).toBe(100);
  });
  test('dẫn đường mở Apple Maps hoặc Google Maps', () => {
    expect(directionsUrl({ latitude: 10.77, longitude: 106.69 }, 'google')).toBe('https://www.google.com/maps/dir/?api=1&destination=10.77,106.69');
    expect(directionsUrl({ latitude: 10.77, longitude: 106.69 }, 'apple')).toBe('http://maps.apple.com/?daddr=10.77,106.69');
  });
});

describe('hàng đợi khi mất mạng', () => {
  const at = { latitude: 1, longitude: 2 };
  test('vị trí chỉ giữ bản mới nhất; thao tác giữ thứ tự', () => {
    let q: Pending[] = [];
    q = enqueue(q, { kind: 'location', at });
    q = enqueue(q, { kind: 'accept', jobId: 'J' });
    q = enqueue(q, { kind: 'location', at: { latitude: 3, longitude: 4 } });
    expect(q.map((p) => p.kind)).toEqual(['accept', 'location']);
    expect(q.at(-1)).toMatchObject({ at: { latitude: 3 } });
  });
  test('đầy thì bỏ thao tác cũ nhất, giữ tối đa MAX_PENDING', () => {
    let q: Pending[] = [];
    for (let i = 0; i < MAX_PENDING + 3; i++) q = enqueue(q, { kind: 'arrive', jobId: `J${i}`, at });
    expect(q.length).toBe(MAX_PENDING);
    expect(q[0]).toMatchObject({ jobId: 'J3' });
  });
});

test('số lượng phụ tùng: nguyên, 1–100, không vượt tồn; số tiền chỉ chữ số', () => {
  expect(validateQuantity('3', 5)).toBeNull();
  expect(validateQuantity('', 5)).toMatch(/số nguyên/);
  expect(validateQuantity('1.5', 5)).toMatch(/số nguyên/);
  expect(validateQuantity('0', 5)).toMatch(/tối thiểu/);
  expect(validateQuantity('101', 500)).toMatch(/tối đa 100/);
  expect(validateQuantity('6', 5)).toMatch(/còn 5/);
  expect(validateQuantity('2', 1, 'Ca này mới dùng')).toBe('Ca này mới dùng 1');
  expect([parseVnd('1.500.000'), parseVnd('200000 đ'), parseVnd('abc')]).toEqual([1_500_000, 200_000, NaN]);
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
    const at = { latitude: 10.7, longitude: 106.6 };
    await api.accept('J1'); await api.decline('J1', 'Xe hỏng'); await api.arrive('J1', at); await api.arrive('J1', null, 'GPS lệch');
    await api.quote('J1', [{ kind: 'labor', title: 'Công', quantity: 1, unitPriceVnd: 200000 }]); await api.addPart('J1', 'P1', 2); await api.returnPart('J1', 'P1', 1);
    await api.result('J1', 'Xong'); await api.payment('J1', 'cash', 200000); await api.sos(at); await api.location(10.7, 106.6);
    const calls = fn.mock.calls.map(([u, i]) => `${i!.method} ${String(u).replace(/^https?:\/\/[^/]+/, '')} ${i!.body}`);
    expect(calls).toEqual([
      'POST /rescue/requests/J1/accept {}',
      'POST /rescue/requests/J1/decline {"reason":"Xe hỏng"}',
      'POST /rescue/requests/J1/status {"status":"on_site","latitude":10.7,"longitude":106.6}',
      'POST /rescue/requests/J1/status {"status":"on_site","note":"GPS lệch"}',
      'POST /rescue/requests/J1/quote {"lines":[{"kind":"labor","title":"Công","quantity":1,"unitPriceVnd":200000}]}',
      'POST /rescue/requests/J1/parts {"partId":"P1","quantity":2}',
      'POST /rescue/requests/J1/parts/return {"partId":"P1","quantity":1}',
      'POST /rescue/requests/J1/result {"note":"Xong"}',
      'POST /rescue/requests/J1/payments {"method":"cash","amountVnd":200000}',
      'POST /rescue-vehicles/mine/sos {"latitude":10.7,"longitude":106.6}',
      'POST /rescue-vehicles/mine/location {"latitude":10.7,"longitude":106.6}',
    ]);
    expect(fn.mock.calls[0]![1]!.headers).toMatchObject({ authorization: 'Bearer tk' });
  });
  test('ảnh: gửi nguyên khối ảnh với đúng content-type', async () => {
    const fn = mock(201, {});
    const blob = new Blob(['x'], { type: 'image/jpeg' });
    await api.uploadPhoto('J1', blob, 'image/jpeg', 'before');
    expect(String(fn.mock.calls[0]![0])).toMatch(/\/rescue\/requests\/J1\/photos\?stage=before$/);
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

test('normalizePhone khớp quy tắc của máy chủ', () => {
  expect(normalizePhone('090 123 4567')).toBe('0901234567');
  expect(normalizePhone('+84 912.345.678')).toBe('+84912345678');
  expect(normalizePhone('12345')).toBeNull();
  expect(normalizePhone('')).toBeNull();
});

describe('bản đồ trang chính', () => {
  test('không có ca: trung tâm TP.HCM', () => {
    expect(regionFor([])).toMatchObject({ latitude: 10.7769, longitude: 106.7009 });
  });
  test('một điểm: căn giữa điểm đó, vùng tối thiểu', () => {
    expect(regionFor([{ latitude: 10.8, longitude: 106.6 }])).toEqual({ latitude: 10.8, longitude: 106.6, latitudeDelta: 0.02, longitudeDelta: 0.02 });
  });
  test('nhiều điểm: ôm vừa cả hai, có lề', () => {
    const r = regionFor([{ latitude: 10.7, longitude: 106.6 }, { latitude: 10.9, longitude: 106.8 }]);
    expect(r.latitude).toBeCloseTo(10.8);
    expect(r.longitude).toBeCloseTo(106.7);
    expect(r.latitudeDelta).toBeCloseTo(0.28);
  });
});

describe('quét mã phụ tùng', () => {
  const stock = [{ part: { sku: 'BAT-45AH' }, onHand: 2 }, { part: { sku: 'FUSE-SET' }, onHand: 1 }];
  test('khớp SKU, bỏ khoảng trắng, không phân biệt hoa thường', () => {
    expect(findBySku(stock, ' bat-45ah\n')?.part.sku).toBe('BAT-45AH');
  });
  test('mã không có trên xe thì trả null', () => {
    expect(findBySku(stock, 'TIRE-R15')).toBeNull();
    expect(findBySku([], 'BAT-45AH')).toBeNull();
  });
});

describe('kéo xe về xưởng', () => {
  const branches = [
    { id: 'q10', name: 'Quận 10', address: '', latitude: 10.7726, longitude: 106.668 },
    { id: 'thu-duc', name: 'Thủ Đức', address: '', latitude: 10.85, longitude: 106.7718 },
  ];
  const at = { latitude: 10.84, longitude: 106.77 }; // gần Thủ Đức
  const diag = (resolution: 'repair' | 'tow' | 'garage' | 'out_of_scope') => ({ category: 'engine' as const, note: '', safetyNote: '', plateConfirmed: true, resolution });
  test('chi nhánh máy chủ đã chọn được ưu tiên', () => {
    expect(towDestination({ branch: { id: 'q10', name: 'Quận 10' }, diagnosis: null, ...at }, branches)?.id).toBe('q10');
  });
  test('chẩn đoán kéo xe / chuyển xưởng: chi nhánh gần xe khách nhất', () => {
    expect(towDestination({ branch: null, diagnosis: diag('tow'), ...at }, branches)?.id).toBe('thu-duc');
    expect(towDestination({ branch: null, diagnosis: diag('garage'), ...at }, branches)?.id).toBe('thu-duc');
  });
  test('sửa tại chỗ, chưa chẩn đoán hoặc không có vị trí: không có xưởng', () => {
    expect(towDestination({ branch: null, diagnosis: diag('repair'), ...at }, branches)).toBeNull();
    expect(towDestination({ branch: null, diagnosis: null, ...at }, branches)).toBeNull();
    expect(towDestination({ branch: null, diagnosis: diag('tow'), latitude: null, longitude: null }, branches)).toBeNull();
  });
});

describe('tiến trình và xác nhận xe', () => {
  const base = { photos: [], diagnosis: null, paymentStatus: 'none' as const, vehicleCheck: null };
  const states = (j: Parameters<typeof progressSteps>[0]) => progressSteps(j).map((s) => s.state[0]).join('');
  test('mới giao: bước đầu là đang làm, còn lại chưa tới', () => {
    expect(states({ ...base, status: 'assigned' })).toBe('ctttttttt');
  });
  test('tới nơi: bước kế là xác nhận xe, rồi ảnh hiện trạng', () => {
    expect(states({ ...base, status: 'on_site' })).toBe('ddctttttt');
    const checked = { plateMatches: true, modelMatches: true, sceneSafe: true, note: '', checkedAt: '' };
    expect(states({ ...base, status: 'on_site', vehicleCheck: checked })).toBe('dddcttttt');
  });
  test('xong và đã thu tiền: tất cả xong', () => {
    expect(states({ ...base, status: 'completed', photos: [{ id: '1', stage: 'before', createdAt: '' }], paymentStatus: 'paid',
      diagnosis: { category: 'battery', note: '', safetyNote: '', plateConfirmed: true, resolution: 'repair' } })).toBe('ddddddddd');
  });
});
