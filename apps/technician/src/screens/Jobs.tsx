import { useEffect, useState } from 'react';
import { Alert, Linking, RefreshControl, Text, View } from 'react-native';
import { api } from '../api';
import { OPEN_STATUSES, SHARE_LOCATION_STATUSES, needsMe } from '../actions';
import { flushPending } from '../offline';
import { sendSos } from '../sos';
import { stopTracking } from '../tracking';
import { PROBLEM_LABEL, STATUS_LABEL } from '../labels';
import { usePoll } from '../usePoll';
import { c, t } from '../theme';
import type { Job } from '../types';
import { appVersion, privacyUrl, serverHost } from '../config';
import { Button, ErrorText, LargeTitle, NavBar, Pill, Row, Screen, Section, Sheet, Spinner } from '../ui';
import { PhoneForm } from './Forms';

const where = (j: Job) => (j.latitude != null && j.longitude != null ? `${j.latitude.toFixed(4)}, ${j.longitude.toFixed(4)}` : 'Chưa có vị trí');

export function Jobs({ onOpen, onLogout }: { onOpen: (id: string) => void; onLogout: () => void }) {
  const { data, error, refresh } = usePoll(async () => { await flushPending(); return { jobs: await api.jobs(), van: await api.myVan().catch(() => null) }; }, []);
  const [pulling, setPulling] = useState(false);
  const [phone, setPhone] = useState<string | null>(null); // null: chưa tải
  const [editingPhone, setEditingPhone] = useState(false);
  useEffect(() => { api.me().then((u) => setPhone(u.phone ?? '')).catch(() => {}); }, []);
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
        <Text style={[t.footnote, { color: c.secondary }]} numberOfLines={1}>{[j.vehicle.manufacturer, j.vehicle.model].filter(Boolean).join(' ')} · {where(j)}</Text>
      </View>
    </Row>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
      <NavBar action="Đăng xuất" onAction={confirmLogout} />
      <LargeTitle>Ca của bạn</LargeTitle>
      {data?.van ? <Text style={[t.subhead, { color: c.secondary, marginTop: 4 }]}>Xe cứu hộ: {data.van.name} · {data.van.plateNumber}</Text> : null}
      {data && !data.van ? <Text style={[t.subhead, { color: c.secondary, marginTop: 4 }]}>Bạn chưa được gán xe cứu hộ. Hỏi điều phối để nhận ca.</Text> : null}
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
