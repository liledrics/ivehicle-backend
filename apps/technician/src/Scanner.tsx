import { useRef } from 'react';
import { Text, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { c, t } from './theme';
import { Button } from './ui';

/** Quét mã vạch / QR trên phụ tùng; gọi onCode một lần cho mỗi lần mở. Từ chối quyền thì hướng dẫn, không để màn hình trống. */
export function Scanner({ onCode }: { onCode: (code: string) => void }) {
  const [permission, request] = useCameraPermissions();
  const done = useRef(false);
  if (!permission) return <Text style={[t.subhead, { color: c.secondary }]}>Đang kiểm tra quyền camera…</Text>;
  if (!permission.granted) return (
    <View style={{ gap: 12 }}>
      <Text style={[t.body, { color: c.label }]}>Cần quyền camera để quét mã phụ tùng. Nếu đã từ chối trước đó, mở Cài đặt → iVehicle → Camera.</Text>
      <Button label="Cho phép camera" onPress={() => { void request(); }} />
    </View>
  );
  return (
    <View style={{ height: 320, borderRadius: 12, overflow: 'hidden' }}>
      <CameraView style={{ flex: 1 }} facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr', 'ean13', 'ean8', 'code128', 'code39', 'upc_a', 'upc_e', 'datamatrix'] }}
        onBarcodeScanned={({ data }) => { if (!done.current && data) { done.current = true; onCode(data); } }} />
      <Text style={[t.footnote, { color: '#fff', position: 'absolute', bottom: 10, left: 12, right: 12, textAlign: 'center' }]}>Đưa mã vạch trên phụ tùng vào khung</Text>
    </View>
  );
}
