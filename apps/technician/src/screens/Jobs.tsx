import { useEffect, useState } from 'react';
import { Alert, Linking, RefreshControl, Text, View } from 'react-native';
import { api, ApiError } from '../api';
import { OPEN_STATUSES, SHARE_LOCATION_STATUSES, needsMe } from '../actions';
import { flushPending } from '../offline';
import { sendSos } from '../sos';
import { currentPosition, stopTracking } from '../tracking';
import { PROBLEM_LABEL, STATUS_LABEL } from '../labels';
import { usePoll } from '../usePoll';
import { c, t } from '../theme';
import { distanceMeters, formatDistance } from '../geo';
import { MapPanel } from '../MapPanel';
import type { Coords, Duty, DutyVan, Job } from '../types';
import { appVersion, privacyUrl, serverHost } from '../config';
import { Button, ErrorText, LargeTitle, NavBar, Pill, Row, Screen, Section, Sheet, Spinner } from '../ui';
import { PhoneForm } from './Forms';

// Có vị trí của thợ thì ghi khoảng cách tới khách, không thì toạ độ của khách.
const where = (j: Job, here: Coords | null) => (j.latitude == null || j.longitude == null ? 'Chưa có vị trí'
  : here ? `cách bạn ${formatDistance(distanceMeters(here, { latitude: j.latitude, longitude: j.longitude }))}` : `${j.latitude.toFixed(4)}, ${j.longitude.toFixed(4)}`);

