import { Alert } from 'react-native';
import { api } from './api';
import { currentPosition } from './tracking';
import { haptic } from './ui';

// SOS: hỏi lại một lần để tránh bấm nhầm, gửi kèm vị trí hiện tại (nếu lấy được) cho điều phối.
export function sendSos() {
  Alert.alert('Gửi SOS cho điều phối?', 'Điều phối thấy ngay cảnh báo kèm vị trí của bạn. Nguy hiểm tính mạng: gọi 113/115 trước.', [
    { text: 'Huỷ', style: 'cancel' },
    {
      text: 'Gửi SOS', style: 'destructive', onPress: () => {
        void (async () => {
          try { await api.sos(await currentPosition()); haptic.success(); Alert.alert('Đã gửi SOS', 'Điều phối sẽ liên hệ bạn ngay.'); }
          catch (e) { haptic.error(); Alert.alert('Chưa gửi được SOS', `${e instanceof Error ? e.message : 'Lỗi mạng'}. Hãy gọi điện cho điều phối.`); }
        })();
      },
    },
  ]);
}
