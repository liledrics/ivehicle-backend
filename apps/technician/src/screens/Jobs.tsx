import { useState } from 'react';
import { Alert, Linking, RefreshControl, Text, View } from 'react-native';
import { api } from '../api';
import { ACTIVE_STATUSES } from '../actions';
import { PROBLEM_LABEL, STATUS_LABEL } from '../labels';
import { usePoll } from '../usePoll';
import { c, t } from '../theme';
import type { Job } from '../types';
import { appVersion, privacyUrl, serverHost } from '../config';
import { ErrorText, LargeTitle, NavBar, Pill, Row, Screen, Section, Spinner } from '../ui';

const where = (j: Job) => (j.latitude != null && j.longitude != null ? `${j.latitude.toFixed(4)}, ${j.longitude.toFixed(4)}` : 'Chưa có vị trí');

export function Jobs({ onOpen, onLogout }: { onOpen: (id: string) => void; onLogout: () => void }) {
  const { data, error, refresh } = usePoll(async () => ({ jobs: await api.jobs(), van: await api.myVan().catch(() => null) }), []);
  const [pulling, setPulling] = useState(false);
  const jobs = [...(data?.jobs ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const active = jobs.filter((j) => ACTIVE_STATUSES.has(j.status));
  const done = jobs.filter((j) => !ACTIVE_STATUSES.has(j.status));

  const confirmLogout = () => Alert.alert('Đăng xuất?', 'Bạn sẽ không thấy ca mới trên máy này.', [
    { text: 'Huỷ', style: 'cancel' }, { text: 'Đăng xuất', style: 'destructive', onPress: onLogout },
  ]);

  const item = (j: Job) => (
    <Row key={j.id} onPress={() => onOpen(j.id)} chevron>
      <View style={{ flex: 1, gap: 4 }} accessible accessibilityLabel={`Ca ${j.vehicle.plateNumber}, ${STATUS_LABEL[j.status]}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[t.headline, { color: c.label }]}>{j.vehicle.plateNumber}</Text>
          <Pill text={STATUS_LABEL[j.status]} tone={j.status === 'assigned' ? 'warn' : ACTIVE_STATUSES.has(j.status) ? 'ok' : 'mute'} />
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
      <Section title="Thông tin" footer="Vị trí xe chỉ được gửi khi bạn đang làm ca (trên đường hoặc đã tới nơi) và app đang mở.">
        <Row label="Phiên bản" value={appVersion} />
        <Row label="Máy chủ" value={serverHost} />
        {privacyUrl ? <Row onPress={() => { void Linking.openURL(privacyUrl!); }} chevron><Text style={[t.body, { color: c.tint }]}>Chính sách quyền riêng tư</Text></Row> : null}
      </Section>
    </Screen>
  );
}
