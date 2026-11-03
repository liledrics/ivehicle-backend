import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Image, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError, api, photoSource } from '../api';
import { ACTIVE_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, type ActionId } from '../actions';
import { HINT, PROBLEM_LABEL, STATUS_LABEL, vnd } from '../labels';
import { pickPhoto } from '../photo';
import { c, t } from '../theme';
import { usePoll } from '../usePoll';
import { ActionBar, Button, ErrorText, LargeTitle, NavBar, Notice, Pill, Row, Screen, Section, Sheet, Spinner, haptic } from '../ui';
import { CompleteForm, PartsForm } from './Forms';
import type { StockItem } from '../types';

type Form = 'complete' | 'parts' | null;

export function JobDetailScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const { data: job, error, refresh } = usePoll(() => api.job(id), [id]);
  const [form, setForm] = useState<Form>(null);
  const [stock, setStock] = useState<StockItem[] | null>(null);
  const [busy, setBusy] = useState<ActionId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [gpsWarn, setGpsWarn] = useState<string | null>(null);
  const [barHeight, setBarHeight] = useState(0);

  const sharing = !!job && SHARE_LOCATION_STATUSES.has(job.status);

  // Gửi vị trí xe cho khách khi đã nhận ca (backend chỉ cho khách thấy ở en_route và on_site). Lỗi chỉ báo, không chặn thao tác khác.
  useEffect(() => {
    if (!sharing) return;
    let stop = false;
    const send = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') return setGpsWarn('Chưa có quyền vị trí. Bật quyền vị trí cho app trong Cài đặt để khách thấy xe của bạn.');
        const p = await Location.getCurrentPositionAsync({});
        if (stop) return;
        await api.location(p.coords.latitude, p.coords.longitude);
        setGpsWarn(null);
      } catch (e) {
        if (!stop) setGpsWarn(e instanceof ApiError && e.status === 409 ? e.message : 'Chưa lấy được vị trí xe để gửi cho khách. Kiểm tra tín hiệu GPS.');
      }
    };
    void send();
    const timer = setInterval(() => { void send(); }, 15000);
    return () => { stop = true; clearInterval(timer); };
  }, [sharing]);

  async function run(actionId: ActionId, fn: () => Promise<unknown>) {
    setBusy(actionId); setActionError(null);
    try { await fn(); haptic.success(); await refresh(); } catch (e) { haptic.error(); setActionError(e instanceof Error ? e.message : 'Không thực hiện được'); await refresh(); } finally { setBusy(null); }
  }
  async function takePhoto() {
    const photo = await pickPhoto();
    if (photo) await api.uploadPhoto(id, photo.blob, photo.contentType);
  }
  async function perform(a: ActionId) {
    if (a === 'accept') return run(a, () => api.accept(id));
    if (a === 'on_site') return run(a, () => api.onSite(id));
    if (a === 'photo') return run(a, takePhoto);
    if (a === 'parts') {
      setForm('parts'); setStock(null);
      try { setStock(await api.stock()); } catch (e) { setForm(null); setActionError(e instanceof Error ? e.message : 'Không tải được kho trên xe'); }
      return;
    }
    setForm('complete');
  }

  const where = job && job.latitude != null && job.longitude != null ? `${job.latitude},${job.longitude}` : null;
  const actions = job ? actionsFor(job.status) : [];
  const openMaps = () => {
    const q = encodeURIComponent(String(where));
    void Linking.openURL(Platform.OS === 'ios' ? `maps://?q=${q}` : `geo:0,0?q=${q}`);
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottom={barHeight}>
        <NavBar back="Ca của bạn" onBack={onBack} />
        <ErrorText text={error} />
        {!job ? <Spinner label="Đang tải ca…" /> : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <LargeTitle>{job.vehicle.plateNumber}</LargeTitle>
              <Pill text={STATUS_LABEL[job.status]} tone={job.status === 'assigned' ? 'warn' : ACTIVE_STATUSES.has(job.status) ? 'ok' : 'mute'} />
            </View>
            {HINT[job.status] ? <Text style={[t.body, { color: c.secondary, marginTop: 8 }]}>{HINT[job.status]}</Text> : null}
            {job.problem === 'accident' ? <Notice tone="danger">Va chạm: ưu tiên an toàn, nghe điều phối trước khi làm.</Notice> : null}
            {gpsWarn ? <Notice tone="warn">{gpsWarn}</Notice> : null}

            <Section title="Sự cố">
              <Row label="Vấn đề" value={PROBLEM_LABEL[job.problem] ?? job.problem} />
              <Row label="Xe" value={[job.vehicle.manufacturer, job.vehicle.model].filter(Boolean).join(' ') || '—'} />
              <Row label="Quãng đường" value={`${job.distanceKm.toFixed(1)} km${job.branch ? ` · ${job.branch.name}` : ''}`} tabular />
              {job.afterHours ? <Row label="Ngoài giờ" value="Có phụ phí 22:00–06:00" /> : null}
              {where ? <Row onPress={openMaps} chevron><Text style={[t.body, { color: c.tint }]}>Mở bản đồ dẫn đường</Text></Row> : null}
            </Section>

            <Section title="Chi phí">
              <Row label="Ước tính cứu hộ" value={vnd(job.estimateVnd)} tabular />
              {job.parts.map((p) => <Row key={p.id} label={`${p.name} × ${p.quantity}`} value={vnd(p.totalVnd)} tabular />)}
              {job.parts.length ? <Row label="Phụ tùng" value={vnd(job.partsTotalVnd)} tabular /> : null}
            </Section>

            {job.photos.length ? (
              <Section title={`Ảnh hiện trường (${job.photos.length})`}>
                <Row>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {job.photos.map((p) => (
                      <Image key={p.id} source={photoSource(job.id, p.id)} accessibilityLabel="Ảnh hiện trường" style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: c.field as string }} />
                    ))}
                  </ScrollView>
                </Row>
              </Section>
            ) : null}

            <Section title="Lịch sử">
              {[...job.events].reverse().map((e, i) => (
                <Row key={i} label={STATUS_LABEL[e.status] + (e.note ? ` — ${e.note}` : '')} value={new Date(e.occurredAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} tabular />
              ))}
            </Section>
          </>
        )}
      </Screen>

      {actions.length ? (
        <ActionBar onHeight={setBarHeight}>
          <ErrorText text={actionError} />
          {actions.map((a) => (
            <Button key={a.id} label={a.label} tone={a.tone === 'secondary' ? 'tinted' : 'primary'} busy={busy === a.id} disabled={busy !== null} onPress={() => { void perform(a.id); }} />
          ))}
        </ActionBar>
      ) : null}

      {form && job ? (
        <Sheet title={form === 'complete' ? 'Hoàn tất cứu hộ' : 'Phụ tùng đã dùng'} onClose={() => setForm(null)}>
          {form === 'complete'
            ? <CompleteForm onSubmit={async (note) => { await api.complete(id, note || undefined); setForm(null); await refresh(); }} />
            : <PartsForm stock={stock} onSubmit={async (partId, quantity) => { await api.addPart(id, partId, quantity); setForm(null); await refresh(); }} />}
        </Sheet>
      ) : null}
    </View>
  );
}

