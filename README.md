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

- Trung bình tích luỹ theo tín chỉ, môn học nhiều lần lấy lần cao nhất, môn 0 tín chỉ là môn điều kiện và không tính vào trung bình.
- Môn chưa có điểm được để riêng, không tính là 0.
- Màn hình ưu tiên điểm hệ 10. Trung bình năm học gộp cả kỳ phụ và kỳ hè, môn học lại trong năm lấy lần cao nhất.
- Xếp loại hệ 4: Xuất sắc từ 3,6; Giỏi từ 3,2; Khá từ 2,5; Trung bình khá từ 2,3; Trung bình từ 2,0.
- Thêm cột vào trang `Học viên` thì cột tự hiện trên web. Cột có tên bắt đầu bằng "Ghi chú" chỉ quản trị viên thấy.
