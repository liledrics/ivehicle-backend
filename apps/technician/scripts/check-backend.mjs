// Kiểm tra chỉ đọc: app có nối được backend iVehicle đang chạy không. Không đăng nhập, không ghi gì.
const base = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8080';
const get = async (path) => {
  const res = await fetch(base + path);
  if (!res.ok) throw new Error(`${path} trả ${res.status}`);
  return res.json();
};
try {
  const health = await get('/health');
  const branches = await get('/catalog/branches');
  console.log(`OK ${base}: ${JSON.stringify(health)}, ${branches.length} chi nhánh`);
  if (health.devLogin) console.warn('Cảnh báo: server đang bật đăng nhập dev (ALLOW_DEV_LOGIN); không dùng trên production.');
} catch (e) {
  console.error(`Không nối được ${base}: ${e.message}`);
  process.exit(1);
}
