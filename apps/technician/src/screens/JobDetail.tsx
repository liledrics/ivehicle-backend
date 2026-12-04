import { useEffect, useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Image, Linking, Platform, ScrollView, Text, View } from 'react-native';
import { ApiError, api, photoSource } from '../api';
import { OPEN_STATUSES, SHARE_LOCATION_STATUSES, actionsFor, progressSteps, type ActionId } from '../actions';
import { directionsUrl, distanceMeters, formatDistance, towDestination } from '../geo';
import { CATEGORY_LABEL, HINT, LINE_LABEL, PROBLEM_LABEL, RESOLUTION_LABEL, STATUS_LABEL, vnd } from '../labels';
import { flushPending, sendOrQueue } from '../offline';
import { pickPhoto } from '../photo';
import { MapPanel } from '../MapPanel';
import { sendSos } from '../sos';
import { c, t } from '../theme';
import { currentPosition, startTracking, stopTracking, type TrackingMode } from '../tracking';
import { usePoll } from '../usePoll';
import { ActionBar, Button, ErrorText, LargeTitle, NavBar, Notice, Pill, Row, Screen, Section, Sheet, Spinner, haptic } from '../ui';
import { ArriveForm, DiagnosisForm, VerifyForm, PartsForm, PaymentForm, QuoteForm, ReasonForm, ResultForm, ReturnPartForm } from './Forms';
import type { Branch, Coords, Job, PhotoStage, StockItem } from '../types';

type Form = 'decline' | 'arrive' | 'verify' | 'diagnose' | 'quote' | 'extra_quote' | 'unresolved' | 'parts' | 'return_part' | 'result' | 'payment';
const FORM_TITLE: Record<Form, string> = {
  decline: 'Từ chối ca', arrive: 'Đã đến', verify: 'Xác nhận xe', diagnose: 'Chẩn đoán', quote: 'Báo giá', extra_quote: 'Báo giá bổ sung', unresolved: 'Không xử lý được',
  parts: 'Phụ tùng đã dùng', return_part: 'Hoàn phụ tùng về xe', result: 'Bàn giao cho khách', payment: 'Thu tiền',
};
const STAGE_LABEL: Record<PhotoStage, string> = { before: 'Hiện trạng', during: 'Kiểm tra', after: 'Sau xử lý' };
const QUOTE_STATUS: Record<string, string> = { proposed: 'chờ điều phối', sent: 'chờ khách', approved: 'khách đã duyệt', rejected: 'bị trả lại', superseded: 'đã thay' };
const scene = (job: Job): Coords | null => (job.latitude != null && job.longitude != null ? { latitude: job.latitude, longitude: job.longitude } : null);

