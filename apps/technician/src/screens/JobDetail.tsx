import * as Location from 'expo-location';
import { useEffect, useState } from 'react';
import { Linking, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError, api } from '../api';
import { ACTIVE_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, type ActionId } from '../actions';
import { STATUS_LABEL, SYMPTOM_LABEL, vnd } from '../labels';
import { usePoll } from '../usePoll';
import { Button, Card, ErrorText, Pill, s } from '../ui';
import { NoteForm, PaymentForm, QuoteForm, ResultForm } from './Forms';

type Form = 'quote' | 'result' | 'payment' | 'decline_offer' | 'reject' | null;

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

  const job = data?.job;
  const active = !!job && ACTIVE_STATUSES.has(job.status);
  const sharing = !!job && SHARE_LOCATION_STATUSES.has(job.status);

  // Gửi vị trí xe cho khách khi ca đang làm; không có quyền vị trí thì báo, không chặn thao tác khác.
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
    const t = setInterval(() => { void send(); }, 15000);
    return () => { stop = true; clearInterval(t); };
  }, [sharing, vehicleId]);

  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  async function post(path: string, body?: unknown) {
    await api.post(path, body);
    setForm(null); setActionError(null);
    await refresh();
  }
  async function run(actionId: ActionId, fn: () => Promise<void>) {
    setBusy(actionId); setActionError(null);
    try { await fn(); } catch (e) { setActionError(e instanceof ApiError ? e.message : 'Không thực hiện được'); await refresh(); } finally { setBusy(null); }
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

  return (
    <ScrollView style={s.screen} contentContainerStyle={{ paddingBottom: 48 }}>
      <Button label="‹ Danh sách ca" tone="secondary" onPress={onBack} />
      <ErrorText text={error} />
      {!job ? <Text style={s.mute}>Đang tải…</Text> : (
        <>
          <View style={s.row}>
            <Text style={s.h1}>{job.code}</Text>
            <Pill text={STATUS_LABEL[job.status]} tone={job.status === 'confirming_team' ? 'warn' : active ? 'ok' : 'mute'} />
          </View>
          {job.urgency === 'immediate' ? <Text style={{ color: '#c62828', fontWeight: '700', marginBottom: 8 }}>Nguy cơ tức thời: nghe điều phối trước khi làm.</Text> : null}
          {gpsWarn ? <Text style={{ color: '#b45309', marginBottom: 8 }}>Chưa gửi được vị trí xe cho khách. Bật quyền vị trí cho app.</Text> : null}

          {form === null ? (
            <>
              {job.status === 'confirming_team' && data?.offer ? (
                <Card>
                  <Text style={s.h2}>Lời mời nhận ca</Text>
                  <Text style={s.text}>ETA khách thấy: {data.offer.eta_minutes != null ? `${data.offer.eta_minutes} phút` : 'chưa xác định'}</Text>
                  <Text style={{ fontSize: 22, fontWeight: '700', color: teamLeft === 0 ? '#c62828' : '#14181f' }}>
                    {teamLeft === 0 ? 'Đã hết hạn' : `Còn ${teamLeft} giây`}
                  </Text>
                </Card>
              ) : null}

              <Card>
                <Text style={s.text}>{SYMPTOM_LABEL[job.symptom] ?? job.symptom}</Text>
                {job.description ? <Text style={s.mute}>{job.description}</Text> : null}
                <Text style={s.mute}>{[job.vehicle_make, job.vehicle_model, job.vehicle_plate].filter(Boolean).join(' · ') || (job.vehicle_kind === 'car' ? 'Ô tô' : 'Xe máy')}</Text>
                <Text style={s.mute}>{job.address ?? (where ? `${where}` : 'Chưa có vị trí, hỏi điều phối')}</Text>
                {where ? (
                  <>
                  <View style={{ height: 10 }} />
                  <Button label="Mở bản đồ dẫn đường" tone="secondary" onPress={() => {
                    const q = encodeURIComponent(String(where));
                    void Linking.openURL(Platform.OS === 'ios' ? `maps://?q=${q}` : `geo:0,0?q=${q}`);
                  }} />
                  </>
                ) : null}
              </Card>

              {job.amount_due != null ? (
                <Card>
                  <Text style={s.text}>Cần thu {vnd(job.amount_due)} · đã thu {vnd(job.amount_paid)}</Text>
                  <Pill text={{ not_due: 'Chưa đến hạn', pending: 'Chờ thu', paid: 'Đã thu đủ', reconciling: 'Chờ đối soát' }[job.payment_status]} tone={job.payment_status === 'paid' ? 'ok' : 'warn'} />
                </Card>
              ) : null}

              {data!.quotes[0] ? (
                <Card>
                  <Text style={s.h2}>Báo giá v{data!.quotes[0].version}: {vnd(data!.quotes[0].total_amount)}</Text>
                  <Pill text={{ proposed: 'Chờ khách duyệt', approved: 'Khách đã duyệt', rejected: 'Khách từ chối', superseded: 'Đã bị thay' }[data!.quotes[0].status]} tone={data!.quotes[0].status === 'approved' ? 'ok' : data!.quotes[0].status === 'rejected' ? 'danger' : 'warn'} />
                </Card>
              ) : null}

              <ErrorText text={actionError} />
              {actionsFor(job).map((a) => (
                <Button key={a.id} label={a.label} tone={a.tone} busy={busy === a.id} disabled={busy !== null || (a.id === 'confirm_offer' && !data?.offer)} onPress={() => perform(a.id)} />
              ))}

              <Card>
                <Text style={s.h2}>Lịch sử</Text>
                {[...job.events].reverse().slice(0, 8).map((e) => (
                  <Text key={e.id} style={s.mute}>{new Date(e.created_at).toLocaleTimeString('vi-VN')} · {STATUS_LABEL[e.to_status]}{e.note ? ` — ${e.note}` : ''}</Text>
                ))}
              </Card>
            </>
          ) : form === 'quote' ? <QuoteForm job={job} quotes={data!.quotes} submit={post} onCancel={() => setForm(null)} />
            : form === 'result' ? <ResultForm job={job} submit={post} onCancel={() => setForm(null)} />
            : form === 'payment' ? <PaymentForm job={job} submit={post} onCancel={() => setForm(null)} />
            : form === 'decline_offer' ? <NoteForm title="Từ chối ca" submitLabel="Từ chối" onCancel={() => setForm(null)} onSubmit={(note) => post(`/offers/${data!.offer!.id}/decline`, { note })} />
            : <NoteForm title="Từ chối ca" submitLabel="Từ chối" onCancel={() => setForm(null)} onSubmit={(note) => post(`/jobs/${id}/reject`, { note })} />}
        </>
      )}
    </ScrollView>
  );
}
