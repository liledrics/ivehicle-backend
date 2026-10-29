import { execSync } from 'node:child_process';

// Đưa cơ sở dữ liệu thử lên migration mới nhất. Dữ liệu được TRUNCATE trong từng test (resetDb).
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL chưa đặt');
  if (!/_test(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL phải trỏ tới cơ sở dữ liệu tên kết thúc bằng _test');
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
