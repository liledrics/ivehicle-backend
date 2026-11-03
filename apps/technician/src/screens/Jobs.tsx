import { FlatList, Pressable, Text, View } from 'react-native';
import { api } from '../api';
import { ACTIVE_STATUSES } from '../actions';
import { STATUS_LABEL, SYMPTOM_LABEL } from '../labels';
import { usePoll } from '../usePoll';
import { Button, Card, ErrorText, Pill, s } from '../ui';

export function Jobs({ onOpen, onLogout }: { onOpen: (id: string) => void; onLogout: () => void }) {
  const { data, error } = usePoll(() => api.jobs(), []);
  // Ca đang làm lên trước, mới nhất trước.
  const items = [...(data ?? [])].sort((a, b) =>
    Number(ACTIVE_STATUSES.has(b.status)) - Number(ACTIVE_STATUSES.has(a.status)) || b.created_at.localeCompare(a.created_at));

  return (
    <View style={s.screen}>
      <View style={s.row}>
        <Text style={s.h1}>Ca của xe bạn</Text>
        <Button label="Thoát" tone="secondary" onPress={onLogout} />
      </View>
      <ErrorText text={error} />
      <FlatList
        data={items} keyExtractor={(j) => j.id}
        ListEmptyComponent={data ? <Text style={s.mute}>Chưa có ca nào được gán cho xe của bạn.</Text> : undefined}
        renderItem={({ item: j }) => (
          <Pressable accessibilityRole="button" accessibilityLabel={`Ca ${j.code}`} onPress={() => onOpen(j.id)}>
            <Card>
              <View style={s.row}>
                <Text style={s.h2}>{j.code}</Text>
                <Pill text={STATUS_LABEL[j.status]} tone={j.status === 'confirming_team' ? 'warn' : ACTIVE_STATUSES.has(j.status) ? 'ok' : 'mute'} />
              </View>
              <Text style={s.text}>{SYMPTOM_LABEL[j.symptom] ?? j.symptom}{j.vehicle_kind ? ` · ${j.vehicle_kind === 'car' ? 'Ô tô' : 'Xe máy'}` : ''}</Text>
              <Text style={s.mute}>{j.address ?? (j.lat != null ? `${j.lat.toFixed(5)}, ${j.lng?.toFixed(5)}` : 'Chưa có vị trí')}</Text>
              {j.urgency === 'immediate' ? <Text style={{ color: '#c62828', fontWeight: '700' }}>Nguy cơ tức thời, nghe điều phối</Text> : null}
            </Card>
          </Pressable>
        )}
      />
    </View>
  );
}
