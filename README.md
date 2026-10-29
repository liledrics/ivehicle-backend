# iVehicle backend

API dùng chung cho app khách hàng, app kỹ thuật viên và web nội bộ (điều phối, kho, quản trị).
Node.js 20+, TypeScript, Fastify 5, Prisma 6, PostgreSQL 16, Zod, Vitest.

- Hợp đồng API: [`openapi.yaml`](openapi.yaml), xem trực tiếp tại `http://localhost:3000/docs` khi server chạy.
- Cơ sở dữ liệu: [`db/schema.sql`](db/schema.sql) (migration đầu tiên) và `prisma/migrations/`.
- Quy ước dự án: [`CLAUDE.md`](CLAUDE.md). Quyết định đã chọn: [`docs/DECISIONS.md`](docs/DECISIONS.md). Công thức KPI: [`docs/KPI.md`](docs/KPI.md).

## Chạy thử

Cần PostgreSQL 16 với hai cơ sở dữ liệu `ivehicle` và `ivehicle_test` (user/mật khẩu `ivehicle`).

Có Docker (tự tạo cả hai cơ sở dữ liệu):

```bash
docker compose up -d db
```

Không có Docker, dùng Homebrew:

```bash
brew install postgresql@16 && brew services start postgresql@16
psql -d postgres -c "CREATE ROLE ivehicle LOGIN PASSWORD 'ivehicle'" -c "CREATE DATABASE ivehicle OWNER ivehicle" -c "CREATE DATABASE ivehicle_test OWNER ivehicle"
```

Sau đó:

```bash
cp .env.example .env      # rồi đổi JWT_SECRET và STORAGE_SIGNING_KEY
npm install
npm run db:migrate        # áp db/schema.sql và các migration sau
npm run db:seed           # dữ liệu mẫu
npm run dev               # http://localhost:3000
```

Kiểm tra: `npm run lint`, `npm run typecheck`, `npm test` (test chạy trên `TEST_DATABASE_URL`, tự áp migration, xoá dữ liệu bảng trước mỗi test).

## Biến môi trường

| Biến | Ý nghĩa |
|---|---|
| `NODE_ENV` | `development`, `test` hoặc `production`. OTP giả lập chỉ chạy khi khác `production`. |
| `PORT` | Cổng HTTP, mặc định 3000. |
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL. |
| `TEST_DATABASE_URL` | Cơ sở dữ liệu cho `npm test`; tên phải kết thúc bằng `_test`. |
| `JWT_SECRET` | Khoá ký JWT, ít nhất 32 ký tự. |
| `STORAGE_SIGNING_KEY` | Khoá ký URL ảnh giả lập, ít nhất 32 ký tự. |

## Tài khoản mẫu (`npm run db:seed`)

- Nhân sự: `admin@`, `dieuphoi@`, `kho@`, `ktv1@`, `ktv2@` + `ivehicle.dev`. Mật khẩu là `SEED_PASSWORD` nếu đặt, không thì `ivehicle-dev-123`.
- Khách: `+84901000001`, `+84901000002`. Gọi `POST /auth/customer/otp` rồi `POST /auth/customer/verify` với mã **`000000`** (chỉ ngoài production).
- Hai xe cứu hộ ở TP.HCM, kho trung tâm, bốn phụ tùng có tồn kho.

## Đang giả lập — cần thay khi lên thật

| Phần | Hiện tại | Chỗ cần thay |
|---|---|---|
| OTP khách | Mã cố định `000000`; production trả 501 | `src/routes/auth.ts` — gắn nhà cung cấp SMS, lưu mã có hạn, giới hạn số lần thử |
| Thông báo đẩy | `logPush` chỉ ghi log mã người nhận và tiêu đề | `src/push.ts` — viết `PushProvider` cho FCM/APNs/Expo, thêm bảng token thiết bị, truyền vào `buildApp(_, { push })` |
| Lưu ảnh | URL ký HMAC trỏ tới `storage.invalid` | `src/storage.ts` — viết `StorageProvider` trả presigned URL S3/GCS/R2 |
| Realtime nhiều instance | Bus sự kiện trong tiến trình | `src/events.ts` — chuyển sang Postgres LISTEN/NOTIFY hoặc Redis |

## Realtime

`GET /events` (Server-Sent Events, cần header `Authorization: Bearer`). Sự kiện: `job.created`, `job.assigned`,
`job.status_changed`, `vehicle.location_updated`, `stock.low`. Khách chỉ nhận việc của mình (và vị trí xe đang phục vụ mình),
kỹ thuật viên chỉ nhận việc và vị trí xe của mình, điều phối và admin nhận mọi sự kiện việc, thủ kho và admin nhận `stock.low`.
`EventSource` của trình duyệt không gửi được header, nên web dùng client dạng fetch như `@microsoft/fetch-event-source`;
React Native dùng `react-native-sse`.

## Cấu trúc

```
db/schema.sql              thiết kế cơ sở dữ liệu, trigger tồn kho
prisma/                    schema.prisma (sinh bằng prisma db pull) và migrations
openapi.yaml               hợp đồng API
src/
  app.ts                   dựng Fastify, đăng ký route, Swagger UI
  auth.ts                  JWT, authenticate, requireRole
  jobStatus.ts             bảng chuyển trạng thái việc
  jobs.ts                  phạm vi xem việc, đổi trạng thái kèm job_event
  events.ts                bus sự kiện và quyền nhận
  push.ts, storage.ts      giao diện và bản giả lập
  audit.ts, errors.ts, env.ts, db.ts
  routes/                  auth, jobs, dispatch, field, stock, admin, reports, events
scripts/seed.ts            dữ liệu mẫu
test/                      kiểm thử Vitest (cần cơ sở dữ liệu thử)
docs/                      DECISIONS.md, KPI.md
```

## Quyết định chính

Danh sách đầy đủ ở [`docs/DECISIONS.md`](docs/DECISIONS.md). Đáng chú ý nhất:

- Tồn kho chỉ đổi qua `stock_movement`; trigger trong cơ sở dữ liệu cập nhật `stock_level` và chặn mọi lệnh ghi thẳng vào nó.
- Thiếu hàng được phát hiện bởi ràng buộc trong cơ sở dữ liệu (không kiểm tra trước rồi ghi), nên hai yêu cầu cùng lúc không thể cùng lấy món cuối.
- Mọi route phải khai báo kiểm tra vai trò, nếu không server không khởi động.
- `parts_fulfillment_rate` trong KPI chỉ là số thay thế; xem `docs/KPI.md`.
