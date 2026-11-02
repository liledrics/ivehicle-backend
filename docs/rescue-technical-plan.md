# Kế hoạch kỹ thuật: quy trình cứu hộ v1.0

Nguồn nghiệp vụ: `2026-10-31-ivehicle-rescue-workflow.md` (mục số bên dưới là mục của tài liệu đó).
Đối chiếu với: `CLAUDE.md`, `db/schema.sql`, `prisma/migrations/0001`, `openapi.yaml`, `src/*`, `docs/DECISIONS.md`, `docs/KPI.md`.
Theo `CLAUDE.md`: sửa `openapi.yaml` trước code; migration mới, không sửa `schema.sql`; mỗi đổi trạng thái ghi `job_event` cùng giao dịch.

## 1. Cần chủ dự án chốt trước khi viết code

| # | Vấn đề | Đề xuất |
|---|---|---|
| D1 | Quy tắc bất biến số 4 (bảng chuyển trạng thái) trong `CLAUDE.md` mâu thuẫn mục 8 của workflow (9 trạng thái hiện có so với 14). | Cho phép sửa quy tắc 4, cập nhật `CLAUDE.md` cùng commit với bảng chuyển mới. |
| D2 | `CLAUDE.md`: "Thanh toán và hoá đơn chưa có trong thiết kế". Workflow mục 5.9, 6.5 cần ghi nhận thanh toán và biên nhận. | Giai đoạn R5 chỉ ghi nhận thu tiền thủ công (`payment_status`, số tiền, phương thức). Không gắn cổng thanh toán. Cần bạn đồng ý bỏ điều cấm này cho phần ghi nhận. |
| D3 | "Đội" trong workflow = `rescue_vehicle` (kỹ thuật viên gắn xe qua `staff.vehicle_id`). | Giữ: đội = xe cứu hộ + kỹ thuật viên đang gắn. Không thêm bảng `team`. |
| D4 | Mục 13: khu vực, lịch trực, năng lực đội, biểu phí, bảo hành chưa có. | Phí và năng lực là dữ liệu cấu hình (bảng/seed), không hardcode. Chạy thử với dữ liệu mẫu. |

## 2. Khoảng cách hiện trạng → workflow

| Yêu cầu workflow | Hiện trạng | Cách xử lý |
|---|---|---|
| Khách không GPS vẫn tạo ca (Review 1) | `rescue_job.lat/lng NOT NULL`; `POST /jobs` bắt buộc lat/lng | R1: cho null, bắt buộc `lat+lng` hoặc `address`, kèm `location_verified` |
| "Không rõ lỗi" | `description NOT NULL`, tối thiểu 1 ký tự | R1: thêm `symptom` enum có `unknown`; `description` tùy chọn |
| Xe máy/ô tô, loại động lực, mức khẩn cấp | Không có | R1: `vehicle_kind`, `power_type`, `urgency` |
| Mã ca `RQ-xxxx` | Chỉ có uuid | R1: `code` sinh từ sequence, `UNIQUE` |
| Một điều phối phụ trách mỗi ca (mục 3) | Không có | R1: `owner_dispatcher_id`; gán tự động khi tạo (dispatcher tạo = chính họ, khách tạo = ca vào hàng chờ và hệ thống chia theo ca trực, xem R2) |
| Đề xuất, giữ chỗ 90s, mời 30s | `POST /jobs/:id/assign` do điều phối gán thẳng | R2: bảng `dispatch_offer` |
| Một ca một đội chính; đội không nhận hai ca xung đột | DECISIONS: "Gán xe không kiểm tra xe đang bận" | R2: partial unique index trên ca đang hoạt động, đảo lại quyết định đó |
| Hai lần chấp thuận chi phí, báo giá có phiên bản | Không có | R3: `quote`, `quote_line`, `consent` |
| Sửa thất bại → vận chuyển, không cộng trùng | `towing_needed` là trạng thái kết thúc | R3: bỏ vai trò kết thúc, thay bằng `AWAITING_SERVICE_CONSENT → TRANSPORTING` |
| Nghiệm thu, "Cần hỗ trợ" | `completed` do kỹ thuật viên bấm | R4: khách xác nhận; kỹ thuật viên chỉ báo có kết quả |
| Cờ cần can thiệp, quá hạn | Không có | R2/R4: bảng `job_flag` + bộ quét định kỳ |
| Chống gửi trùng, đồng bộ sau mất mạng (Review 4) | Không có | R1: header `Idempotency-Key` |
| Vật tư thực dùng khi quyết định báo giá | `POST /jobs/:id/parts` giữ nguyên | Liên kết `quote_line.part_id` với `stock_movement` ở R3, không làm kho mới |
| Quyền khách ghi nhận (OTP không dùng được → điều phối tạo ca) | `POST /jobs` đã cho dispatcher gửi `customer_id`; chưa có cách tạo khách theo số điện thoại | R1: `POST /customers` (dispatcher) tạo hoặc tìm theo `phone` |

