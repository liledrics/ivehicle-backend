import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { findBySku, normalizePhone, parseVnd, validateQuantity } from '../actions';
import { Scanner } from '../Scanner';
import { ARRIVAL_RADIUS_M, formatDistance } from '../geo';
import { CATEGORY_LABEL, LINE_LABEL, RESOLUTION_LABEL, vnd } from '../labels';
import { c, t } from '../theme';
import type { DiagnosisCategory, Job, QuoteLine, Resolution, StockItem, UsedPart } from '../types';
import { Button, ErrorText, Field, Row, Section, Segmented, haptic } from '../ui';

function useSend(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await run(); haptic.success(); } catch (e) { haptic.error(); setError((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, error, setError, send };
}

// Chọn phụ tùng từ kho trên xe của mình (GET /stock) và ghi số lượng đã dùng; server trừ kho và lưu giá lúc dùng.
export function PartsForm({ stock, onSubmit }: { stock: StockItem[] | null; onSubmit: (partId: string, quantity: number) => Promise<void> }) {
  const [picked, setPicked] = useState<StockItem | null>(null);
  const [quantity, setQuantity] = useState('1');
  const problem = picked ? validateQuantity(quantity, picked.onHand) : null;
  const { busy, error, setError, send } = useSend(() => onSubmit(picked!.part.id, Number(quantity)));
  const [scanning, setScanning] = useState(false);
  const scanned = (code: string) => {
    setScanning(false);
    const hit = findBySku(stock ?? [], code);
    if (hit) { haptic.success(); setPicked(hit); setQuantity('1'); setError(null); } else { haptic.error(); setError(`Mã "${code.trim()}" không có trong kho trên xe của bạn.`); }
  };

  if (!stock) return <Text style={[t.subhead, { color: c.secondary }]}>Đang tải kho trên xe…</Text>;
  if (stock.length === 0) return <Text style={[t.body, { color: c.secondary }]}>Kho trên xe của bạn đang trống. Liên hệ thủ kho để bổ sung phụ tùng.</Text>;
  return (
    <View>
      {scanning ? <View style={{ gap: 10, marginBottom: 16 }}><Scanner onCode={scanned} /><Button label="Đóng camera" tone="tinted" onPress={() => setScanning(false)} /></View>
        : <Button label="Quét mã phụ tùng" tone="tinted" onPress={() => { setError(null); setScanning(true); }} style={{ marginBottom: 16 }} />}
      {!picked ? <ErrorText text={error} /> : null}
      <Section title="Chọn phụ tùng" compact>
        {stock.map((s) => (
          <Row key={s.part.id} onPress={() => { haptic.select(); setPicked(s); setQuantity('1'); setError(null); }}>
            <View style={{ flex: 1 }}>
              <Text style={[t.body, { color: c.label }]}>{s.part.name}</Text>
              <Text style={[t.footnote, { color: c.secondary }]}>{s.part.sku} · còn {s.onHand} · {vnd(s.part.unitPriceVnd)}</Text>
            </View>
            {picked?.part.id === s.part.id ? <Text style={[t.headline, { color: c.tint }]}>✓</Text> : null}
          </Row>
        ))}
      </Section>
      {picked ? (
        <View style={{ marginTop: 22 }}>
          <Field label={`Số lượng đã dùng (tối đa ${Math.min(picked.onHand, 100)})`} value={quantity} keyboardType="number-pad" onChangeText={(x) => { setQuantity(x.replace(/[^0-9]/g, '')); setError(null); }} />
          <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }]}>
            Thành tiền {vnd(picked.part.unitPriceVnd * (Number(quantity) || 0))}. Kho trên xe được trừ ngay.
          </Text>
          <ErrorText text={error ?? problem} />
          <Button label="Ghi phụ tùng" busy={busy} disabled={!!problem} onPress={send} />
        </View>
      ) : null}
    </View>
  );
}

const hint = (text: string) => <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }]}>{text}</Text>;

