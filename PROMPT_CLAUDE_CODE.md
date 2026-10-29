# Nhiệm vụ cho Claude Code: dựng backend iVehicle

## Chuẩn bị
Tạo thư mục dự án `ivehicle-backend`, đặt vào đó:
- `CLAUDE.md` (tệp kèm theo)
- `openapi.yaml` (tệp kèm theo, ở thư mục gốc)
- `db/schema.sql` (tệp `schema.sql` kèm theo)

Sau đó mở Claude Code trong thư mục này và dán nguyên văn phần "Prompt" bên dưới.

---

## Prompt

Đọc `CLAUDE.md`, `openapi.yaml` và `db/schema.sql` trước khi làm gì khác. Bạn sẽ dựng backend cho iVehicle theo đúng ba tệp đó. Làm lần lượt từng giai đoạn; hết mỗi giai đoạn, chạy lint, typecheck và test, báo kết quả thật (kể cả khi lỗi), rồi mới sang giai đoạn kế. Không bỏ qua giai đoạn, không gộp giai đoạn.

### Giai đoạn 0: Khung dự án
- Khởi tạo Node.js + TypeScript strict, Fastify, Prisma, Zod, Vitest, ESLint.
- `docker-compose.yml` chạy PostgreSQL 16 cho phát triển, một cơ sở dữ liệu riêng cho kiểm thử.
- Dùng `db/schema.sql` làm nguồn schema: chạy nó như migration đầu tiên. Dùng `prisma db pull` để sinh `schema.prisma` từ cơ sở dữ liệu đã có; không viết lại schema bằng tay. Nếu `prisma db pull` không hiểu trigger hoặc view, giữ chúng trong SQL và dùng `$queryRaw` khi cần.
- Script: `dev`, `build`, `lint`, `typecheck`, `test`, `db:migrate`.
- Endpoint `GET /health`.
- Tiêu chí xong: `docker compose up -d db && npm run db:migrate && npm run dev` chạy được, `/health` trả 200.

### Giai đoạn 1: Xác thực và phân quyền
- Xác thực bằng JWT (Bearer). Bản đầu: đăng nhập staff bằng email và mật khẩu (băm bằng argon2 hoặc bcrypt), khách bằng số điện thoại và mã OTP giả lập (mã cố định khi `NODE_ENV=development`, ghi rõ trong README).
- Cần thêm cột mật khẩu băm cho `staff` bằng một migration mới, không sửa tệp `schema.sql` gốc.
- Middleware kiểm tra vai trò, dùng cho mọi route. Hàm tiện ích `requireRole(...)`.
- Kiểm thử: truy cập không token bị 401; sai vai trò bị 403; khách không xem được việc của người khác (404).

### Giai đoạn 2: Việc cứu hộ
Cài các endpoint nhóm Jobs, Dispatch và Field trong `openapi.yaml`: tạo việc, chi tiết kèm dòng thời gian, danh sách và lọc theo trạng thái, huỷ, gán xe, nhận, từ chối, cập nhật trạng thái, hoàn tất, cập nhật vị trí xe, danh sách xe cứu hộ.
- Module chuyển trạng thái riêng theo quy tắc số 4 trong `CLAUDE.md`, có kiểm thử đầy đủ cho mọi cặp chuyển hợp lệ và không hợp lệ.
- Mỗi lần đổi trạng thái: cập nhật `rescue_job` và chèn `job_event` trong cùng một giao dịch.
- Danh sách xe có tham số `near_job`: tính khoảng cách theo công thức haversine từ `last_lat/last_lng`; không cần PostGIS ở giai đoạn này.
- Sai trạng thái thì trả 409 theo mô hình lỗi trong `openapi.yaml`.
- Tiêu chí xong: kiểm thử tích hợp chạy trọn luồng `new → assigned → accepted → en_route → arrived → in_progress → completed` và luồng từ chối, huỷ.

### Giai đoạn 3: Phụ tùng và tồn kho
Cài nhóm Stock: xem tồn kho, ghi phụ tùng đã dùng cho việc (`POST /jobs/{id}/parts`), điều chuyển, đề xuất bổ sung, duyệt đề xuất.
- Ghi phụ tùng: chèn `stock_movement` loại `issue_to_job` với `from_location` là vị trí kho của xe được gán; không đủ tồn kho thì trả 409 (bắt lỗi ràng buộc từ cơ sở dữ liệu, không kiểm tra trước rồi ghi sau vì có thể tranh chấp).
- Kiểm tra tương thích: nếu `part_compatibility` có dữ liệu cho phụ tùng và dòng xe của khách không khớp, trả cảnh báo trong phản hồi (không chặn cứng ở bản đầu; ghi vào `docs/DECISIONS.md`).
- Duyệt đề xuất bổ sung tạo một `stock_movement` loại `transfer` từ kho trung tâm sang vị trí của xe, rồi đặt đề xuất sang `approved`. Nếu kho trung tâm không đủ, trả 409.
- Kiểm thử đồng thời: hai yêu cầu ghi phụ tùng cùng lúc cho món chỉ còn 1, đúng một yêu cầu thành công.
- Tiêu chí xong: tồn kho trong `stock_level` luôn bằng tổng các giao dịch trong `stock_movement` (viết một kiểm thử đối soát).

### Giai đoạn 4: Quản trị và báo cáo
- Quản lý nhân sự: danh sách, thêm, đổi vai trò, gán xe, khoá tài khoản. Mỗi thao tác ghi `audit_log`.
- `GET /audit-logs`.
- `GET /reports/kpis`: thời gian phản hồi trung bình (từ lúc tạo việc đến lần gán xe đầu tiên, lấy từ `job_event`), tỷ lệ xử lý xong tại chỗ, tỷ lệ đáp ứng phụ tùng, tổng số việc. Mô tả công thức trong `docs/KPI.md`; nếu một chỉ số không tính được chính xác từ dữ liệu hiện có thì nói rõ, đừng bịa.
- Kiểm thử chỉ số bằng dữ liệu mẫu có đáp án tính tay.

### Giai đoạn 5: Realtime và thông báo
- Kênh sự kiện: `job.created`, `job.assigned`, `job.status_changed`, `vehicle.location_updated`, `stock.low`.
- Khách chỉ nhận sự kiện của việc mình; kỹ thuật viên chỉ nhận sự kiện của xe mình; điều phối nhận tất cả sự kiện việc; thủ kho nhận `stock.low`.
- Thông báo đẩy: viết giao diện `PushProvider` với bản giả lập ghi log (không gắn dịch vụ thật). Ghi rõ trong README chỗ nào cần thay.

### Giai đoạn 6: Hoàn thiện
- `README.md`: cách chạy, biến môi trường (`.env.example`), cấu trúc thư mục, danh sách quyết định.
- Sinh tài liệu Swagger UI từ `openapi.yaml` tại `/docs`.
- Kiểm tra hợp đồng: một kiểm thử xác nhận mọi đường dẫn trong `openapi.yaml` đều có route tương ứng, và ngược lại.
- Dữ liệu mẫu: script `db:seed` tạo vài khách, xe cứu hộ, nhân sự đủ bốn vai trò, phụ tùng và tồn kho, để thử với web và mobile.

### Báo cáo cuối
Khi xong, viết ngắn: những gì đã làm, những gì chưa làm hoặc làm giả lập (OTP, thông báo đẩy, lưu ảnh), những quyết định đã chọn, và lệnh để chạy thử. Không khẳng định điều chưa chạy.