## 3. Mô hình trạng thái

Giữ nguyên tên enum hiện có khi có thể, tránh vỡ test và KPI. Map:

| Hiện tại | Workflow | Ghi chú |
|---|---|---|
| `new` | `RECEIVED` + `MATCHING` | Tách bằng `matching` ở R2; trước đó `new` đóng cả hai |
| `assigned` | `ASSIGNED` | Chỉ vào được sau khi đội xác nhận (30s). Đổi nghĩa: nay "assigned" chưa là "đã có đội" ở bước đề xuất, nên bước đề xuất dùng trạng thái mới |
| `accepted` | gộp vào `ASSIGNED` | Giữ `accepted`; "nhận ca" của kỹ thuật viên thành bước xác nhận 30s |
| `en_route`, `arrived` | `EN_ROUTE`, `ASSESSING` đầu | `arrived` giữ |
| `in_progress` | `SERVICING` | Giữ tên cũ ở API, hiển thị khác ở UI |
| `completed` | `COMPLETED` | Chỉ qua nghiệm thu |
| `towing_needed` | `TRANSPORTING` (+ chờ duyệt) | Bỏ vai trò kết thúc |
| `cancelled` | `CANCELLED` | Giữ |

Giá trị mới thêm vào `job_status`: `matching`, `awaiting_dispatch_consent`, `confirming_team`, `assessing`, `awaiting_service_consent`, `transporting`, `awaiting_acceptance`, `unfulfilled`.
Bảng chuyển mới (chỉ phần khác bảng cũ):

```
new → matching | cancelled | unfulfilled
matching → awaiting_dispatch_consent | cancelled | unfulfilled
awaiting_dispatch_consent → confirming_team | matching(hết hạn) | cancelled
confirming_team → assigned(đội nhận) | matching(hết hạn/từ chối) | cancelled
assigned → en_route | matching(đổi đội) | cancelled
en_route → arrived | matching(đổi đội) | cancelled
arrived → assessing
assessing → awaiting_service_consent
awaiting_service_consent → in_progress | transporting | cancelled | unfulfilled
in_progress → awaiting_acceptance | awaiting_service_consent(phát sinh/thất bại)
transporting → awaiting_acceptance           (không cho cancelled: workflow mục 8)
awaiting_acceptance → completed | awaiting_service_consent | assessing(xử lý lại)
```

`accepted` và `towing_needed` được bỏ khỏi bảng mới sau khi dữ liệu cũ được di chuyển (cũ → `assigned`/`transporting`). Enum Postgres không xóa được giá trị, nên giữ giá trị cũ trong enum nhưng không cho chuyển vào.
Lưu ý Postgres: `ALTER TYPE ... ADD VALUE` không dùng được giá trị mới trong cùng giao dịch. Migration thêm enum riêng một tệp, không dùng giá trị mới trong tệp đó.

Việc hướng tới `src/jobStatus.ts`: bảng mới và test vét cạn mọi cặp (đã có mẫu trong `test/jobStatus.test.ts`).

## 4. Dữ liệu (migration mới)

Mỗi giai đoạn một migration `prisma/migrations/000N_*/migration.sql`, rồi `prisma db pull`.

R1 `0002_rescue_intake`
- `rescue_job`: `code text UNIQUE` (từ sequence, `RQ-` + 4 chữ số, mở rộng khi vượt), `lat`/`lng` thành nullable kèm `CHECK (lat IS NOT NULL AND lng IS NOT NULL OR address IS NOT NULL)`, `vehicle_kind` (`motorbike|car`), `power_type` (`petrol|diesel|electric|unknown`), `symptom` (enum gồm `no_start|flat_tire|stalled|cannot_move|accident|unknown`), `urgency` (`normal|priority|immediate`), `contact_phone`, `location_verified boolean`, `owner_dispatcher_id uuid FK staff`, `description` bỏ NOT NULL.
- `idempotency_key (key text, actor_id uuid, request_hash text, response jsonb, created_at, PRIMARY KEY (actor_id, key))`.

