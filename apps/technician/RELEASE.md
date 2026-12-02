# Phát hành app kỹ thuật viên iVehicle

Trạng thái: **mã nguồn và cấu hình đã sẵn sàng build phát hành**. Những việc còn lại cần tài khoản, chi phí hoặc quyết định của chủ dự án, nên mình không tự làm.

## Đã làm trong mã

| Hạng mục | Chi tiết |
|---|---|
| Định danh | `app.json`: tên "iVehicle Kỹ thuật viên", bundle id `com.ivehicle.technician` (cùng họ với app khách `com.ivehicle.customer`), version 1.0.0, build 1 (EAS tự tăng), iPhone only, ngôn ngữ gốc `vi`, Dark Mode tự động |
| Quyền (Info.plist, tiếng Việt) | Vị trí khi đang dùng, camera, thư viện ảnh. Không xin vị trí nền, không xin micro; đã tắt các chuỗi "Always" mặc định |
| Bảo mật mạng | Bản phát hành chỉ chạy với `https://`; HTTP/localhost/chưa cấu hình thì app báo lỗi cấu hình và **không gửi** email hay mã đăng nhập (`src/config.ts`). `scripts/check-release.mjs` chặn build sai trước khi build. ATS tắt `NSAllowsArbitraryLoads` |
| Phiên | Token lưu trong Keychain (`expo-secure-store`), 401 thì đăng xuất; biến điền sẵn đăng nhập chỉ có tác dụng khi `__DEV__` |
| Ổn định | `ErrorBoundary` (không trắng màn hình), làm mới ngay khi vào lại app, báo lỗi mạng bằng tiếng Việt |
| Thương hiệu | Màu tint #1D4ED8/#60A5FA lấy từ app khách; icon, splash, adaptive icon dạng **tạm** (cờ lê trắng nền xanh, chấm cam) |
| Kiểm tra | `expo-doctor` 20/20; `expo prebuild` sinh đúng Info.plist; 16 test; typecheck |
| Quyền riêng tư | Hàng "Chính sách quyền riêng tư" hiện khi đặt `EXPO_PUBLIC_PRIVACY_URL`; ghi chú vị trí chỉ gửi khi đang làm ca |

## Cần bạn làm (tài khoản, chi phí hoặc quyết định)

1. **Triển khai backend iVehicle lên máy chủ có HTTPS.** Backend dùng Blueprint `render.yaml` (repo `ivehicle`); `eas.json` đã trỏ `EXPO_PUBLIC_API_URL` tới `https://ivehicle-api.onrender.com`. Nếu Render cấp URL khác (thêm hậu tố), sửa lại trong `eas.json`.
2. **Apple Developer Program** (thành viên trả phí hằng năm) để ký app, TestFlight và App Store. Không có tài khoản này thì không đưa lên iPhone ngoài chế độ phát triển được.
3. **Tài khoản Expo/EAS** (có gói miễn phí): `npx eas-cli login`, `npx eas-cli init` (ghi `projectId` vào `app.json`), rồi `npx eas-cli build -p ios --profile production`. Mình không chạy các lệnh này vì cần đăng nhập và có thể tốn hạn mức.
4. **Xác nhận bundle id** `com.ivehicle.technician` (hoặc đổi trong `app.json` trước lần build đầu; sau khi đăng ký trên Apple thì khó đổi).
5. **Icon thương hiệu chính thức** thay cho icon tạm trong `assets/` (1024×1024, không trong suốt cho `icon.png`).
6. **Đường dẫn chính sách quyền riêng tư** công khai (App Store bắt buộc), đặt vào `EXPO_PUBLIC_PRIVACY_URL`. Nội dung phải nêu: thu thập email, vị trí xe khi làm ca, ảnh hiện trường, và dữ liệu lưu ở máy chủ iVehicle.
7. **Tài khoản demo cho App Review.** Đăng nhập bằng mã một lần hết hạn sau 24 giờ và chỉ dùng được một lần, nên người duyệt của Apple không đăng nhập được. Cần một trong hai: (a) tài khoản demo có mã còn hiệu lực lúc duyệt (cấp lại mã ngay trước khi nộp và ghi trong "App Review Information"), hoặc (b) nhờ đội backend thêm cách đăng nhập demo cố định. Thiếu việc này, Apple thường từ chối vì không dùng thử được (Guideline 2.1).
8. **Thông báo đẩy cho kỹ thuật viên** (khi điều phối giao ca mới): backend hiện chỉ đẩy thông báo cho *chủ xe*, không đẩy cho kỹ thuật viên, nên app chưa có gì để đăng ký. Cần backend gửi push khi giao ca; sau đó app đăng ký token APNs qua `POST /me/devices` (bản build riêng, không có trong Expo Go).
9. **Giám sát lỗi** (ví dụ Sentry) chưa gắn vì cần tài khoản và quyết định về dữ liệu gửi đi. Hiện app chỉ ghi tên lỗi UI ra console.

## Quy trình build

```bash
# 1. Kiểm tra cấu hình phát hành (đặt biến giống profile production)
EXPO_PUBLIC_API_URL=https://<máy chủ> EXPO_PUBLIC_PRIVACY_URL=https://<chính sách> npm run check:release
npm test && npm run typecheck && npx expo-doctor

# 2. Build và gửi TestFlight (sau khi có Apple Developer và EAS)
npx eas-cli build -p ios --profile production
npx eas-cli submit -p ios --profile production
```

Nên chạy một vòng TestFlight nội bộ trên iPhone thật trước khi nộp App Store: kiểm vị trí, camera, Dark Mode, Dynamic Type và mạng yếu — mình mới kiểm trên Simulator.

## Gợi ý nội dung App Store Connect (nháp, sửa theo thực tế)

- **Tên:** iVehicle Kỹ thuật viên · **Danh mục:** Business (hoặc Utilities) · **Độ tuổi:** 4+ · **Giá:** miễn phí
- **Mô tả ngắn:** Nhận và xử lý ca cứu hộ xe được điều phối: nhận ca, báo đã tới nơi, ghi phụ tùng, chụp ảnh hiện trường, hoàn tất.
- **Ghi chú cho người duyệt:** app dành cho nhân viên gara; tài khoản do quản trị viên cấp; kèm email và mã demo (xem mục 7); vị trí chỉ dùng khi đang làm ca.
- **Ảnh chụp màn hình:** lấy từ Simulator iPhone cỡ 6.9" (đăng nhập, danh sách ca, chi tiết ca, ghi phụ tùng).

## Giới hạn đã biết của bản 1.0

Không có từ chối ca và không có báo giá/thu tiền (backend không có); cập nhật bằng hỏi lại mỗi 5 giây thay vì thời gian thực; chưa vuốt cạnh để quay lại và Large Title thu gọn (cần thư viện điều hướng gốc); vị trí chỉ gửi khi app đang mở; chưa có hoạt ảnh nên chưa xử lý Reduce Motion.
