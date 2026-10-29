# Quyết định

Mỗi dòng: quyết định — lý do.

- `db/schema.sql` và `openapi.yaml` do Claude Code soạn từ `CLAUDE.md` và `PROMPT_CLAUDE_CODE.md` — hai tệp gốc không có trên máy; người dùng đồng ý để Claude soạn.
- Ghim Prisma 6.19 — tag `latest` trên npm đang là bản 8 RC; bản 6 ổn định và đã quen API.
- `prisma/migrations/0000_init/migration.sql` là symlink tới `db/schema.sql` — giữ một nguồn duy nhất mà vẫn dùng `prisma migrate deploy`. Clone trên Windows cần `git config core.symlinks true`.
- Postgres cục bộ chạy bằng Homebrew (`postgresql@16`); `docker-compose.yml` vẫn có cho máy khác — máy phát triển không cài Docker.
- Kiểm thử dùng `prisma migrate deploy` lên cơ sở dữ liệu `*_test` rồi TRUNCATE mỗi test — không cần `migrate reset` (xoá cả cơ sở dữ liệu).
- Khoá chính uuid cho thực thể, `integer identity` cho bảng chỉ thêm (`job_event`, `stock_movement`, `audit_log`) — giữ thứ tự chèn mà không phải xử lý BigInt khi trả JSON.
- Thông tin xe của khách (hãng, dòng, biển số) nằm trên `rescue_job`, không có bảng xe khách — đủ cho kiểm tra tương thích phụ tùng, ít bảng hơn.
- `stock_level` có trigger chặn mọi lệnh ghi không đi từ trigger của `stock_movement` — quy tắc 1 được cơ sở dữ liệu ép, không chỉ dựa vào code.
- Vai trò, xe và trạng thái khoá được đọc lại từ DB ở mỗi request — khoá tài khoản hay đổi vai trò có hiệu lực ngay, không chờ token hết hạn (12 giờ).
- Mọi route phải có `preHandler` kiểm tra vai trò hoặc được đánh dấu `config.public`; thiếu thì server không khởi động — tránh quên phân quyền.
- `admin` không tự động có mọi quyền; từng route liệt kê vai trò được phép — rõ ràng hơn, dễ kiểm tra.
- Việc ngoài phạm vi của người dùng trả 404, không phải 403 — không để lộ việc đó có tồn tại.
- Kỹ thuật viên chưa gán xe không thấy việc nào.
- `towing_needed` là trạng thái kết thúc — bảng chuyển trong `CLAUDE.md` không có bước sau nó.
- Gán xe không kiểm tra xe đang bận việc khác — điều phối tự quyết; thêm sau nếu cần.
- Đổi trạng thái dùng `UPDATE ... WHERE status = <cũ>` — hai người đổi cùng lúc thì một người nhận 409.
- Thêm `POST /jobs/{id}/photos` — `CLAUDE.md` yêu cầu `StorageProvider` nhưng prompt không nêu endpoint nào dùng nó.
- OTP: mã cố định `000000` ngoài production; trong production trả 501 — chưa có nhà cung cấp SMS, không để lọt bản giả lên thật.
- Ghi phụ tùng chỉ khi việc ở `arrived` hoặc `in_progress` — phụ tùng dùng tại hiện trường; ngoài lúc đó trả 409.
- Thiếu hàng do trigger báo (`stock_level_qty_nonneg`), API đổi thành 409 `insufficient_stock` — không kiểm tra trước rồi ghi sau.
- Tương thích phụ tùng: không chặn, chỉ cảnh báo; so khớp hãng và dòng xe không phân biệt hoa thường; phụ tùng không có dòng `part_compatibility` coi là dùng chung.
- Thêm `POST /stock/adjustments` (delta âm/dương, bắt buộc ghi chú) — quy tắc 2 cần một đường sửa sai; nhập hàng vào kho cũng đi qua đây.
- Điều chỉnh và điều chuyển không ghi `audit_log` — chính `stock_movement` đã lưu người làm và thời điểm; duyệt/từ chối đề xuất thì có ghi.
- Admin không tự khoá hay tự đổi vai trò của mình — tránh hệ thống mất quản trị viên cuối cùng.
- Đổi vai trò khỏi `technician` thì bỏ gán xe; chỉ kỹ thuật viên được gán xe.
- `GET /reports/kpis` cho admin và điều phối; `parts_fulfillment_rate` là số thay thế (tỷ lệ duyệt đề xuất bổ sung), xem `docs/KPI.md`.
- Realtime dùng Server-Sent Events (`GET /events`) — luồng chỉ cần một chiều server → client, chạy trên HTTP thường, không thêm thư viện. `EventSource` của trình duyệt không gửi được header `Authorization`, nên web dùng client dạng fetch (ví dụ `@microsoft/fetch-event-source`), React Native dùng `react-native-sse`.
- Gán xe phát `job.assigned` (không phát thêm `job.status_changed`); mọi lần đổi trạng thái khác phát `job.status_changed`. Sự kiện phát sau khi commit.
- Khách nhận `vehicle.location_updated` của xe đang phục vụ việc mình (từ `accepted` tới `in_progress`).
- `stock.low` phát mỗi lần xuất hàng làm tồn còn lại ≤ `reorder_point` của phụ tùng, gửi thủ kho và admin.
- Bus sự kiện trong tiến trình — đủ cho một instance; nhiều instance cần LISTEN/NOTIFY hoặc Redis.
- Swagger UI ở `/docs` đọc thẳng `openapi.yaml` (chế độ static của `@fastify/swagger`); kiểm thử hợp đồng so hai chiều đường dẫn trong tệp với route đã đăng ký.
- `db:seed` chạy lại được nhiều lần; tồn kho mẫu nhập bằng giao dịch `receive`, không ghi thẳng `stock_level`.