R2 `0003_dispatch_offer`
- `dispatch_offer (id, job_id, vehicle_id, eta_minutes, inspection_fee, undetermined_note, status[proposed|accepted_by_customer|team_confirmed|expired|declined|superseded], expires_at, team_expires_at, created_at)`. Mốc 90s/30s đặt `expires_at`, không hardcode trong code (tham số trong `env`).
- Partial unique index một ca đang giữ một offer còn hiệu lực: `UNIQUE (job_id) WHERE status IN ('proposed','accepted_by_customer')`.
- Một đội chỉ được một ca đang hoạt động: `UNIQUE (assigned_vehicle_id) WHERE status IN (assigned, en_route, arrived, assessing, in_progress, transporting, ...)` trên `rescue_job`.
- `vehicle_capability (vehicle_id, vehicle_kind, power_type, service)` và `rescue_vehicle.on_duty boolean` (hoặc bảng ca trực; ban đầu cột đơn giản).
- `job_flag (id, job_id, kind[no_team|late|unreachable|dispute|no_result], owner_staff_id, opened_at, closed_at)`.

R3 `0004_quote_consent`
- `quote (id, job_id, version int, kind[inspection|service|transport], total_amount numeric(12,0), valid_until, supersedes_id, status[proposed|approved|rejected|expired|superseded], created_by)`, `UNIQUE (job_id, version)`.
- `quote_line (quote_id, label, kind[labor|part|transport|surcharge|tax|waived], amount, part_id null)`.
- `consent (id, job_id, quote_id null, offer_id null, kind[dispatch|service|transport|acceptance], given_by_kind, given_by_id, channel[app|phone], at)`; ghi `audit_log` khi dispatcher ghi thay khách qua điện thoại.
- Chấp thuận gắn `quote.version` cụ thể; không có hàng `consent` thì `changeStatus` sang `in_progress`/`transporting` bị từ chối.

R4 `0005_closure`
- `rescue_job`: `outcome` (`fixed_onsite|temp_support|towed|cancelled|unfulfilled`), `result_note`, `accepted_at`, `accepted_by_kind`.
- `rescue_job.payment_status`, `amount_due`, `amount_paid` (chỉ làm sau D2).
- `payment_record (id, job_id, amount, method, external_ref UNIQUE, recorded_by)`: `UNIQUE (job_id, external_ref)` ép "một lần ghi nhận thu tiền cho một giao dịch".

KPI: `onsite_resolution_rate` hiện tính theo `completed/(completed+towing_needed)`; đổi sang `outcome` (`fixed_onsite + temp_support` / có kết quả). Cập nhật `docs/KPI.md` và `test/reports.test.ts`.

## 5. API (viết `openapi.yaml` trước)

R1
- `POST /jobs` — thêm trường mới; header `Idempotency-Key`; khách mới không GPS gửi `address`.
- `POST /customers` (dispatcher, admin) — tạo hoặc tìm theo `phone`.
- `PATCH /jobs/:id/location` (customer, dispatcher) — cập nhật vị trí trong cùng ca.

R2
- `GET /jobs/:id/offer` (customer) — đề xuất còn hiệu lực.
- `POST /jobs/:id/offers` (dispatcher) — tạo đề xuất thủ công khi gợi ý tự động chưa có.
- `POST /offers/:id/consent` (customer, hoặc dispatcher thay khách qua điện thoại) → `confirming_team`.
- `POST /offers/:id/confirm` (technician) — nhận ca trong 30s → `assigned`; `POST /offers/:id/decline`.
- `POST /jobs/:id/reassign` (dispatcher) — thu hồi phân công cũ, về `matching`, giữ `created_at` gốc.
- Hệ thống gợi ý đội: `src/dispatch/suggest.ts` — lọc `on_duty`, `capability`, không có ca đang hoạt động, sắp theo `distance_km` hiện có (haversine). ETA thực tế không có nguồn dữ liệu, dùng khoảng cách ÷ tốc độ cấu hình và ghi `shortcut:` ở mã.

R3
- `POST /jobs/:id/quotes` (technician) — tạo bản mới; bản cũ `superseded`.
- `POST /quotes/:id/approve`, `POST /quotes/:id/reject` (customer, hoặc dispatcher qua điện thoại).
- Đường chuyển `in_progress`/`transporting` đọc `quote` đã approved; các route `/jobs/:id/status` hiện tại giữ cho các trạng thái không cần chấp thuận.

