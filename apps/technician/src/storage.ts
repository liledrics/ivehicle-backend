import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

const KEY = 'ivehicle.token';

// SecureStore không chạy trên web; web chỉ dùng để xem thử khi phát triển.
export const loadToken = async () => (Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) ?? null : SecureStore.getItemAsync(KEY));
export const saveToken = async (t: string) => (Platform.OS === 'web' ? void globalThis.localStorage?.setItem(KEY, t) : SecureStore.setItemAsync(KEY, t));
export const clearToken = async () => (Platform.OS === 'web' ? void globalThis.localStorage?.removeItem(KEY) : SecureStore.deleteItemAsync(KEY));
