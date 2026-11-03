import { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { validateQuantity } from '../actions';
import { vnd } from '../labels';
import { c, t } from '../theme';
import type { StockItem } from '../types';
import { Button, ErrorText, Field, Row, Section, haptic } from '../ui';

function useSend(run: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    try { await run(); haptic.success(); } catch (e) { haptic.error(); setError((e as Error).message); } finally { setBusy(false); }
  };
  return { busy, error, setError, send };
}

export function CompleteForm({ onSubmit }: { onSubmit: (note: string) => Promise<void> }) {
  const [note, setNote] = useState('');
  const { busy, error, send } = useSend(() => onSubmit(note.trim()));
  const confirm = () => Alert.alert('Hoàn tất cứu hộ?', 'Khách sẽ được báo là đã xong. Bạn không sửa được sau khi gửi.', [
    { text: 'Xem lại', style: 'cancel' }, { text: 'Hoàn tất', onPress: send },
  ]);
  return (
    <View>
      <Field label="Ghi chú cho khách (không bắt buộc)" value={note} onChangeText={setNote} multiline maxLength={500} />
      <Text style={[t.footnote, { color: c.secondary, marginBottom: 14, marginLeft: 4 }]}>Ví dụ: đã thay lốp, nên kiểm tra lại sau 100 km.</Text>
      <ErrorText text={error} />
      <Button label="Hoàn tất cứu hộ" busy={busy} onPress={confirm} />
    </View>
  );
}

// Chọn phụ tùng từ kho trên xe của mình (GET /stock) và ghi số lượng đã dùng; server trừ kho và lưu giá lúc dùng.
export function PartsForm({ stock, onSubmit }: { stock: StockItem[] | null; onSubmit: (partId: string, quantity: number) => Promise<void> }) {
  const [picked, setPicked] = useState<StockItem | null>(null);
  const [quantity, setQuantity] = useState('1');
  const problem = picked ? validateQuantity(quantity, picked.onHand) : null;
  const { busy, error, setError, send } = useSend(() => onSubmit(picked!.part.id, Number(quantity)));

  if (!stock) return <Text style={[t.subhead, { color: c.secondary }]}>Đang tải kho trên xe…</Text>;
  if (stock.length === 0) return <Text style={[t.body, { color: c.secondary }]}>Kho trên xe của bạn đang trống. Liên hệ thủ kho để bổ sung phụ tùng.</Text>;
  return (
    <View>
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