R4
- `POST /jobs/:id/result` (technician) → `awaiting_acceptance`.
- `POST /jobs/:id/acceptance` (customer: `accept|need_help`; dispatcher thay khách có căn cứ, ghi `audit_log`).
- `POST /jobs/:id/payments` (dispatcher, technician) — idempotent theo `external_ref`.
- `PATCH /jobs/:id/flags` — đóng/mở cờ.

SSE: thêm sự kiện `offer.created`, `offer.expired`, `quote.proposed`, `job.flagged`; mở rộng `canSee` và `src/push.ts` `STATUS_TEXT` cho các trạng thái mới. Khách không nhận số điện thoại hay vị trí trong nội dung đẩy (quy tắc 6).

## 6. Bộ quét thời gian (mục 10)

Một vòng `setInterval` trong tiến trình (`src/sweeper.ts`) mỗi 5 giây:
- `dispatch_offer` quá `expires_at` hoặc `team_expires_at` → `expired`, ca về `matching` trong giao dịch (có `job_event`).
- Ca `matching` quá 60s, `assigned` quá 2 phút chưa `en_route`, ETA tăng trên 5 phút, 3 phút không cập nhật → mở `job_flag`.
- Tất cả chuyển trạng thái dùng `UPDATE ... WHERE status = <cũ>` hiện có, nên chạy lặp an toàn.

`shortcut:` chỉ đúng một instance (cùng giới hạn bus sự kiện đã ghi trong DECISIONS). Nhiều instance cần `SELECT ... FOR UPDATE SKIP LOCKED` hoặc job queue — lúc đó chuyển sang `pg-boss`/cron trong DB, không viết mới.

## 7. Giai đoạn và tiêu chí xong

Mỗi giai đoạn: `npm run lint && npm run typecheck && npm test` xanh, `test/contract.test.ts` xanh (openapi khớp route), thêm dòng vào `docs/DECISIONS.md`.

| GĐ | Nội dung | Kiểm thử bắt buộc (khớp Review Focus) |
|---|---|---|
| R0 | Chốt D1–D4, cập nhật `CLAUDE.md` quy tắc 4 | — |
| R1 | Migration 0002, `POST /jobs` mở rộng, `POST /customers`, idempotency | Khách không GPS, không rõ lỗi, ảnh không chặn gửi; gửi lại cùng `Idempotency-Key` ra cùng một ca (RF1, RF4) |
| R2 | Offer, partial unique, sweeper, reassign | Hai kỹ thuật viên nhận đồng thời: một thắng; offer hết 90s/30s giải phóng đội, không báo "đã có đội"; đổi đội giữ `created_at` và không thêm phí đến (RF2, RF4) |
| R3 | Quote, consent, hai nhánh sửa/vận chuyển | Từ chối phát sinh: không chuyển `in_progress`; sửa thất bại → báo giá vận chuyển mới, tổng không cộng trùng khoản đã trả (RF3) |
| R4 | Result, acceptance, outcome, payment | `completed` chỉ khi có `acceptance`; thanh toán lỗi không đổi `outcome`; ghi nhận thu tiền chạy lại không tạo dòng thứ hai (RF5, RF4) |
| R5 | Kịch bản chấp nhận (`rescue-acceptance`) bằng test tích hợp: thủng lốp xe máy, ô tô chết máy phải kéo, nguy cơ tức thời, không đội, khách từ chối nghiệm thu | Mỗi kịch bản một test chạy qua HTTP từ đầu tới cuối |

Nguy cơ tức thời (`urgency = immediate`): tạo `job_flag` mở ngay, bỏ qua bước gợi ý đội cho tới khi điều phối `POST /jobs/:id/offers` (không tự đưa vào luồng thường). Thuộc R2.

## 8. Không làm trong kế hoạch này

- Cổng thanh toán, hoá đơn điện tử, hoàn tiền tự động.
- Tính ETA bằng dịch vụ bản đồ (cần chọn nhà cung cấp, tốn phí).
- Ứng dụng khách, ứng dụng kỹ thuật viên, web điều phối (repo này chỉ là backend).
- Đối tác bên ngoài khi không có đội (mục 9 cấm khi mô hình chưa cho phép).
- Danh mục dịch vụ và giá cuối: dữ liệu cấu hình, theo D4.