// Một ô lý do bắt buộc: từ chối ca, không xử lý được.
export function ReasonForm({ label, example, submit, onSubmit, destructive }: { label: string; example: string; submit: string; destructive?: boolean; onSubmit: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('');
  const { busy, error, send } = useSend(() => onSubmit(reason.trim()));
  return (
    <View>
      <Field label={label} value={reason} onChangeText={setReason} multiline maxLength={500} />
      {hint(example)}
      <ErrorText text={error} />
      <Button label={submit} tone={destructive ? 'destructive' : 'primary'} busy={busy} disabled={!reason.trim()} onPress={send} />
    </View>
  );
}

// "Đã đến": trong 100 m thì gửi luôn; xa hơn hoặc không có GPS thì phải ghi lý do (máy chủ kiểm tra lại bằng toạ độ gửi kèm).
export function ArriveForm({ distance, onSubmit }: { distance: number | null; onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const near = distance != null && distance <= ARRIVAL_RADIUS_M;
  const { busy, error, send } = useSend(() => onSubmit(note.trim()));
  return (
    <View>
      <Text style={[t.body, { color: c.label, marginBottom: 12 }]}>
        {distance == null ? 'Chưa lấy được vị trí của bạn.' : near ? `Bạn đang cách xe khách ${formatDistance(distance)}.` : `Bạn đang cách xe khách ${formatDistance(distance)}, xa hơn ${ARRIVAL_RADIUS_M} m.`}
      </Text>
      {near ? null : <>
        <Field label="Lý do xác nhận đã đến" value={note} onChangeText={setNote} multiline maxLength={500} />
        {hint('Ví dụ: GPS lệch trong hầm xe; khách dắt xe ra đầu hẻm.')}
      </>}
      <ErrorText text={error} />
      <Button label="Xác nhận đã đến" busy={busy} disabled={!near && !note.trim()} onPress={send} />
    </View>
  );
}

/** Xác nhận xe khi tới nơi: đối chiếu biển số, hãng/mẫu với thông tin khách gửi, và an toàn hiện trường. Có điều sai khác thì bắt buộc ghi chú. */
export function VerifyForm({ job, onSubmit }: { job: Job; onSubmit: (c: { plateMatches: boolean; modelMatches: boolean; sceneSafe: boolean; note?: string }) => Promise<void> }) {
  const v = job.vehicleCheck;
  const yes = (b: boolean | undefined) => (b === false ? 'no' : 'yes') as 'yes' | 'no';
  const [plate, setPlate] = useState(yes(v?.plateMatches));
  const [model, setModel] = useState(yes(v?.modelMatches));
  const [safe, setSafe] = useState(yes(v?.sceneSafe));
  const [note, setNote] = useState(v?.note ?? '');
  const mismatch = plate === 'no' || model === 'no' || safe === 'no';
  const { busy, error, send } = useSend(() => onSubmit({ plateMatches: plate === 'yes', modelMatches: model === 'yes', sceneSafe: safe === 'yes', note: note.trim() || undefined }));
  const model_ = [job.vehicle.manufacturer, job.vehicle.model].filter(Boolean).join(' ') || 'chưa rõ';
  return (
    <View style={{ gap: 4 }}>
      <Section title={`1. Biển số: ${job.vehicle.plateNumber}`} compact>
        <Row><Segmented options={[['yes', 'Khớp'], ['no', 'Không khớp']] as const} value={plate} onChange={setPlate} /></Row>
      </Section>
      <Section title={`2. Hãng, mẫu xe: ${model_}`} compact>
        <Row><Segmented options={[['yes', 'Đúng xe'], ['no', 'Khác']] as const} value={model} onChange={setModel} /></Row>
      </Section>
      <Section title="3. An toàn hiện trường (cảnh báo, vị trí đỗ)" compact>
        <Row><Segmented options={[['yes', 'Đã an toàn'], ['no', 'Chưa an toàn']] as const} value={safe} onChange={setSafe} /></Row>
      </Section>
      <Field label={mismatch ? 'Ghi rõ điều không khớp / chưa an toàn (bắt buộc)' : 'Ghi chú (không bắt buộc)'} value={note} onChangeText={setNote} multiline maxLength={500} />
      {hint(mismatch ? 'Điều phối được báo ngay. Không khớp biển số thì gọi khách xác nhận trước khi làm.' : 'Lưu xong thì chụp ảnh hiện trạng.')}
      <ErrorText text={error} />
      <Button label="Lưu xác nhận xe" busy={busy} disabled={mismatch && !note.trim()} onPress={send} />
    </View>
  );
}

export function DiagnosisForm({ job, onSubmit }: { job: Job; onSubmit: (d: { category: DiagnosisCategory; note: string; safetyNote: string; plateConfirmed: boolean; resolution: Resolution }) => Promise<void> }) {
  const d = job.diagnosis;
  const [category, setCategory] = useState<DiagnosisCategory>(d?.category ?? 'battery');
  const [resolution, setResolution] = useState<Resolution>(d?.resolution ?? 'repair');
  const [plate, setPlate] = useState<'yes' | 'no'>((d?.plateConfirmed ?? job.vehicleCheck?.plateMatches) === false ? 'no' : 'yes');
  const [note, setNote] = useState(d?.note ?? '');
  const [safety, setSafety] = useState(d?.safetyNote ?? '');
  const { busy, error, send } = useSend(() => onSubmit({ category, resolution, note: note.trim(), safetyNote: safety.trim(), plateConfirmed: plate === 'yes' }));
  return (
    <View style={{ gap: 4 }}>
      <Section title={`Xác minh xe: biển số ${job.vehicle.plateNumber}`} compact>
        <Row><Segmented options={[['yes', 'Đúng xe'], ['no', 'Không khớp']] as const} value={plate} onChange={setPlate} /></Row>
      </Section>
      <Section title="Nhóm lỗi" compact>
        {(Object.keys(CATEGORY_LABEL) as DiagnosisCategory[]).map((k) => (
          <Row key={k} onPress={() => { haptic.select(); setCategory(k); }}>
            <Text style={[t.body, { color: c.label, flex: 1 }]}>{CATEGORY_LABEL[k]}</Text>
            {category === k ? <Text style={[t.headline, { color: c.tint }]}>✓</Text> : null}
          </Row>
        ))}
      </Section>
      <Field label="Kết quả kiểm tra" value={note} onChangeText={setNote} multiline maxLength={1000} />
      <Field label="Rủi ro an toàn (nếu có)" value={safety} onChangeText={setSafety} multiline maxLength={500} />
      <Section title="Hướng xử lý" compact>
        {(Object.keys(RESOLUTION_LABEL) as Resolution[]).map((k) => (
          <Row key={k} onPress={() => { haptic.select(); setResolution(k); }}>
            <Text style={[t.body, { color: c.label, flex: 1 }]}>{RESOLUTION_LABEL[k]}</Text>
            {resolution === k ? <Text style={[t.headline, { color: c.tint }]}>✓</Text> : null}
          </Row>
        ))}
      </Section>
      {hint(resolution === 'tow' || resolution === 'garage' ? 'Điều phối được báo ngay để sắp xếp kéo xe.' : resolution === 'out_of_scope' ? 'Sau khi lưu, báo "Không xử lý được" kèm lý do.' : 'Lưu xong thì lập báo giá.')}
      <ErrorText text={error} />
      <Button label="Lưu chẩn đoán" busy={busy} disabled={!note.trim()} onPress={send} />
    </View>
  );
}

// Báo giá: công, di chuyển, kéo xe nhập tay; phụ tùng chọn từ kho trên xe (đúng giá kho). Server cộng lại tổng.
export function QuoteForm({ stock, supplementary, onSubmit }: { stock: StockItem[] | null; supplementary: boolean; onSubmit: (lines: QuoteLine[], note: string) => Promise<void> }) {
  const [amounts, setAmounts] = useState<Record<'labor' | 'travel' | 'towing', string>>({ labor: '', travel: '', towing: '' });
  const [parts, setParts] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const fees = (['labor', 'travel', 'towing'] as const).filter((k) => amounts[k].trim()).map((k) => ({ k, n: parseVnd(amounts[k]) }));
  const badAmount = fees.some((f) => !Number.isFinite(f.n));
  const lines: QuoteLine[] = [
    ...fees.filter((f) => f.n > 0).map((f) => ({ kind: f.k, title: LINE_LABEL[f.k], quantity: 1, unitPriceVnd: f.n })),
    ...(stock ?? []).filter((s) => parts[s.part.id]).map((s) => ({ kind: 'part' as const, title: s.part.name, quantity: parts[s.part.id]!, unitPriceVnd: s.part.unitPriceVnd })),
  ];
  const total = lines.reduce((sum, l) => sum + l.quantity * l.unitPriceVnd, 0);
  const { busy, error, send } = useSend(() => onSubmit(lines, note.trim()));
  const bump = (s: StockItem, by: number) => { haptic.select(); setParts((p) => ({ ...p, [s.part.id]: Math.max(0, Math.min(s.onHand, (p[s.part.id] ?? 0) + by)) })); };
  return (
    <View>
      {supplementary ? hint('Báo giá bổ sung thay báo giá đang áp dụng: ghi đủ mọi khoản (cả khoản đã duyệt). Khách duyệt lại trước khi bạn làm tiếp.') : null}
      <Field label="Tiền công (đ)" value={amounts.labor} keyboardType="number-pad" onChangeText={(x) => setAmounts((a) => ({ ...a, labor: x }))} />
      <Field label="Phí di chuyển (đ)" value={amounts.travel} keyboardType="number-pad" onChangeText={(x) => setAmounts((a) => ({ ...a, travel: x }))} />
      <Field label="Phí kéo xe (đ)" value={amounts.towing} keyboardType="number-pad" onChangeText={(x) => setAmounts((a) => ({ ...a, towing: x }))} />
      <Section title="Phụ tùng trên xe" compact>
        {!stock ? <Row><Text style={[t.subhead, { color: c.secondary }]}>Đang tải kho trên xe…</Text></Row>
          : stock.length === 0 ? <Row><Text style={[t.subhead, { color: c.secondary }]}>Xe không có phụ tùng.</Text></Row>
          : stock.map((s) => (
            <Row key={s.part.id}>
              <View style={{ flex: 1 }}>
                <Text style={[t.body, { color: c.label }]}>{s.part.name}</Text>
                <Text style={[t.footnote, { color: c.secondary }]}>còn {s.onHand} · {vnd(s.part.unitPriceVnd)}</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Button label="−" tone="tinted" disabled={!parts[s.part.id]} onPress={() => bump(s, -1)} style={{ minWidth: 44 }} />
                <Text style={[t.headline, { color: c.label, minWidth: 20, textAlign: 'center' }]} accessibilityLabel={`${parts[s.part.id] ?? 0} ${s.part.name}`}>{parts[s.part.id] ?? 0}</Text>
                <Button label="+" tone="tinted" disabled={(parts[s.part.id] ?? 0) >= s.onHand} onPress={() => bump(s, 1)} style={{ minWidth: 44 }} />
              </View>
            </Row>
          ))}
      </Section>
      <Field label="Ghi chú cho khách (không bắt buộc)" value={note} onChangeText={setNote} multiline maxLength={500} />
      <Row label="Tổng báo giá" value={vnd(total)} tabular />
      {hint('Điều phối duyệt trước, rồi khách duyệt trên app. Chưa được làm việc tính phí cho tới khi khách đồng ý.')}
      <ErrorText text={error ?? (badAmount ? 'Số tiền chỉ gồm chữ số' : null)} />
      <Button label="Gửi điều phối duyệt" busy={busy} disabled={!lines.length || badAmount} onPress={send} />
    </View>
  );
}

export function ResultForm({ onSubmit }: { onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const { busy, error, send } = useSend(() => onSubmit(note.trim()));
  const confirm = () => Alert.alert('Bàn giao cho khách?', 'Khách sẽ kiểm tra và xác nhận trên app. Nếu khách báo chưa ổn, ca quay lại để bạn xử lý tiếp.', [
    { text: 'Xem lại', style: 'cancel' }, { text: 'Bàn giao', onPress: send },
  ]);
  return (
    <View>
      <Field label="Báo cáo ngắn cho khách" value={note} onChangeText={setNote} multiline maxLength={1000} />
      {hint('Ví dụ: đã thay ắc quy 45Ah, nên kiểm tra máy phát trong tuần này.')}
      <ErrorText text={error} />
      <Button label="Bàn giao cho khách" busy={busy} disabled={!note.trim()} onPress={confirm} />
    </View>
  );
}

export function PaymentForm({ dueVnd, onSubmit }: { dueVnd: number; onSubmit: (method: 'cash' | 'transfer', amountVnd: number, reference: string) => Promise<void> }) {
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash');
  const [amount, setAmount] = useState(dueVnd > 0 ? String(dueVnd) : '');
  const [reference, setReference] = useState('');
  const n = parseVnd(amount);
  const { busy, error, send } = useSend(() => onSubmit(method, n, reference.trim()));
  return (
    <View>
      <Row><Segmented options={[['cash', 'Tiền mặt'], ['transfer', 'Chuyển khoản']] as const} value={method} onChange={setMethod} /></Row>
      <View style={{ height: 12 }} />
      <Field label={`Số tiền đã thu (còn phải thu ${vnd(dueVnd)})`} value={amount} keyboardType="number-pad" onChangeText={setAmount} />
      {method === 'transfer' ? <Field label="Mã giao dịch" value={reference} onChangeText={setReference} maxLength={100} /> : null}
      {hint('Quản trị viên đối soát lại với tiền nộp hoặc sao kê.')}
      <ErrorText text={error ?? (amount && !(n > 0) ? 'Số tiền không hợp lệ' : null)} />
      <Button label="Ghi đã thu" busy={busy} disabled={!(n > 0)} onPress={send} />
    </View>
  );
}

// Hoàn phụ tùng đã ghi nhưng không dùng về kho trên xe (giữ sổ kho chỉ thêm dòng).
export function ReturnPartForm({ used, onSubmit }: { used: UsedPart[]; onSubmit: (partId: string, quantity: number) => Promise<void> }) {
  const [picked, setPicked] = useState<UsedPart | null>(null);
  const [quantity, setQuantity] = useState('1');
  const problem = picked ? validateQuantity(quantity, picked.quantity, 'Ca này mới dùng') : null;
  const { busy, error, send } = useSend(() => onSubmit(picked!.id, Number(quantity)));
  return (
    <View>
      <Section title="Phụ tùng đã ghi cho ca" compact>
        {used.map((p) => (
          <Row key={p.id} onPress={() => { haptic.select(); setPicked(p); setQuantity('1'); }}>
            <Text style={[t.body, { color: c.label, flex: 1 }]}>{p.name} × {p.quantity}</Text>
            {picked?.id === p.id ? <Text style={[t.headline, { color: c.tint }]}>✓</Text> : null}
          </Row>
        ))}
      </Section>
      {picked ? (
        <View style={{ marginTop: 22 }}>
          <Field label="Số lượng hoàn về xe" value={quantity} keyboardType="number-pad" onChangeText={(x) => setQuantity(x.replace(/[^0-9]/g, ''))} />
          <ErrorText text={error ?? problem} />
          <Button label="Hoàn về xe" busy={busy} disabled={!!problem} onPress={send} />
        </View>
      ) : null}
    </View>
  );
}

// Số của kỹ thuật viên: khách thấy để gọi, chỉ trong lúc ca đang chạy. Để trống là xoá.
export function PhoneForm({ current, onSubmit }: { current: string; onSubmit: (phone: string) => Promise<void> }) {
  const [phone, setPhone] = useState(current);
  const normalized = normalizePhone(phone);
  const { busy, error, send } = useSend(() => onSubmit(normalized ?? ''));
  return (
    <View>
      <Field label="Số điện thoại" value={phone} onChangeText={setPhone} keyboardType="phone-pad" textContentType="telephoneNumber" autoComplete="tel" />
      {hint(phone.trim() && !normalized ? 'Số bắt đầu bằng 0 hoặc +84, 10–11 chữ số.' : 'Khách được giao cho bạn thấy số này để gọi, chỉ trong lúc xử lý ca.')}
      <ErrorText text={error} />
      <Button label="Lưu" busy={busy} disabled={!!phone.trim() && !normalized} onPress={send} />
    </View>
  );
}
