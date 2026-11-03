import { useRef, useState } from 'react';
import { Text, View } from 'react-native';
import { startingLines, sign, totalOf, validateQuote } from '../quote';
import { LINE_KIND_LABEL, vnd } from '../labels';
import type { JobDetail, LineKind, Quote, QuoteLine } from '../types';
import { Button, ErrorText, Field, color, s } from '../ui';

type Submit = (path: string, body: unknown) => Promise<void>;
const KINDS = Object.keys(LINE_KIND_LABEL) as LineKind[];
const digits = (t: string) => t.replace(/[^0-9]/g, '');

export function NoteForm({ title, submitLabel, onSubmit, onCancel }: {
  title: string; submitLabel: string; onSubmit: (note: string) => Promise<void>; onCancel: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <View>
      <Text style={s.h2}>{title}</Text>
      <Field label="Lý do" value={note} onChangeText={setNote} multiline />
      <Button label={submitLabel} tone="danger" busy={busy} disabled={!note.trim()} onPress={async () => { setBusy(true); try { await onSubmit(note.trim()); } finally { setBusy(false); } }} />
      <Button label="Quay lại" tone="secondary" onPress={onCancel} />
    </View>
  );
}

export function QuoteForm({ job, quotes, submit, onCancel }: { job: JobDetail; quotes: Quote[]; submit: Submit; onCancel: () => void }) {
  const [kind, setKind] = useState<'service' | 'transport'>('service');
  const [destination, setDestination] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState<{ label: string; kind: LineKind; amount: string }[]>(() => {
    const start = startingLines(quotes);
    return (start.length ? start : [{ label: '', kind: 'labor' as LineKind, amount: 0 }]).map((l) => ({ ...l, amount: String(Math.abs(l.amount)) }));
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsed: QuoteLine[] = lines.map((l) => ({ label: l.label, kind: l.kind, amount: sign(l.kind, Number(l.amount || 0)) }));
  const set = (i: number, patch: Partial<(typeof lines)[number]>) => { setError(null); setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l))); };
  const revising = quotes.some((q) => q.status === 'approved' || q.status === 'proposed');

  async function send() {
    const problem = validateQuote(kind, destination, parsed);
    if (problem) return setError(problem);
    setBusy(true); setError(null);
    try {
      await submit(`/jobs/${job.id}/quotes`, { kind, destination: kind === 'transport' ? destination.trim() : undefined, note: note.trim() || undefined, lines: parsed.map((l) => ({ ...l, label: l.label.trim() })) });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <View>
      <Text style={s.h2}>Báo giá cho khách</Text>
      {revising ? <Text style={[s.mute, { marginBottom: 8 }]}>Báo giá mới thay báo giá cũ. Giữ lại các dòng đã tính; khoản không thu nữa thì thêm dòng "Miễn" (số âm tự động).</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button label="Sửa tại chỗ" tone={kind === 'service' ? 'primary' : 'secondary'} onPress={() => setKind('service')} /></View>
        <View style={{ flex: 1 }}><Button label="Vận chuyển" tone={kind === 'transport' ? 'primary' : 'secondary'} onPress={() => setKind('transport')} /></View>
      </View>
      {kind === 'transport' ? <Field label="Điểm đến" value={destination} onChangeText={setDestination} /> : null}
      {lines.map((l, i) => (
        <View key={i} style={{ marginBottom: 6, padding: 10, borderWidth: 1, borderColor: color.line, borderRadius: 10, backgroundColor: '#fff' }}>
          <Field label={`Dòng ${i + 1}`} value={l.label} onChangeText={(label) => set(i, { label })} />
          <Field label={l.kind === 'waived' ? 'Số tiền được miễn (đ)' : 'Số tiền (đ)'} value={l.amount} keyboardType="number-pad" onChangeText={(t) => set(i, { amount: digits(t) })} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Button label={`Loại: ${LINE_KIND_LABEL[l.kind]}`} tone="secondary" onPress={() => set(i, { kind: KINDS[(KINDS.indexOf(l.kind) + 1) % KINDS.length]! })} /></View>
            {lines.length > 1 ? <View style={{ flex: 1 }}><Button label="Xoá dòng" tone="secondary" onPress={() => setLines((ls) => ls.filter((_, j) => j !== i))} /></View> : null}
          </View>
        </View>
      ))}
      <Button label="+ Thêm dòng" tone="secondary" onPress={() => setLines((ls) => [...ls, { label: '', kind: 'labor', amount: '0' }])} />
      <Field label="Ghi chú cho khách (không bắt buộc)" value={note} onChangeText={setNote} multiline />
      <Text style={[s.h2, { marginBottom: 10 }]}>Tổng: {vnd(totalOf(parsed))}</Text>
      <ErrorText text={error} />
      <Button label="Gửi báo giá" busy={busy} onPress={send} />
      <Button label="Quay lại" tone="secondary" onPress={onCancel} />
    </View>
  );
}

export function ResultForm({ job, submit, onCancel }: { job: JobDetail; submit: Submit; onCancel: () => void }) {
  const towing = job.status === 'transporting';
  const options = towing ? ([['towed', 'Đã bàn giao xe']] as const) : ([['fixed_onsite', 'Đã sửa xong tại chỗ'], ['temp_support', 'Hỗ trợ tạm thời']] as const);
  const [outcome, setOutcome] = useState<string>(options[0][0]);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needNote = outcome !== 'fixed_onsite';

  async function send() {
    setBusy(true); setError(null);
    try { await submit(`/jobs/${job.id}/result`, { outcome, note: note.trim() || undefined }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <View>
      <Text style={s.h2}>Kết quả xử lý</Text>
      {options.map(([id, label]) => <Button key={id} label={label} tone={outcome === id ? 'primary' : 'secondary'} onPress={() => setOutcome(id)} />)}
      <Field
        label={towing ? 'Nơi giao, người nhận, giờ giao' : needNote ? 'Giới hạn còn lại và khuyến nghị' : 'Ghi chú (không bắt buộc)'}
        value={note} onChangeText={setNote} multiline
      />
      <Text style={[s.mute, { marginBottom: 10 }]}>Ca chỉ hoàn tất sau khi khách nghiệm thu.</Text>
      <ErrorText text={error} />
      <Button label="Gửi kết quả" busy={busy} disabled={needNote && !note.trim()} onPress={send} />
      <Button label="Quay lại" tone="secondary" onPress={onCancel} />
    </View>
  );
}

export function PaymentForm({ job, submit, onCancel }: { job: JobDetail; submit: Submit; onCancel: () => void }) {
  const remaining = Math.max((job.amount_due ?? 0) - job.amount_paid, 0);
  const [amount, setAmount] = useState(String(remaining));
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash');
  // Mã giao dịch sinh một lần khi mở form: bấm gửi hai lần vẫn chỉ ghi một dòng (server chống trùng theo mã này).
  const ref0 = useRef(`${job.code}-${Date.now().toString(36)}`);
  const [ref, setRef] = useState(ref0.current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true); setError(null);
    try { await submit(`/jobs/${job.id}/payments`, { amount: Number(amount), method, external_ref: ref.trim() }); }
    catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <View>
      <Text style={s.h2}>Thu tiền</Text>
      <Text style={[s.mute, { marginBottom: 8 }]}>Cần thu: {vnd(job.amount_due ?? 0)} · đã thu: {vnd(job.amount_paid)}</Text>
      <Field label="Số tiền (đ)" value={amount} keyboardType="number-pad" onChangeText={(t) => setAmount(digits(t))} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}><Button label="Tiền mặt" tone={method === 'cash' ? 'primary' : 'secondary'} onPress={() => setMethod('cash')} /></View>
        <View style={{ flex: 1 }}><Button label="Chuyển khoản" tone={method === 'transfer' ? 'primary' : 'secondary'} onPress={() => setMethod('transfer')} /></View>
      </View>
      <Field label="Mã biên nhận / giao dịch" value={ref} onChangeText={setRef} autoCapitalize="none" />
      <ErrorText text={error} />
      <Button label="Ghi nhận" busy={busy} disabled={!Number(amount) || !ref.trim()} onPress={send} />
      <Button label="Quay lại" tone="secondary" onPress={onCancel} />
    </View>
  );
}