export function Jobs({ onOpen, onLogout }: { onOpen: (id: string) => void; onLogout: () => void }) {
  const { data, error, refresh } = usePoll(async () => { await flushPending(); return { jobs: await api.jobs(), duty: await api.duty() }; }, []);
  const [pulling, setPulling] = useState(false);
  const [phone, setPhone] = useState<string | null>(null); // null: chưa tải
  const [editingPhone, setEditingPhone] = useState(false);
  useEffect(() => { api.me().then((u) => setPhone(u.phone ?? '')).catch(() => {}); }, []);
  // Vị trí hiện tại của thợ, lấy một lần khi mở và mỗi lần kéo làm mới; từ chối quyền thì bản đồ chỉ căn theo các ca.
  const [here, setHere] = useState<Coords | null>(null);
  useEffect(() => { void currentPosition().then(setHere); }, []);
  const jobs = [...(data?.jobs ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = jobs.filter(needsMe);
  const done = jobs.filter((j) => !needsMe(j));
  // Không còn ca nào đang trên đường thì tắt hẳn vị trí nền (kể cả khi ca đổi trạng thái lúc màn hình chi tiết đã đóng).
  const travelling = jobs.some((j) => SHARE_LOCATION_STATUSES.has(j.status));
  useEffect(() => { if (data && !travelling) void stopTracking(); }, [data, travelling]);

  const confirmLogout = () => Alert.alert('Đăng xuất?', 'Bạn sẽ không thấy ca mới trên máy này.', [
    { text: 'Huỷ', style: 'cancel' }, { text: 'Đăng xuất', style: 'destructive', onPress: onLogout },
  ]);

  const item = (j: Job) => (
    <Row key={j.id} onPress={() => onOpen(j.id)} chevron>
      <View style={{ flex: 1, gap: 4 }} accessible accessibilityLabel={`Ca ${j.vehicle.plateNumber}, ${STATUS_LABEL[j.status]}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[t.headline, { color: c.label }]}>{j.vehicle.plateNumber}</Text>
          <Pill text={STATUS_LABEL[j.status]} tone={j.status === 'assigned' ? 'warn' : OPEN_STATUSES.has(j.status) ? 'ok' : j.status === 'completed' && j.paymentStatus !== 'paid' ? 'warn' : 'mute'} />
        </View>
        <Text style={[t.subhead, { color: c.label }]}>{PROBLEM_LABEL[j.problem] ?? j.problem}</Text>
        <Text style={[t.footnote, { color: c.secondary }]} numberOfLines={1}>{[j.vehicle.manufacturer, j.vehicle.model].filter(Boolean).join(' ')} · {where(j, here)}</Text>
      </View>
    </Row>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); void currentPosition().then(setHere); await refresh(); setPulling(false); }} />}>
      <NavBar action="Đăng xuất" onAction={confirmLogout} />
      <LargeTitle>Ca của bạn</LargeTitle>
      {data ? <JobsMap jobs={active} here={here} onOpen={onOpen} /> : null}
      {data ? <DutySection duty={data.duty} onChanged={refresh} /> : null}
      <ErrorText text={error} />
      {!data ? <Spinner label="Đang tải ca…" /> : jobs.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 64, gap: 6 }}>
          <Text style={[t.headline, { color: c.label }]}>Chưa có ca nào</Text>
          <Text style={[t.subhead, { color: c.secondary, textAlign: 'center' }]}>Khi điều phối giao ca cho bạn, ca sẽ hiện ở đây. Kéo xuống để làm mới.</Text>
        </View>
      ) : (
        <>
          {active.length ? <Section title="Đang làm">{active.map(item)}</Section> : null}
          {done.length ? <Section title="Đã kết thúc">{done.map(item)}</Section> : null}
        </>
      )}
      <Section title="Khẩn cấp" footer="Gửi cảnh báo kèm vị trí cho điều phối khi bạn gặp nguy hiểm hoặc sự cố trên đường.">
        <Row><Button label="Gửi SOS" tone="destructive" onPress={sendSos} style={{ flex: 1 }} /></Row>
      </Section>
      <Section title="Thông tin" footer="Vị trí xe chỉ được gửi khi bạn đang trên đường tới khách. Tới nơi là app ngừng gửi.">
        {phone != null ? <Row label="Số điện thoại" value={phone || 'Chưa có'} onPress={() => setEditingPhone(true)} chevron /> : null}
        <Row label="Phiên bản" value={appVersion} />
        <Row label="Máy chủ" value={serverHost} />
        {privacyUrl ? <Row onPress={() => { void Linking.openURL(privacyUrl!); }} chevron><Text style={[t.body, { color: c.tint }]}>Chính sách quyền riêng tư</Text></Row> : null}
      </Section>
      {editingPhone && phone != null ? (
        <Sheet title="Số điện thoại" onClose={() => setEditingPhone(false)}>
          <PhoneForm current={phone} onSubmit={async (p) => { setPhone((await api.setPhone(p)).phone ?? ''); setEditingPhone(false); }} />
        </Sheet>
      ) : null}
    </Screen>
  );
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });
const problemText = (e: unknown) => (e instanceof ApiError ? e.message : 'Không thực hiện được, thử lại sau');

/** Vào ca (chọn xe đang trống) / hết ca. Hết ca là điều phối không giao việc mới cho bạn nữa. */
function DutySection({ duty, onChanged }: { duty: Duty; onChanged: () => Promise<unknown> }) {
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); await onChanged(); } catch (e) { Alert.alert('Chưa được', problemText(e)); } finally { setBusy(false); }
  };
  if (duty.onDutySince) {
    const end = () => Alert.alert('Hết ca?', 'Điều phối sẽ không giao việc mới cho bạn, xe được trả lại cho người khác chọn.', [
      { text: 'Huỷ', style: 'cancel' }, { text: 'Hết ca', style: 'destructive', onPress: () => { void run(api.endDuty); } },
    ]);
    return (
      <Section title="Ca trực" footer="Còn việc đang mở thì chưa hết ca được.">
        <Row label="Trong ca từ" value={hhmm(duty.onDutySince)} />
        {duty.vehicle ? <Row label="Xe" value={`${duty.vehicle.name} · ${duty.vehicle.plateNumber}`} /> : null}
        <Row><Button label="Hết ca" tone="destructive" busy={busy} onPress={end} style={{ flex: 1 }} /></Row>
      </Section>
    );
  }
  const start = (v: DutyVan) => Alert.alert(`Vào ca với ${v.name}?`, v.plateNumber, [
    { text: 'Huỷ', style: 'cancel' }, { text: 'Vào ca', onPress: () => { void run(() => api.startDuty(v.id)); } },
  ]);
  return (
    <Section title="Bạn đang hết ca" footer={duty.freeVehicles.length ? 'Chọn xe bạn chạy hôm nay để vào ca. Điều phối chỉ giao việc cho người đang trong ca.' : 'Không còn xe trống. Báo điều phối nếu xe của bạn đang bị người khác giữ.'}>
      {duty.freeVehicles.map((v) => <Row key={v.id} label={v.name} value={v.plateNumber} onPress={busy ? undefined : () => start(v)} chevron />)}
    </Section>
  );
}

/** Bản đồ trang chính: vị trí của bạn và chỗ khách của các ca đang làm; chạm chú thích để mở ca. */
function JobsMap({ jobs, here, onOpen }: { jobs: Job[]; here: Coords | null; onOpen: (id: string) => void }) {
  const pins = jobs.filter((j) => j.latitude != null && j.longitude != null).map((j) => ({
    id: j.id, coordinate: { latitude: j.latitude!, longitude: j.longitude! }, color: j.status === 'assigned' ? 'orange' : 'red',
    title: `${j.vehicle.plateNumber} · ${PROBLEM_LABEL[j.problem] ?? j.problem}`, description: `${STATUS_LABEL[j.status]} · ${where(j, here)} · chạm để mở`, onPress: () => onOpen(j.id),
  }));
  return <MapPanel pins={pins} here={here} label={pins.length ? `Bản đồ ${pins.length} ca đang làm` : 'Bản đồ, chưa có ca đang làm'} />;
}
