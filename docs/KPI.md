# Chỉ số (`GET /reports/kpis`)

Phạm vi: việc có `rescue_job.created_at` trong `[from, to)`. Bỏ `from`/`to` nghĩa là không giới hạn phía đó.
Giá trị `null` nghĩa là không có dữ liệu để tính (mẫu số bằng 0).

| Chỉ số | Công thức | Độ chính xác |
|---|---|---|
| `total_jobs` | Số việc trong phạm vi, mọi trạng thái. | Chính xác. |
| `avg_response_minutes` | Trung bình của `(lần job_event to_status = 'assigned' hoặc 'accepted' đầu tiên; luồng đề xuất đội đi thẳng tới 'accepted') − rescue_job.created_at`, tính bằng phút, chỉ trên việc đã được gán ít nhất một lần. Việc bị từ chối rồi gán lại vẫn tính lần gán đầu tiên. | Chính xác theo định nghĩa này. Việc chưa từng được gán không vào mẫu số. |
| `onsite_resolution_rate` | `số việc completed có kết quả tại chỗ (fixed_onsite, temp_support, hoặc chưa ghi kết quả) / (số việc completed + số việc towing_needed cũ)`. Việc completed với kết quả towed nằm ở mẫu số, không ở tử số. Việc huỷ, chưa phục vụ được hay đang chạy không vào mẫu số. | Chính xác theo định nghĩa này. |
| `parts_fulfillment_rate` | `số đề xuất bổ sung approved / (approved + rejected)`, theo `replenishment_request.created_at` trong phạm vi; đề xuất đang pending không tính. | **Chỉ là số thay thế.** Tỷ lệ đáp ứng phụ tùng đúng nghĩa (bao nhiêu việc có sẵn phụ tùng cần dùng) không tính được: khi xe thiếu hàng, API trả 409 và không lưu lại lần thiếu đó. Muốn tính đúng cần thêm bảng ghi nhu cầu phụ tùng không đáp ứng được. |

Kiểm thử `test/reports.test.ts` dùng dữ liệu mẫu có đáp án tính tay.
