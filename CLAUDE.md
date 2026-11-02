# iVehicle backend

Backend dùng chung cho ba phần mềm: app khách hàng, app kỹ thuật viên (React Native) và web nội bộ (điều phối, kho, quản trị). Sản phẩm cứu hộ phương tiện, sẽ triển khai thật.

## Nguồn sự thật
- `db/schema.sql`: thiết kế cơ sở dữ liệu đã được chạy thử trên PostgreSQL 16.
- `openapi.yaml`: hợp đồng API. Mọi endpoint phải khớp tệp này. Nếu cần đổi hợp đồng, sửa `openapi.yaml` trước rồi mới sửa code, và nêu rõ trong báo cáo.

## Công nghệ
- Node.js 20+, TypeScript (strict), Fastify, Prisma, PostgreSQL 16, Zod (kiểm tra đầu vào), Vitest (kiểm thử).
- Realtime: Server-Sent Events hoặc WebSocket qua Fastify. Chọn một và ghi lý do.
- Lưu ảnh: giao diện trừu tượng `StorageProvider`; bản đầu dùng URL có chữ ký giả lập, chưa gắn dịch vụ thật.

## Quy tắc bất biến (không được vi phạm)
1. Tồn kho chỉ thay đổi bằng cách thêm dòng vào `stock_movement`. Không bao giờ `UPDATE stock_level` trực tiếp từ code ứng dụng. Trigger trong `schema.sql` lo phần cập nhật.
2. `stock_movement` là append-only. Muốn sửa, tạo giao dịch `adjust`.
3. Mọi lần đổi trạng thái việc phải ghi một dòng `job_event` trong cùng giao dịch cơ sở dữ liệu.
4. Chuyển trạng thái việc phải hợp lệ. Bảng chuyển hợp lệ đặt trong `src/jobStatus.ts`, có kiểm thử vét cạn mọi cặp. Bảng này là nguồn duy nhất (đã mở rộng từ bảng gốc theo `docs/rescue-technical-plan.md`, chủ dự án đồng ý ngày 02/11/2026); thêm bước mới thì sửa bảng và test cùng lúc.
   Luồng chính: `new→awaiting_dispatch_consent→confirming_team→accepted→en_route→arrived→in_progress→completed`; `in_progress→towing_needed`; việc quay lại tìm đội qua `matching`; huỷ được ở các bước trước `en_route`; luồng gán tay cũ `new→assigned→accepted` vẫn dùng được.
5. Phân quyền theo vai trò (`customer`, `dispatcher`, `technician`, `warehouse`, `admin`) kiểm tra ở tầng route. Khách chỉ thấy việc của mình; kỹ thuật viên chỉ thấy việc gán cho xe của mình.
6. Dữ liệu cá nhân (số điện thoại, vị trí, ảnh) không ghi vào log ứng dụng.
7. Mọi thao tác thay đổi dữ liệu quan trọng (đổi vai trò, khoá tài khoản, duyệt bổ sung, huỷ việc) ghi vào `audit_log`.

## Cách làm việc
- Làm theo từng giai đoạn trong `PROMPT_CLAUDE_CODE.md`. Hết mỗi giai đoạn: chạy `npm run lint`, `npm run typecheck`, `npm test` và báo kết quả thật.
- Không bịa tên thư viện hay hàm. Nếu không chắc cú pháp một thư viện, đọc tài liệu hoặc mã nguồn trong `node_modules` trước khi viết.
- Không thêm tính năng ngoài phạm vi. Thanh toán và hoá đơn chưa có trong thiết kế; không tự thêm.
- Khi gặp điểm mơ hồ, chọn phương án đơn giản nhất, ghi vào `docs/DECISIONS.md` (một dòng: quyết định và lý do), rồi đi tiếp.
- Commit nhỏ, mỗi commit một thay đổi có ý nghĩa, thông điệp rõ.

## Lệnh thường dùng
- `docker compose up -d db`: chạy PostgreSQL cục bộ.
- `npm run db:migrate`: áp dụng schema.
- `npm run dev`: chạy server.
- `npm test`: chạy kiểm thử (cần cơ sở dữ liệu thử).
