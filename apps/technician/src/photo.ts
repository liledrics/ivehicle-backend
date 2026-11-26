import * as ImagePicker from 'expo-image-picker';
import { ActionSheetIOS, Platform } from 'react-native';

const ALLOWED = ['image/jpeg', 'image/png', 'image/heic'];
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024; // giới hạn của API (≤ 5 MB mỗi ảnh)

// Hỏi chụp mới hay chọn từ thư viện bằng action sheet của hệ thống; trả về null nếu người dùng huỷ.
function chooseSource(title: string): Promise<'camera' | 'library' | null> {
  if (Platform.OS !== 'ios') return Promise.resolve('library');
  return new Promise((resolve) => {
    ActionSheetIOS.showActionSheetWithOptions({ options: ['Chụp ảnh', 'Chọn từ thư viện', 'Huỷ'], cancelButtonIndex: 2, title }, (i) => resolve(i === 0 ? 'camera' : i === 1 ? 'library' : null));
  });
}

export type PickedPhoto = { blob: Blob; contentType: string };

// Trả lỗi bằng tiếng Việt qua ngoại lệ để form hiển thị; huỷ thì trả null.
export async function pickPhoto(title = 'Ảnh hiện trường'): Promise<PickedPhoto | null> {
  const source = await chooseSource(title);
  if (!source) return null;
  const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) throw new Error(source === 'camera' ? 'Cần cho phép dùng camera trong Cài đặt' : 'Cần cho phép truy cập thư viện ảnh trong Cài đặt');
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.6 };
  const result = source === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  if (result.canceled) return null;
  const asset = result.assets[0]!;
  const blob = await (await fetch(asset.uri)).blob();
  const contentType = ALLOWED.includes(asset.mimeType ?? '') ? asset.mimeType! : ALLOWED.includes(blob.type) ? blob.type : 'image/jpeg';
  if (blob.size > MAX_PHOTO_BYTES) throw new Error('Ảnh lớn hơn 5 MB, hãy chụp lại hoặc chọn ảnh nhỏ hơn');
  return { blob, contentType };
}
