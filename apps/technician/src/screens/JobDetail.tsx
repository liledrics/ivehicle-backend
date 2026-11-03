import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking, Platform, Text, View } from 'react-native';
import { ApiError, api } from '../api';
import { ACTIVE_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, type ActionId } from '../actions';
import { HINT, STATUS_LABEL, SYMPTOM_LABEL, mmss, vnd } from '../labels';
import { c, money, t } from '../theme';
import { usePoll } from '../usePoll';
import { ActionBar, Button, ErrorText, LargeTitle, NavBar, Notice, Pill, Row, Screen, Section, Sheet, Spinner, haptic } from '../ui';
import { NoteForm, PaymentForm, QuoteForm, ResultForm } from './Forms';

type Form = 'quote' | 'result' | 'payment' | 'decline_offer' | 'reject' | null;
const SHEET_TITLE: Record<Exclude<Form, null>, string> = {
  quote: 'Báo giá', result: 'Kết quả xử lý', payment: 'Thu tiền', decline_offer: 'Từ chối ca', reject: 'Từ chối ca',
};

export function JobDetailScreen({ id, vehicleId, onBack }: { id: string; vehicleId: string | null; onBack: () => void }) {
  const { data, error, refresh } = usePoll(async () => {
    const job = await api.job(id);
    const [offer, quotes] = await Promise.all([job.status === 'confirming_team' ? api.offer(id) : null, api.quotes(id)]);
    return { job, offer, quotes };
  }, [id]);
  const [form, setForm] = useState<Form>(null);
  const [busy, setBusy] = useState<ActionId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [gpsWarn, setGpsWarn] = useState(false);
  const [barHeight, setBarHeight] = useState(0);

  const job = data?.job;
  const sharing = !!job && SHARE_LOCATION_STATUSES.has(job.status);

  // Gửi vị trí xe cho khách khi đã nhận ca; không có quyền vị trí thì báo, không chặn thao tác khác.
  useEffect(() => {
    if (!sharing || !vehicleId) return;
    let stop = false;
    const send = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (perm.status !== 'granted') return setGpsWarn(true);
        const p = await Location.getCurrentPositionAsync({});
        if (!stop) { await api.location(vehicleId, p.coords.latitude, p.coords.longitude); setGpsWarn(false); }
      } catch { if (!stop) setGpsWarn(true); }
    };
    void send();
    const timer = setInterval(() => { void send(); }, 15000);
    return () => { stop = true; clearInterval(timer); };
  }, [sharing, vehicleId]);

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);

  async function post(path: string, body?: unknown) {
    await api.post(path, body);
    setForm(null); setActionError(null);
    await refresh();
  }
  async function run(actionId: ActionId, fn: () => Promise<void>) {
    setBusy(actionId); setActionError(null);
    try { await fn(); haptic.success(); } catch (e) { haptic.error(); setActionError(e instanceof ApiError ? e.message : 'Không thực hiện được'); await refresh(); } finally { setBusy(null); }
  }
  function perform(a: ActionId) {
    if (!job) return;
    if (a === 'quote' || a === 'result' || a === 'payment' || a === 'decline_offer' || a === 'reject') return setForm(a);
    if (a === 'confirm_offer') return void run(a, () => post(`/offers/${data!.offer!.id}/confirm`));
    if (a === 'accept') return void run(a, () => post(`/jobs/${id}/accept`));
    void run(a, () => post(`/jobs/${id}/status`, { status: a }));
  }

  const teamLeft = data?.offer?.team_expires_at ? Math.max(Math.round((Date.parse(data.offer.team_expires_at) - now) / 1000), 0) : null;
  const where = job && (job.lat != null && job.lng != null ? `${job.lat},${job.lng}` : job.address);
  const actions = job ? actionsFor(job) : [];
  const latest = data?.quotes[0];
  const openMaps = () => {
    const q = encodeURIComponent(String(where));
    void Linking.openURL(Platform.OS === 'ios' ? `maps://?q=${q}` : `geo:0,0?q=${q}`);
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottom={barHeight}>
        <NavBar back="Ca của xe bạn" onBack={onBack} />
        <ErrorText text={error} />
        {!job ? <Spinner label="Đang tải ca…" /> : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <LargeTitle>{job.code}</LargeTitle>
              <Pill text={STATUS_LABEL[job.status]} tone={job.status === 'confirming_team' || job.status === 'assigned' ? 'warn' : ACTIVE_STATUSES.has(job.status) ? 'ok' : 'mute'} />
            </View>
            {HINT[job.status] ? <Text style={[t.body, { color: c.secondary, marginTop: 8 }]}>{HINT[job.status]}</Text> : null}
            {job.urgency === 'immediate' ? <Notice tone="danger">Nguy cơ tức thời: nghe điều phối trước khi làm.</Notice> : null}
            {gpsWarn ? <Notice tone="warn">Chưa lấy được vị trí xe để gửi cho khách. Kiểm tra quyền vị trí của app và tín hiệu GPS.</Notice> : null}

            {job.status === 'confirming_team' && data?.offer ? (
              <Section title="Lời mời nhận ca">
                <Row label="ETA khách đang thấy" value={data.offer.eta_minutes != null ? `${data.offer.eta_minutes} phút` : 'Chưa xác định'} tabular />
                <Row>
                  <Text style={[t.body, { color: c.label }]}>Còn lại</Text>
                  <Text accessibilityLiveRegion={teamLeft != null && teamLeft <= 10 ? 'polite' : 'none'} style={[t.title, money, { color: (teamLeft ?? 99) <= 30 ? c.red : c.label }]}>
                    {teamLeft === 0 ? 'Đã hết hạn' : mmss(teamLeft ?? 0)}
                  </Text>
                </Row>
              </Section>
            ) : null}

            <Section title="Xe và vị trí">
              <Row label="Sự cố" value={SYMPTOM_LABEL[job.symptom] ?? job.symptom} />
              <Row label="Xe" value={[job.vehicle_make, job.vehicle_model, job.vehicle_plate].filter(Boolean).join(' ') || (job.vehicle_kind === 'car' ? 'Ô tô' : 'Xe máy')} />
              {job.description ? <Row label="Khách mô tả" value={job.description} /> : null}
              <Row label="Địa điểm" value={job.address ?? (where ? String(where) : 'Chưa có, hỏi điều phối')} />
              {where ? <Row onPress={openMaps} chevron><Text style={[t.body, { color: c.tint }]}>Mở bản đồ dẫn đường</Text></Row> : null}
            </Section>

            {latest || job.amount_due != null ? (
              <Section title="Chi phí">
                {latest ? <Row label={`Báo giá v${latest.version}`} value={vnd(latest.total_amount)} tabular /> : null}
                {latest ? <Row label="Trạng thái báo giá" value={{ proposed: 'Chờ khách duyệt', approved: 'Khách đã duyệt', rejected: 'Khách từ chối', superseded: 'Đã bị thay' }[latest.status]} /> : null}
                {job.amount_due != null ? <Row label="Cần thu" value={vnd(job.amount_due)} tabular /> : null}
                {job.amount_due != null ? <Row label="Đã thu" value={vnd(job.amount_paid)} tabular /> : null}
              </Section>
            ) : null}

            <Section title="Lịch sử">
              {[...job.events].reverse().slice(0, 8).map((e) => (
                <Row key={e.id} label={STATUS_LABEL[e.to_status]} value={new Date(e.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })} tabular />
              ))}
            </Section>
          </>
        )}
      </Screen>

      {actions.length ? (
        <ActionBar onHeight={setBarHeight}>
          <ErrorText text={actionError} />
          {actions.map((a) => (
            <Button
              key={a.id} label={a.label} tone={a.tone === 'danger' ? 'destructive' : a.tone === 'secondary' ? 'tinted' : 'primary'}
              busy={busy === a.id} disabled={busy !== null || (a.id === 'confirm_offer' && (!data?.offer || teamLeft === 0))}
              onPress={() => perform(a.id)}
            />
          ))}
        </ActionBar>
      ) : null}

      {form && job ? (
        <Sheet title={SHEET_TITLE[form]} onClose={() => setForm(null)}>
          {form === 'quote' ? <QuoteForm job={job} quotes={data!.quotes} submit={post} />
            : form === 'result' ? <ResultForm job={job} submit={post} />
            : form === 'payment' ? <PaymentForm job={job} submit={post} />
            : form === 'decline_offer' ? <NoteForm submitLabel="Từ chối ca" onSubmit={(note) => post(`/offers/${data!.offer!.id}/decline`, { note })} />
            : <NoteForm submitLabel="Từ chối ca" onSubmit={(note) => post(`/jobs/${id}/reject`, { note })} />}
        </Sheet>
      ) : null}
    </View>
  );
}

