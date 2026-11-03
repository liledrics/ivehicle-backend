import { useRef, useState } from 'react';
import { ActionSheetIOS, Alert, Platform, Text, View } from 'react-native';
import { startingLines, sign, totalOf, validateQuote } from '../quote';
import { LINE_KIND_LABEL, mmss, vnd } from '../labels';
import { c, money, t } from '../theme';
import type { JobDetail, LineKind, Quote, QuoteLine } from '../types';
import { Button, ErrorText, Field, Row, Section, Segmented, haptic } from '../ui';

type Submit = (path: string, body: unknown) => Promise<void>;
const KINDS = Object.keys(LINE_KIND_LABEL) as LineKind[];
const digits = (text: string) => text.replace(/[^0-9]/g, '');

// Chọn loại dòng bằng action sheet của hệ thống (iOS); nền tảng khác thì xoay vòng.
function pickKind(current: LineKind, done: (k: LineKind) => void) {
  if (Platform.OS !== 'ios') return done(KINDS[(KINDS.indexOf(current) + 1) % KINDS.length]!);
  const options = [...KINDS.map((k) => LINE_KIND_LABEL[k]), 'Huỷ'];
  ActionSheetIOS.showActionSheetWithOptions({ options, cancelButtonIndex: options.length - 1, title: 'Loại khoản' }, (i) => {
    const k = KINDS[i];
    if (k) done(k);
  });
}

function useSend(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await run(); haptic.success(); } catch (e) { haptic.error(); setError((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, error, setError, send };
}

export function NoteForm({ submitLabel, onSubmit }: { submitLabel: string; onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const { busy, error, send } = useSend(() => onSubmit(note.trim()));
  return (
    <View>
      <Field label="Lý do (điều phối sẽ thấy)" value={note} onChangeText={setNote} multiline />
      <ErrorText text={error} />
      <Button label={submitLabel} tone="destructive" busy={busy} disabled={!note.trim()} onPress={send} />
    </View>
  );
}

export function QuoteForm({ job, quotes, submit }: { job: JobDetail; quotes: Quote[]; submit: Submit }) {
  const [kind, setKind] = useState<'service' | 'transport'>('service');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<{ label: string; kind: LineKind; amount: string }[]>(() => {
    const start = startingLines(quotes);
    return (start.length ? start : [{ label: '', kind: 'labor' as LineKind, amount: 0 }]).map((l) => ({ ...l, amount: String(Math.abs(l.amount)) }));
  });
  const parsed: QuoteLine[] = lines.map((l) => ({ label: l.label, kind: l.kind, amount: sign(l.kind, Number(l.amount || 0)) }));
  const revising = quotes.some((q) => q.status === 'approved' || q.status === 'proposed');
  const { busy, error, setError, send } = useSend(async () => {
    const problem = validateQuote(kind, destination, parsed);
    if (problem) throw new Error(problem);
    await submit(`/jobs/${job.id}/quotes`, {
      kind, destination: kind === 'transport' ? destination.trim() : undefined, note: note.trim() || undefined,
      lines: parsed.map((l) => ({ ...l, label: l.label.trim() })),
    });
  });
  const set = (i: number, patch: Partial<(typeof lines)[number]>) => { setError(null); setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l))); };

  return (
    <View>
      {revising ? (
        <Text style={[t.subhead, { color: c.secondary, marginBottom: 14 }]}>
          Báo giá mới thay báo giá cũ. Giữ lại các dòng đã tính; khoản không thu nữa thì thêm dòng "Miễn" (app tự đổi thành số âm).
        </Text>
      ) : null}
      <Segmented options={[['service', 'Sửa tại chỗ'], ['transport', 'Vận chuyển']] as const} value={kind} onChange={setKind} />
      {kind === 'transport' ? <Field label="Điểm đến" value={destination} onChangeText={setDestination} /> : null}

      {lines.map((l, i) => (
        <View key={i} style={{ marginBottom: 18 }}>
          <Field label={`Khoản ${i + 1}`} value={l.label} onChangeText={(label) => set(i, { label })} placeholder="Nội dung" />
          <Field label={l.kind === 'waived' ? 'Số tiền được miễn (đ)' : 'Số tiền (đ)'} value={l.amount} keyboardType="number-pad" onChangeText={(x) => set(i, { amount: digits(x) })} />
          <Section compact>
            <Row label="Loại" value={LINE_KIND_LABEL[l.kind]} chevron onPress={() => pickKind(l.kind, (k) => set(i, { kind: k }))} />
            {lines.length > 1 ? (
              <Row onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))}>
                <Text style={[t.body, { color: c.red }]}>Xoá khoản này</Text>
              </Row>
            ) : null}
          </Section>
        </View>
      ))}
      <Button label="Thêm khoản" tone="tinted" onPress={() => setLines((ls) => [...ls, { label: '', kind: 'labor', amount: '0' }])} />
      <View style={{ height: 14 }} />
      <Field label="Ghi chú cho khách (không bắt buộc)" value={note} onChangeText={setNote} multiline />
      <Section compact>
        <Row label="Tổng cộng" value={vnd(totalOf(parsed))} tabular />
      </Section>
      <View style={{ height: 16 }} />
      <ErrorText text={error} />
      <Button label="Gửi báo giá cho khách" busy={busy} onPress={send} />
    </View>
  );
}

