# Sổ học viên

Phần mềm quản lý thông tin và kết quả học tập của học viên. Giao diện là trang tĩnh (GitHub Pages), dữ liệu nằm trong Google Trang tính, Google Apps Script làm máy chủ và kiểm tra quyền.

**Kho mã này công khai. Không đưa tệp điểm, danh sách học viên hay mật khẩu vào đây.**

| Vai trò | Xem | Sửa |
|---|---|---|
| Quản trị viên | Tất cả các lớp | Nhập điểm, sửa thông tin, cấp tài khoản, đổi mật khẩu học viên |
| Lớp trưởng | Lớp mình | Không |
| Học viên | Bản thân | Không |

## Cài đặt

1. Tạo bảng tính mới, mở **Tiện ích mở rộng > Apps Script**, dán `apps-script/Code.gs`, lưu.
2. Tải lại bảng tính. Trong thực đơn **Sổ học viên**, chọn **Thiết lập các trang tính**, rồi **Đặt mật khẩu quản trị viên**.
3. Trong Apps Script chọn **Triển khai > Tùy chọn triển khai mới > Ứng dụng web**, thực thi với tư cách **Tôi**, quyền truy cập **Bất kỳ ai**.
4. Dán địa chỉ `/exec` vào `config.js`.

Khi sửa `Code.gs`: **Triển khai > Quản lý các tùy chọn triển khai > Chỉnh sửa > Phiên bản mới**.

## Cách tính

- Mọi điểm hiển thị theo hệ 10, trung bình nhân hệ số tín chỉ.
- Cấp bậc: môn học trong học kỳ, học kỳ trong năm học, năm học trong khoá.
- Môn học hoặc thi nhiều lần chỉ tính một lần: đặt ở học kỳ học đầu tiên, lấy điểm cao nhất. Vì vậy trung bình học kỳ có thể cao hơn số in trong tệp gốc.
- Môn 0 tín chỉ là môn điều kiện, môn chưa có điểm để riêng; cả hai không tính vào trung bình.
- Xếp loại: Xuất sắc từ 9; Giỏi từ 8; Khá từ 7; Trung bình từ 5; Yếu dưới 5. Đổi mốc ở đầu tệp `calc.js`.
- Thêm cột vào trang `Học viên` thì cột tự hiện trên web. Cột có tên bắt đầu bằng "Ghi chú" chỉ quản trị viên thấy.

## Mật khẩu

Học viên và lớp trưởng bắt buộc đổi mật khẩu ở lần đăng nhập đầu và sau mỗi lần quản trị viên đặt lại. Bảng tính chỉ giữ mã băm nên không ai xem được mật khẩu; quản trị viên đặt lại hoặc khoá tài khoản bất cứ lúc nào.
