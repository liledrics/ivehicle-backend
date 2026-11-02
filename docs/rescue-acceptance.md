# Kịch bản chấp nhận cứu hộ (R5)

Nguồn nghiệp vụ: `2026-10-31-ivehicle-rescue-workflow.md`. Mỗi kịch bản là một test chạy qua HTTP từ đầu tới cuối trong `test/acceptance.test.ts` (đăng nhập bằng OTP/mật khẩu thật). Chạy: `npm test -- acceptance`.

## Kịch bản

| # | Kịch bản | Test | Điểm chính được kiểm |
|---|---|---|---|
| 1 | Xe máy thủng lốp, sửa tại chỗ, thu tiền | `1. xe máy thủng lốp` | Mã ca, hệ thống tự đề xuất đội có ETA, "đang xác nhận đội" trước khi nhân viên nhận, báo giá được duyệt mới làm, dùng phụ tùng, nghiệm thu, tiền `paid`, chuỗi 11 trạng thái |
| 2 | Ô tô chết máy, khách duyệt vận chuyển | `2. ô tô chết máy` | Sửa thất bại → báo giá vận chuyển có khoản đã tính và khoản miễn, tổng 320.000 không cộng trùng, không huỷ khi đang kéo, ghi nơi giao, `towed` không tính vào tỷ lệ xử lý tại chỗ |
| 3 | Nguy cơ tức thời, không GPS | `3. nguy cơ tức thời` | Cờ `immediate` mở ngay có người phụ trách, hệ thống không tự điều đội, điều phối xác minh vị trí rồi điều đội, đồng ý thay khách có `audit_log` |
| 4 | Không có đội, khách dừng chờ | `4. không có đội` | Gợi ý rỗng và đề xuất bị 409, cờ `no_team`, khách chỉ thấy trạng thái thật (chưa có xe), kết thúc `unfulfilled` có lý do, cờ tự đóng, khách tự huỷ ghi `cancelled` |
| 5 | Khách từ chối nghiệm thu | `5. khách từ chối nghiệm thu` | Vẫn `awaiting_acceptance`, cờ `dispute` cho điều phối, xử lý lại bằng báo giá mới, chỉ một `completed` |
| - | Người phụ trách ca | `người phụ trách ca` | Chia cho điều phối ít việc nhất; ca tạo khi chưa có điều phối được bộ quét gán |

Các nhánh chi tiết (hết hạn 90/30 giây, nhận đồng thời, đổi đội, báo giá hết hạn, thanh toán lặp) nằm ở `test/offers.test.ts`, `quotes.test.ts`, `closure.test.ts`.

## Đối chiếu trạng thái (mục 8) với ba bề mặt

"Khách thấy" là chuỗi thông báo đẩy (`src/push.ts`) và dữ liệu `GET /jobs/:id`; backend chỉ cung cấp trạng thái, chữ hiển thị do app quyết định.

