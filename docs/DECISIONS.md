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