export function ResultForm({ job, submit }: { job: JobDetail; submit: Submit }) {
  const towing = job.status === 'transporting';
  const options = (towing ? [['towed', 'Đã bàn giao xe']] : [['fixed_onsite', 'Đã sửa xong'], ['temp_support', 'Hỗ trợ tạm']]) as readonly (readonly [string, string])[];
  const [outcome, setOutcome] = useState<string>(options[0]![0]);
  const [note, setNote] = useState('');
  const needNote = outcome !== 'fixed_onsite';
  const { busy, error, send } = useSend(() => submit(`/jobs/${job.id}/result`, { outcome, note: note.trim() || undefined }));
  const confirm = () => Alert.alert('Gửi kết quả cho khách?', 'Khách sẽ được yêu cầu nghiệm thu. Bạn không sửa được sau khi gửi.', [
    { text: 'Xem lại', style: 'cancel' }, { text: 'Gửi', onPress: send },
  ]);
  return (
    <View>
      {options.length > 1 ? <Segmented options={options} value={outcome} onChange={setOutcome} /> : <Text style={[t.headline, { color: c.label, marginBottom: 14 }]}>{options[0]![1]}</Text>}
      <Field
        label={towing ? 'Nơi giao, người nhận, giờ giao' : needNote ? 'Giới hạn còn lại và khuyến nghị' : 'Ghi chú (không bắt buộc)'}
        value={note} onChangeText={setNote} multiline
      />
      <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }]}>Ca chỉ hoàn tất sau khi khách nghiệm thu.</Text>
      <ErrorText text={error} />
      <Button label="Gửi kết quả" busy={busy} disabled={needNote && !note.trim()} onPress={confirm} />
    </View>
  );
}

export function PaymentForm({ job, submit }: { job: JobDetail; submit: Submit }) {
  const remaining = Math.max((job.amount_due ?? 0) - job.amount_paid, 0);
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash');
  // Mã giao dịch sinh một lần khi mở form: gửi hai lần vẫn chỉ ghi một dòng (server chống trùng theo mã này).
  const ref0 = useRef(`${job.code}-${Date.now().toString(36)}`);
  const [ref, setRef] = useState(ref0.current);
  const { busy, error, send } = useSend(() => submit(`/jobs/${job.id}/payments`, { amount: Number(amount), method, external_ref: ref.trim() }));
  return (
    <View>
      <Section compact>
        <Row label="Cần thu" value={vnd(job.amount_due ?? 0)} tabular />
        <Row label="Đã thu" value={vnd(job.amount_paid)} tabular />
      </Section>
      <View style={{ height: 22 }} />
      <Field label="Số tiền thu lần này (đ)" value={amount} keyboardType="number-pad" onChangeText={(x) => setAmount(digits(x))} />
      <Segmented options={[['cash', 'Tiền mặt'], ['transfer', 'Chuyển khoản']] as const} value={method} onChange={setMethod} />
      <Field label="Mã biên nhận / giao dịch" value={ref} onChangeText={setRef} autoCapitalize="none" autoCorrect={false} />
      <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }, money]}>Gửi lại cùng mã sẽ không ghi trùng.</Text>
      <ErrorText text={error} />
      <Button label="Ghi nhận thu tiền" busy={busy} disabled={!Number(amount) || !ref.trim()} onPress={send} />
    </View>
  );
}

export { mmss };
