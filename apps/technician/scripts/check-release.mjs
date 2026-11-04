// Chạy trước khi build phát hành: EXPO_PUBLIC_API_URL=https://... node scripts/check-release.mjs
// Chặn địa chỉ HTTP/localhost/chưa điền và biến chỉ dành cho phát triển.
const url = process.env.EXPO_PUBLIC_API_URL ?? '';
const errors = [];
if (!/^https:\/\/[^/\s]+/i.test(url)) errors.push(`EXPO_PUBLIC_API_URL phải là https://... (hiện là "${url || 'trống'}")`);
if (/REPLACE-WITH/i.test(url)) errors.push('EXPO_PUBLIC_API_URL còn là chỗ giữ chỗ');
if (/localhost|127\.0\.0\.1/i.test(url)) errors.push('EXPO_PUBLIC_API_URL đang trỏ localhost');
for (const name of ['EXPO_PUBLIC_DEV_EMAIL', 'EXPO_PUBLIC_DEV_CODE']) {
  if (process.env[name]) errors.push(`${name} chỉ dành cho phát triển, không đặt khi build phát hành`);
}
if (!process.env.EXPO_PUBLIC_PRIVACY_URL) console.warn('Cảnh báo: chưa đặt EXPO_PUBLIC_PRIVACY_URL (App Store yêu cầu đường dẫn chính sách quyền riêng tư).');
if (errors.length) { console.error('Chưa sẵn sàng phát hành:\n- ' + errors.join('\n- ')); process.exit(1); }
console.log(`OK: sẵn sàng build phát hành với ${url}`);