| Trạng thái | Khách thấy / hành động | Kỹ thuật viên | Điều phối |
|---|---|---|---|
| `new` | Mã ca, người phụ trách; không có thông báo đẩy. Chỉ ở lại `new` khi nguy cơ tức thời hoặc chưa có đội phù hợp | Không thấy | Hàng chờ, `GET /jobs?status=new`; cờ `no_team` sau 60 giây |
| `matching` | "Đang tìm đội khác" | Không thấy | Như `new`; tạo đề xuất mới |
| `awaiting_dispatch_consent` | "Có đề xuất đội cứu hộ"; `GET /jobs/:id/offer`, `/consent` | Không thấy | Theo dõi hạn 90 giây; `reassign` |
| `confirming_team` | "Đang xác nhận đội" (chưa phải "đã có đội") | Lời mời; `/confirm`, `/decline` trong 30 giây | Theo dõi; `reassign` |
| `assigned` | Không có thông báo riêng | Việc gán tay; `/accept`, `/reject` | Luồng gán tay cũ; cờ `late` sau 2 phút |
| `accepted` | "Kỹ thuật viên đã nhận việc" | `/status en_route` | Cờ `late` sau 2 phút chưa xuất phát |
| `en_route` | "Xe cứu hộ đang tới" + vị trí xe (SSE) | Cập nhật vị trí | Theo dõi; `reassign` |
| `arrived` | "Xe cứu hộ đã tới nơi" | `/status assessing` | Theo dõi |
| `assessing` | "Đang kiểm tra xe" | Gửi báo giá | Theo dõi |
| `awaiting_service_consent` | "Chờ bạn duyệt phương án"; `GET /jobs/:id/quotes`, `/approve`, `/reject` | Chờ; gửi bản mới nếu cần | Cờ `dispute` nếu khách từ chối; `unfulfilled` |
| `in_progress` | "Đang xử lý" | Làm đúng phần đã duyệt; ghi phụ tùng; `/result` | Theo dõi |
| `transporting` | "Đang vận chuyển xe" (không huỷ tức thì) | `/result` với `towed` | Theo dõi |
| `awaiting_acceptance` | "Vui lòng xác nhận kết quả"; `/acceptance` | Ghi nhận tiền | Cờ `dispute` nếu khách "Cần hỗ trợ" |
| `completed` | "Đã xử lý xong"; biên nhận tiền ở `payments` | Xem lại | `outcome`, `payment_status`; đối soát |
| `cancelled` | "Việc đã huỷ" | Mất quyền xem nếu đã bị bỏ gán | `outcome = cancelled` |
| `unfulfilled` | "Chưa thể cung cấp cứu hộ" + lý do trong `job_event` | Không thấy | `outcome = unfulfilled`, lý do + `audit_log` |
| `towing_needed` | (cũ) không dùng trong luồng mới | (cũ) | Chỉ còn để KPI cũ chạy |

## Khác biệt đã tìm ra và cách xử lý

| Phát hiện | Xử lý |
|---|---|
| Ca do khách tạo không có người phụ trách (workflow mục 3: gán ngay khi tiếp nhận) | Đã sửa: `pickDispatcher` chia ca khi tạo; bộ quét gán bù nếu lúc tạo chưa có điều phối |
| Chỉ mục "một xe một ca" thiếu 3 trạng thái (sửa ở R4) | Đã sửa, có test |
| Báo giá mới **thay** báo giá cũ: nếu kỹ thuật viên quên ghi lại khoản đã tính (`prior`), `amount_due` thấp hơn thực tế | Chưa chặn ở server; quy ước: báo giá sửa đổi phải ghi lại khoản đã tính (kịch bản 2 và 5). App kỹ thuật viên nên điền sẵn các dòng của bản đã duyệt |
| `new` gộp "đã tiếp nhận" và "đang tìm đội"; `matching` chỉ dùng khi quay lại tìm | Giữ; chưa có bộ chia ca tự đề xuất nên chưa cần tách |
| Hệ thống chưa tự đề xuất đội cho ca khách vừa tạo | Đã làm: tự đề xuất khi tạo ca (trừ nguy cơ tức thời) và khi đội từ chối/không phản hồi; đội đã từ chối không được gợi ý lại |
| Chưa có cờ "ETA tăng trên 5 phút" và "3 phút không cập nhật" | Chưa làm |
| Phí huỷ / quyết toán phần đã phát sinh khi huỷ giữa chừng, hoàn tiền | Chưa làm (chờ chính sách tiền, mục 13) |
| Chưa có lịch trực điều phối và đội | Người phụ trách chia theo số ca đang mở; `rescue_vehicle.on_duty` là cờ tay |

## Kỹ thuật tiếp theo (ngoài phạm vi các giai đoạn R1–R5)

ETA từ dịch vụ bản đồ; SSE cho cờ; nhiều instance (bus sự kiện + bộ quét); thông báo đẩy thật; cổng thanh toán và hoàn tiền; biểu phí và chính sách huỷ khi chủ dự án chốt.
