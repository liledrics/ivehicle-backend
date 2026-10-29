import { createHmac } from 'node:crypto';
import { env } from './env.js';

export interface StorageProvider {
  uploadUrl(key: string, contentType: string): { url: string; expires_at: Date };
  downloadUrl(key: string): string;
}

// shortcut: URL ký HMAC trỏ tới máy chủ không tồn tại; khi lên thật thay bằng presigned URL của S3/GCS/R2.
function fakeStorage(secret: string, ttlSeconds = 900): StorageProvider {
  const signed = (op: string, key: string) => {
    const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
    const sig = createHmac('sha256', secret).update(`${op}:${key}:${exp}`).digest('hex');
    return { url: `https://storage.invalid/${op}/${key}?exp=${exp}&sig=${sig}`, expires_at: new Date(exp * 1000) };
  };
  return {
    uploadUrl: (key) => signed('put', key),
    downloadUrl: (key) => signed('get', key).url,
  };
}

export const storage: StorageProvider = fakeStorage(env.STORAGE_SIGNING_KEY);
