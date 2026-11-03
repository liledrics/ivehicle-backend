import { Alert, RefreshControl, Text, View } from 'react-native';
import { api } from '../api';
import { ACTIVE_STATUSES } from '../actions';
import { STATUS_LABEL, SYMPTOM_LABEL } from '../labels';
import { usePoll } from '../usePoll';
import { c, t } from '../theme';
import type { Job } from '../types';
import { ErrorText, LargeTitle, NavBar, Pill, Row, Screen, Section, Spinner } from '../ui';
import { useState } from 'react';

const where = (j: Job) => j.address ?? (j.lat != null ? `${j.lat.toFixed(4)}, ${j.lng?.toFixed(4)}` : 'Chưa có vị trí');

export function Jobs({ onOpen, onLogout }: { onOpen: (id: string) => void; onLogout: () => void }) {
  const { data, error, refresh } = usePoll(() => api.jobs(), []);
  const [pulling, setPulling] = useState(false);
  const jobs = [...(data ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const active = jobs.filter((j) => ACTIVE_STATUSES.has(j.status));
  const done = jobs.filter((j) => !ACTIVE_STATUSES.has(j.status));

  const confirmLogout = () => Alert.alert('Đăng xuất?', 'Bạn sẽ không nhận được lời mời ca mới trên máy này.', [
    { text: 'Huỷ', style: 'cancel' }, { text: 'Đăng xuất', style: 'destructive', onPress: onLogout },
  ]);

  const item = (j: Job) => (
    <Row key={j.id} onPress={() => onOpen(j.id)} chevron>
      <View style={{ flex: 1, gap: 4 }} accessible accessibilityLabel={`Ca ${j.code}, ${STATUS_LABEL[j.status]}`}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Text style={[t.headline, { color: c.label }]}>{j.code}</Text>
          <Pill text={STATUS_LABEL[j.status]} tone={j.status === 'confirming_team' || j.status === 'assigned' ? 'warn' : ACTIVE_STATUSES.has(j.status) ? 'ok' : 'mute'} />
        </View>
        <Text style={[t.subhead, { color: c.label }]}>{SYMPTOM_LABEL[j.symptom] ?? j.symptom}{j.vehicle_kind ? ` · ${j.vehicle_kind === 'car' ? 'Ô tô' : 'Xe máy'}` : ''}</Text>
        <Text style={[t.footnote, { color: c.secondary }]} numberOfLines={1}>{where(j)}</Text>
        {j.urgency === 'immediate' ? <Text style={[t.footnote, { color: c.red, fontWeight: '600' }]}>Nguy cơ tức thời, nghe điều phối trước</Text> : null}
      </View>
    </Row>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={pulling} onRefresh={async () => { setPulling(true); await refresh(); setPulling(false); }} />}>
      <NavBar action="Đăng xuất" onAction={confirmLogout} />
      <LargeTitle>Ca của xe bạn</LargeTitle>
      <ErrorText text={error} />
      {!data ? <Spinner label="Đang tải ca…" /> : jobs.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: 64, gap: 6 }}>
          <Text style={[t.headline, { color: c.label }]}>Chưa có ca nào</Text>
          <Text style={[t.subhead, { color: c.secondary, textAlign: 'center' }]}>Khi điều phối gán ca cho xe của bạn, ca sẽ hiện ở đây. Kéo xuống để làm mới.</Text>
        </View>
      ) : (
        <>
          {active.length ? <Section title="Đang làm">{active.map(item)}</Section> : null}
          {done.length ? <Section title="Đã kết thúc">{done.map(item)}</Section> : null}
        </>
      )}
    </Screen>
  );
}
