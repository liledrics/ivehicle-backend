# App kỹ thuật viên iVehicle

React Native (Expo SDK 58, TypeScript), giao diện theo HIG của Apple. App nối thẳng vào **backend iVehicle đang chạy sẵn** (`Downloads/Ivehicle update/backend`, cổng 8080), dùng đúng các route kỹ thuật viên của nó. App không chạy và không cần backend riêng; thư mục gốc repo này (`ivehicle-backend`) là một thiết kế khác và app không dùng tới.

## Chạy

```bash
npm install
npm run check:backend                      # chỉ đọc: /health và /catalog/branches
EXPO_PUBLIC_API_URL=http://<IP máy dev>:8080 npx expo start --ios
```

- Mặc định app gọi `http://localhost:8080` (đủ cho iOS Simulator). Máy thật không gọi được `localhost` của máy dev nên phải đặt IP máy dev hoặc địa chỉ server đã triển khai.
- Đăng nhập bằng **email và mã một lần** do quản trị viên gara cấp (`POST /auth/code`; mã hiệu lực 24 giờ, dùng một lần, sai 5 lần thì huỷ). Tài khoản phải có vai trò `technician` và được gán một xe cứu hộ.
- `EXPO_PUBLIC_DEV_EMAIL` / `EXPO_PUBLIC_DEV_CODE` điền sẵn form đăng nhập khi phát triển. Đừng đặt mã thật vào tệp nào được commit.

## Luồng làm việc

Backend quyết định trạng thái: `assigned → en_route → on_site → completed` (hoặc `cancelled`), chuyển sai thứ tự trả 409.

| Trạng thái | Việc làm được trong app | API |
|---|---|---|
| `assigned` | Nhận ca và xuất phát | `POST /rescue/requests/:id/accept` |
| `en_route` | Đã tới nơi; chụp ảnh hiện trường; app gửi vị trí xe mỗi 15 giây | `POST .../status {status:"on_site"}`, `POST .../photos`, `POST /rescue-vehicles/mine/location` |
| `on_site` | Ghi phụ tùng đã dùng (kho trên xe, bị trừ ngay); chụp ảnh; hoàn tất kèm ghi chú | `GET /stock`, `POST .../parts`, `POST .../complete` |

Danh sách ca: `GET /rescue/requests` (kỹ thuật viên chỉ thấy ca được giao), làm mới mỗi 5 giây và khi kéo xuống. Xe của bạn: `GET /rescue-vehicles`.

## Giới hạn của API sẵn có (app không giả lập)

- Không có thao tác **từ chối ca**: muốn từ chối thì gọi điều phối, nên app không có nút đó.
- Không có báo giá, duyệt chi phí, nghiệm thu hay thu tiền: `estimateVnd` do server tính từ quãng đường tới chi nhánh, app chỉ hiển thị cùng phụ tùng đã dùng.
- Realtime của server là SSE (`GET /rescue/stream`); React Native không có `EventSource`, nên app hỏi lại mỗi 5 giây. Thay bằng `react-native-sse` khi cần tiết kiệm pin.
- Thông báo đẩy (`POST /me/devices`) cần token APNs, chỉ có ở bản build riêng (không có trong Expo Go).
- Ảnh tối đa 5 MB và 20 ảnh mỗi ca (giới hạn của server).

## Kiểm thử

```bash
npm test          # 14 test: bảng nút theo trạng thái, kiểm tra số lượng, hợp đồng với API (đường dẫn, nội dung, lỗi, ảnh)
npm run typecheck
```

Chưa kiểm thử với tài khoản kỹ thuật viên thật vì cần mã đăng nhập do quản trị viên cấp. Đã kiểm trên Simulator: màn đăng nhập gọi được backend thật và hiện đúng lỗi tiếng Việt của server khi sai mã.

## Giao diện theo HIG của Apple

Rà soát theo bảy nguyên tắc: rõ ràng, nhường chỗ cho nội dung, chiều sâu, nhất quán, phản hồi, người dùng chủ động, toàn vẹn thẩm mỹ gồm trợ năng.

| Nguyên tắc | Cách làm |
|---|---|
| Rõ ràng | Mỗi bước có một câu chỉ việc tiếp theo (`HINT`); trạng thái = chấm màu + chữ; số tiền dùng chữ số đều |
| Nhường chỗ cho nội dung | Màu hệ thống (`PlatformColor`), nền inset-grouped, một màu nhấn duy nhất |
| Chiều sâu | Sheet `pageSheet` cho hoàn tất và phụ tùng; thanh hành động ghim đáy |
| Nhất quán | Một bộ thành phần `src/ui.tsx`: thanh điều hướng, Large Title, hàng danh sách, nút 50pt, action sheet gốc |
| Phản hồi | Haptic khi thành công/lỗi, nút có trạng thái đang xử lý, kéo xuống để làm mới |
| Người dùng chủ động | Hộp xác nhận trước việc không hoàn tác (hoàn tất, đăng xuất); sheet có "Huỷ" và kéo xuống để đóng |
| Trợ năng | Dark Mode, Dynamic Type (tiêu đề co vừa khung, hàng xếp dọc khi chữ rất lớn), vùng chạm ≥ 44pt, nhãn trợ năng |

Chưa làm: vuốt cạnh trái để quay lại và Large Title thu gọn khi cuộn (cần `@react-navigation/native-stack`), Reduce Motion.

## Chạy trên iOS Simulator

- Bàn phím phần cứng của giả lập có thể ở bố cục AZERTY nên gõ `@` và số dễ sai; dùng `EXPO_PUBLIC_DEV_EMAIL`.
- Đặt vị trí giả lập: `xcrun simctl location booted set 10.78,106.70`. Chọn "Allow While Using App" khi được hỏi quyền vị trí.
- Chạy `expo start` với `CI=1` thì Metro không theo dõi file: sửa mã xong phải khởi động lại Metro (thêm `--clear`) và `xcrun simctl terminate booted host.exp.Exponent` trước khi mở lại.
- Kiểm tra giao diện: `xcrun simctl ui booted appearance dark` và `... content_size accessibility-extra-large` (trả về `light` và `large`).
