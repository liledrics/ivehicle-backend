# App kỹ thuật viên

React Native (Expo SDK 58, TypeScript) cho kỹ thuật viên cứu hộ. Dùng đúng API ở `../../openapi.yaml`, đăng nhập bằng tài khoản `technician`.

## Chạy

```bash
npm install
EXPO_PUBLIC_API_URL=http://<IP máy dev>:3000 npx expo start
```

Backend: `npm run dev` ở thư mục gốc (cần `npm run db:seed` để có tài khoản `ktv1@ivehicle.dev`, mật khẩu mặc định ở `scripts/seed.ts`). Máy thật không gọi được `localhost` của máy dev, nên phải đặt IP máy dev. Chưa chạy thử trên thiết bị/giả lập; đã kiểm tra bằng `tsc`, `vitest` và bundle web.

## Chạy trên iOS Simulator

Đã chạy thử trên iPhone 17 (Expo Go): đăng nhập, nhận lời mời, di chuyển, kiểm tra, gửi báo giá, báo kết quả, thu tiền; trạng thái do khách duyệt/nghiệm thu (gọi API bên ngoài app) hiện lên sau tối đa 5 giây.

- Bàn phím phần cứng của giả lập có thể đang ở bố cục khác (AZERTY) nên gõ `@`, số và ký tự đặc biệt dễ sai. Đặt `EXPO_PUBLIC_DEV_EMAIL` và `EXPO_PUBLIC_DEV_PASSWORD` để điền sẵn form đăng nhập.
- Lời mời nhận ca chỉ có 30 giây (`TEAM_TTL_SECONDS` của backend); khi thử bằng tay đặt `TEAM_TTL_SECONDS=600 OFFER_TTL_SECONDS=600` cho backend.
- Giả lập tự xin quyền vị trí khi nhận ca; chọn "Allow While Using App". Đặt vị trí giả lập bằng `xcrun simctl location booted set 10.78,106.70`.
- Chạy `expo start` với `CI=1` thì Metro không theo dõi file: sửa mã xong phải khởi động lại Metro (thêm `--clear`) rồi `xcrun simctl terminate booted host.exp.Exponent` trước khi mở lại, nếu không giả lập vẫn chạy bản cũ.
- Kiểm tra giao diện: `xcrun simctl ui booted appearance dark` và `xcrun simctl ui booted content_size accessibility-extra-large` (trả về mặc định bằng `light` và `large`).

## Giao diện theo HIG của Apple

Bảy nguyên tắc dùng để rà soát (theo Human Interface Guidelines): rõ ràng (Clarity), nhường chỗ cho nội dung (Deference), chiều sâu (Depth), nhất quán (Consistency), phản hồi (Feedback), người dùng chủ động (User control), toàn vẹn thẩm mỹ gồm trợ năng (Aesthetic integrity).

| Nguyên tắc | Cách làm trong app |
|---|---|
| Rõ ràng | Mỗi bước có một câu chỉ việc tiếp theo dưới tiêu đề (`HINT`); trạng thái = chấm màu + chữ; số tiền dùng chữ số đều (tabular); đồng hồ lời mời dạng phút:giây |
| Nhường chỗ cho nội dung | Màu hệ thống (`PlatformColor`), nền nhóm inset-grouped, không viền/đổ bóng trang trí; màu nhấn duy nhất là tint hệ thống |
| Chiều sâu | Sheet kiểu iOS (`pageSheet`) cho báo giá/kết quả/thu tiền; thanh hành động ghim đáy tách bằng đường kẻ mảnh |
| Nhất quán | Thanh điều hướng (chevron + tên màn trước), Large Title, hàng danh sách, nút 50pt cùng một bộ `src/ui.tsx`; segmented control và action sheet gốc |
| Phản hồi | Haptic khi thành công/lỗi, nút có trạng thái đang xử lý, kéo xuống để làm mới, đồng hồ đếm ngược đổi màu khi còn dưới 30 giây |
| Người dùng chủ động | Xác nhận bằng Alert trước việc không hoàn tác (gửi kết quả, đăng xuất); sheet có "Huỷ" và kéo xuống để đóng |
| Toàn vẹn thẩm mỹ, trợ năng | Dark Mode, Dynamic Type (tiêu đề co vừa khung, hàng xếp dọc khi chữ rất lớn), vùng chạm tối thiểu 44pt, nhãn trợ năng cho nút/trạng thái |

Chưa làm: vuốt cạnh trái để quay lại và Large Title thu gọn khi cuộn (cần thư viện điều hướng gốc như `@react-navigation/native-stack`), Reduce Motion (app chưa có hoạt ảnh tự chế), SF Symbols ngoài chevron/cảnh báo.

## Màn hình

| Màn hình | Việc làm được |
|---|---|
| Đăng nhập | Email và mật khẩu; chặn tài khoản không phải kỹ thuật viên |
| Ca của xe bạn | Ca đang làm lên trước; hỏi lại máy chủ mỗi 5 giây |
| Chi tiết ca | Nút theo trạng thái (`src/actions.ts`): nhận/từ chối lời mời (đếm ngược 30 giây), di chuyển, tới nơi, kiểm tra, gửi báo giá, báo kết quả, thu tiền; mở bản đồ dẫn đường; gửi vị trí xe mỗi 15 giây khi đang có ca |

## Quy tắc đáng biết

- Không có nút "bắt đầu làm": `in_progress` và `transporting` chỉ vào được khi khách duyệt báo giá.
- Báo giá mới thay báo giá cũ. Form khởi đầu từ các dòng của bản đã duyệt để không quên khoản đã tính; khoản không thu nữa thì thêm dòng "Miễn" (app tự đổi thành số âm).
- Mã biên nhận thu tiền sinh một lần khi mở form, nên bấm gửi hai lần vẫn chỉ ghi một dòng.
- Ca chỉ hoàn tất sau khi khách nghiệm thu; kỹ thuật viên chỉ báo kết quả.

## Chưa làm

Thông báo đẩy (cần `PushProvider` thật ở backend), SSE thay cho hỏi lại, chụp/tải ảnh (`POST /jobs/:id/photos`), ghi phụ tùng đã dùng (`POST /jobs/:id/parts`), xem kho xe, gọi điện cho khách (API chưa trả số điện thoại), chế độ ngoại tuyến, chạy nền để gửi vị trí khi app bị khoá màn hình.