export function JobDetailScreen({ id, onBack }: { id: string; onBack: () => void }) {
  const [queueNote, setQueueNote] = useState<string | null>(null);
  // Mỗi lần làm mới: gửi lại các thao tác đã lưu khi mất mạng, rồi tải ca.
  const { data: job, error, refresh } = usePoll(async () => {
    const { left, rejected } = await flushPending();
    setQueueNote(rejected.length ? `Máy chủ không nhận thao tác đã lưu: ${rejected.join('; ')}` : left ? `Còn ${left} thao tác chờ gửi khi có mạng.` : null);
    return api.job(id);
  }, [id]);
  const [form, setForm] = useState<Form | null>(null);
  const [stock, setStock] = useState<StockItem[] | null>(null);
  const [here, setHere] = useState<Coords | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);
  useEffect(() => { api.branches().then(setBranches).catch(() => {}); }, []); // danh sách xưởng, để tìm xưởng kéo xe về
  useEffect(() => { void currentPosition().then((p) => setHere((h) => h ?? p)); }, []); // vị trí cho bản đồ và khoảng cách; nút "Đã đến" vẫn lấy lại vị trí mới
  const [busy, setBusy] = useState<ActionId | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [tracking, setTracking] = useState<TrackingMode | null>(null);
  const [gpsWarn, setGpsWarn] = useState<string | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  const status = useRef(job?.status);
  status.current = job?.status;

  const sharing = !!job && SHARE_LOCATION_STATUSES.has(job.status);
  // Trên đường tới khách: bật gửi vị trí nền; không được thì gửi mỗi 15 giây khi màn hình mở. Tới nơi (hết en_route) thì tắt hẳn.
  useEffect(() => {
    if (!sharing) return;
    let stop = false, timer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      const mode = await startTracking();
      if (stop) return;
      setTracking(mode);
      if (mode === 'denied') return setGpsWarn('Chưa có quyền vị trí. Bật quyền vị trí cho iVehicle trong Cài đặt để khách thấy xe của bạn.');
      const send = async () => {
        const at = await currentPosition();
        if (stop) return;
        if (!at) return setGpsWarn('Chưa lấy được vị trí xe. Kiểm tra tín hiệu GPS.');
        try { await sendOrQueue({ kind: 'location', at }); setGpsWarn(null); } catch (e) { setGpsWarn(e instanceof ApiError ? e.message : 'Không gửi được vị trí xe.'); }
      };
      void send();
      if (mode === 'foreground') timer = setInterval(() => { void send(); }, 15000);
    })();
    return () => {
      stop = true; clearInterval(timer);
      if (status.current && !SHARE_LOCATION_STATUSES.has(status.current)) void stopTracking(); // rời màn hình khi vẫn đang đi thì giữ vị trí nền
    };
  }, [sharing]);

  async function run(a: ActionId, fn: () => Promise<unknown>) {
    setBusy(a); setActionError(null);
    try { await fn(); haptic.success(); } catch (e) { haptic.error(); setActionError(e instanceof Error ? e.message : 'Không thực hiện được'); } finally { setBusy(null); await refresh(); }
  }
  const queued = (result: 'sent' | 'queued') => { if (result === 'queued') setQueueNote('Mất mạng: đã lưu thao tác, sẽ tự gửi khi có mạng.'); };
  async function takePhoto(stage: PhotoStage) {
    const photo = await pickPhoto(stage === 'before' ? 'Ảnh hiện trạng' : stage === 'after' ? 'Ảnh sau xử lý' : 'Ảnh kiểm tra');
    if (photo) await api.uploadPhoto(id, photo.blob, photo.contentType, stage);
  }
  async function openStock(next: Form) {
    setForm(next); setStock(null);
    try { setStock(await api.stock()); } catch (e) { setForm(null); setActionError(e instanceof Error ? e.message : 'Không tải được kho trên xe'); }
  }
  function navigate(to: Coords) {
    const open = (app: 'apple' | 'google') => { void Linking.openURL(directionsUrl(to, app)); };
    if (Platform.OS !== 'ios') return open('google');
    ActionSheetIOS.showActionSheetWithOptions({ title: 'Dẫn đường tới xe khách', options: ['Apple Maps', 'Google Maps', 'Huỷ'], cancelButtonIndex: 2 }, (i) => { if (i === 0) open('apple'); if (i === 1) open('google'); });
  }

  async function perform(a: ActionId) {
    if (!job) return;
    switch (a) {
      case 'accept': return run(a, async () => queued(await sendOrQueue({ kind: 'accept', jobId: id, at: (await currentPosition()) ?? undefined })));
      case 'navigate': { const to = scene(job); if (to) navigate(to); return; }
      case 'arrive': setHere(null); setForm('arrive'); setHere(await currentPosition()); return;
      case 'photo_before': return run(a, () => takePhoto('before'));
      case 'photo_after': return run(a, () => takePhoto('after'));
      case 'photo_check': return run(a, () => takePhoto('during'));
      case 'quote': case 'extra_quote': case 'parts': return openStock(a);
      default: setForm(a);
    }
  }

  const actions = job ? actionsFor(job) : [];
  const [main, ...more] = actions;
  // Thanh đáy chỉ giữ bước chính (và một nút phụ nếu chỉ có một); còn lại gom vào action sheet.
  const showMore = () => {
    const options = [...more.map((x) => x.label), 'Huỷ'];
    const destructiveButtonIndex = more.findIndex((x) => x.tone === 'danger');
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: options.length - 1, ...(destructiveButtonIndex >= 0 ? { destructiveButtonIndex } : {}) }, (i) => { if (i < more.length) void perform(more[i]!.id); });
    } else Alert.alert('Thao tác khác', undefined, [...more.map((x) => ({ text: x.label, onPress: () => { void perform(x.id); } })), { text: 'Huỷ', style: 'cancel' as const }]);
  };
  const to = job ? scene(job) : null;
  const away = to && here ? distanceMeters(here, to) : null;
  const shop = job ? towDestination(job, branches) : null;
  const shopKm = shop && to ? formatDistance(distanceMeters(to, shop)) : null;
  // Ảnh kiểm tra: sau khi nhận ca và trước khi ca kết thúc (máy chủ cũng chặn ca đã kết thúc và quá 20 ảnh).
  const canInspect = !!job && OPEN_STATUSES.has(job.status) && job.status !== 'assigned' && job.photos.length < 20;
  const done = async () => { setForm(null); await refresh(); };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottom={barHeight}>
        <NavBar back="Ca của bạn" onBack={onBack} action="SOS" onAction={sendSos} />
        <ErrorText text={error} />
        {!job ? <Spinner label="Đang tải ca…" /> : (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <LargeTitle>{job.vehicle.plateNumber}</LargeTitle>
              <Pill text={STATUS_LABEL[job.status]} tone={job.status === 'assigned' ? 'warn' : OPEN_STATUSES.has(job.status) ? 'ok' : job.status === 'unresolved' ? 'danger' : 'mute'} />
            </View>
            {HINT[job.status] ? <Text style={[t.body, { color: c.secondary, marginTop: 8 }]}>{HINT[job.status]}</Text> : null}
            {to && OPEN_STATUSES.has(job.status) ? <MapPanel height={200} here={here} label={`Bản đồ: xe khách${away != null ? `, cách bạn ${formatDistance(away)}` : ''}`}
              pins={[{ id: 'scene', coordinate: to, color: 'red', title: `Xe khách · ${job.vehicle.plateNumber}`, description: away != null ? `Cách bạn ${formatDistance(away)} · chạm để dẫn đường` : 'Chạm để dẫn đường', onPress: () => navigate(to) },
                ...(shop ? [{ id: 'shop', coordinate: shop, color: 'purple', title: `Xưởng · ${shop.name}`, description: `${shopKm ? `Cách xe khách ${shopKm} · ` : ''}chạm để dẫn đường`, onPress: () => navigate(shop) }] : [])]} /> : null}
            {job.problem === 'accident' ? <Notice tone="danger">Va chạm: ưu tiên an toàn, nghe điều phối trước khi làm.</Notice> : null}
            {queueNote ? <Notice tone="warn">{queueNote}</Notice> : null}
            {gpsWarn ? <Notice tone="warn">{gpsWarn}</Notice> : null}
            {sharing && tracking === 'foreground' ? <Notice tone="warn">Vị trí chỉ được gửi khi app đang mở. Cho phép &quot;Luôn luôn&quot; trong Cài đặt để gửi cả khi khoá máy.</Notice> : null}

            {OPEN_STATUSES.has(job.status) || job.status === 'completed' ? (
              <Section title="Tiến trình">
                {progressSteps(job).map((s) => (
                  <Row key={s.label} label={`${s.state === 'done' ? '✓' : s.state === 'current' ? '●' : '○'}  ${s.label}`} value={s.state === 'current' ? 'Đang làm' : s.state === 'done' ? 'Xong' : ''} />
                ))}
              </Section>
            ) : null}

            {job.vehicleCheck ? (
              <Section title="Xác nhận xe" footer={job.vehicleCheck.note || undefined}>
                <Row label="Biển số" value={job.vehicleCheck.plateMatches ? 'Khớp' : 'Không khớp'} />
                <Row label="Hãng, mẫu xe" value={job.vehicleCheck.modelMatches ? 'Đúng xe' : 'Khác'} />
                <Row label="An toàn hiện trường" value={job.vehicleCheck.sceneSafe ? 'Đã an toàn' : 'Chưa an toàn'} />
              </Section>
            ) : null}

            <Section title="Sự cố">
              <Row label="Vấn đề" value={PROBLEM_LABEL[job.problem] ?? job.problem} />
              <Row label="Biển số" value={job.vehicle.plateNumber} tabular />
              <Row label="Xe" value={[job.vehicle.manufacturer, job.vehicle.model].filter(Boolean).join(' ') || '—'} />
              <Row label="Quãng đường" value={`${job.distanceKm.toFixed(1)} km${job.branch ? ` · ${job.branch.name}` : ''}`} tabular />
              {job.afterHours ? <Row label="Ngoài giờ" value="Có phụ phí 22:00–06:00" /> : null}
              {job.customer?.phone ? <Row onPress={() => { void Linking.openURL(`tel:${job.customer!.phone}`); }} chevron><Text style={[t.body, { color: c.tint }]}>Gọi khách · {job.customer.displayName}</Text></Row>
                : OPEN_STATUSES.has(job.status) ? <Row label="Gọi khách" value="Khách chưa thêm số" /> : null}
              {to ? <Row onPress={() => navigate(to)} chevron><Text style={[t.body, { color: c.tint }]}>Dẫn đường tới xe khách</Text></Row> : <Row label="Vị trí khách" value="Khách không chia sẻ" />}
            </Section>

            {job.diagnosis ? (
              <Section title="Chẩn đoán">
                <Row label="Nhóm lỗi" value={CATEGORY_LABEL[job.diagnosis.category]} />
                <Row label="Hướng xử lý" value={RESOLUTION_LABEL[job.diagnosis.resolution]} />
                <Row label="Biển số" value={job.diagnosis.plateConfirmed === false ? 'Không khớp' : 'Đúng xe'} />
                <Row><Text style={[t.body, { color: c.label }]}>{job.diagnosis.note}</Text></Row>
                {job.diagnosis.safetyNote ? <Row><Text style={[t.body, { color: c.red }]}>An toàn: {job.diagnosis.safetyNote}</Text></Row> : null}
              </Section>
            ) : null}

            {shop && OPEN_STATUSES.has(job.status) ? (
              <Section title="Kéo về xưởng" footer={job.branch ? 'Xưởng khách đã chọn khi gọi kéo xe.' : 'Xưởng gần xe khách nhất theo đường chim bay. Báo điều phối nếu cần kéo về xưởng khác.'}>
                <Row label="Xưởng" value={shop.name} />
                {shop.address ? <Row label="Địa chỉ" value={shop.address} /> : null}
                {shopKm ? <Row label="Cách xe khách" value={shopKm} tabular /> : null}
                <Row onPress={() => navigate(shop)} chevron><Text style={[t.body, { color: c.tint }]}>Dẫn đường tới xưởng</Text></Row>
              </Section>
            ) : null}

            {job.currentQuote ? (
              <Section title={`Báo giá v${job.currentQuote.version} · ${QUOTE_STATUS[job.currentQuote.status] ?? job.currentQuote.status}`} footer={job.currentQuote.decisionNote || undefined}>
                {job.currentQuote.lines.map((l, i) => <Row key={i} label={`${l.kind === 'part' ? l.title : LINE_LABEL[l.kind]} × ${l.quantity}`} value={vnd(l.quantity * l.unitPriceVnd)} tabular />)}
                <Row label="Tổng" value={vnd(job.currentQuote.totalVnd)} tabular />
              </Section>
            ) : <Section title="Chi phí"><Row label="Ước tính khi khách gọi" value={vnd(job.estimateVnd)} tabular /></Section>}

            {job.parts.length ? (
              <Section title="Phụ tùng đã dùng">
                {job.parts.map((p) => <Row key={p.id} label={`${p.name} × ${p.quantity}`} value={vnd(p.totalVnd)} tabular />)}
                <Row label="Cộng phụ tùng" value={vnd(job.partsTotalVnd)} tabular />
              </Section>
            ) : null}

            {job.amountDueVnd || job.payments.length ? (
              <Section title="Thu tiền">
                <Row label="Phải thu" value={vnd(job.amountDueVnd)} tabular />
                {job.payments.map((p) => <Row key={p.id} label={`${p.method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}${p.confirmedAt ? ' · đã đối soát' : ''}`} value={vnd(p.amountVnd)} tabular />)}
              </Section>
            ) : null}

            {job.photos.length || canInspect ? (
              <Section title={`Ảnh (${job.photos.length})`} footer={canInspect ? 'Chụp lúc kiểm tra xe khi cần ghi lại tình trạng; tối đa 20 ảnh mỗi ca.' : undefined}>
                {canInspect ? <Row onPress={busy ? undefined : () => { void perform('photo_check'); }} chevron><Text style={[t.body, { color: c.tint }]}>{busy === 'photo_check' ? 'Đang gửi ảnh…' : 'Chụp ảnh kiểm tra'}</Text></Row> : null}
                {job.photos.length ? <Row>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    {job.photos.map((p) => (
                      <View key={p.id} style={{ gap: 4 }}>
                        <Image source={photoSource(job.id, p.id)} accessibilityLabel={`Ảnh ${STAGE_LABEL[p.stage]}`} style={{ width: 96, height: 96, borderRadius: 8, backgroundColor: c.field as string }} />
                        <Text style={[t.footnote, { color: c.secondary }]}>{STAGE_LABEL[p.stage]}</Text>
                      </View>
                    ))}
                  </ScrollView>
                </Row> : null}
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

      {main ? (
        <ActionBar onHeight={setBarHeight}>
          <ErrorText text={actionError} />
          <Button label={main.label} tone={main.tone === 'danger' ? 'destructive' : 'primary'} busy={busy === main.id} disabled={busy !== null} onPress={() => { void perform(main.id); }} />
          {more.length === 1 ? <Button label={more[0]!.label} tone={more[0]!.tone === 'danger' ? 'destructive' : 'tinted'} busy={busy === more[0]!.id} disabled={busy !== null} onPress={() => { void perform(more[0]!.id); }} />
            : more.length ? <Button label="Thao tác khác" tone="tinted" disabled={busy !== null} onPress={showMore} /> : null}
        </ActionBar>
      ) : null}

      {form && job ? (
        <Sheet title={FORM_TITLE[form]} onClose={() => setForm(null)}>
          {form === 'decline' ? <ReasonForm label="Lý do từ chối" example="Ví dụ: xe đang hỏng, đang ở ca khác, quá xa." submit="Từ chối ca" destructive onSubmit={async (r) => { await api.decline(id, r); setForm(null); onBack(); }} />
            : form === 'unresolved' ? <ReasonForm label="Vì sao không xử lý được" example="Ví dụ: không liên lạc được khách sau 15 phút; cần đại tu, ngoài phạm vi cứu hộ." submit="Báo không xử lý được" destructive onSubmit={async (r) => { await api.unresolved(id, r, (await currentPosition()) ?? undefined); await done(); }} />
            : form === 'arrive' ? <ArriveForm distance={away} onSubmit={async (note) => { queued(await sendOrQueue({ kind: 'arrive', jobId: id, at: here, ...(note ? { note } : {}) })); await done(); }} />
            : form === 'verify' ? <VerifyForm job={job} onSubmit={async (v) => { await api.vehicleCheck(id, v); await done(); }} />
            : form === 'diagnose' ? <DiagnosisForm job={job} onSubmit={async (d) => { await api.diagnose(id, d); await done(); }} />
            : form === 'quote' || form === 'extra_quote' ? <QuoteForm stock={stock} supplementary={form === 'extra_quote'} onSubmit={async (lines, note) => { await api.quote(id, lines, note); await done(); }} />
            : form === 'parts' ? <PartsForm stock={stock} onSubmit={async (partId, quantity) => { await api.addPart(id, partId, quantity); await done(); }} />
            : form === 'return_part' ? <ReturnPartForm used={job.parts} onSubmit={async (partId, quantity) => { await api.returnPart(id, partId, quantity); await done(); }} />
            : form === 'result' ? <ResultForm onSubmit={async (note) => { queued(await sendOrQueue({ kind: 'result', jobId: id, note, at: (await currentPosition()) ?? undefined })); await done(); }} />
            : <PaymentForm dueVnd={Math.max(0, job.amountDueVnd - job.paidVnd)} onSubmit={async (method, amount, reference) => { await api.payment(id, method, amount, reference); await done(); }} />}
        </Sheet>
      ) : null}
    </View>
  );
}
