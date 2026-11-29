# CertLab

Ứng dụng ôn tập và thi thử bốn chứng chỉ Claude. Đề thi thử có thể chọn số câu, khoảng câu nguồn và xáo trộn phương án trả lời. Đề đầy đủ có 120 phút; đề ngắn có thời gian tương ứng. Đáp án chỉ hiện sau khi nộp. Dữ liệu câu hỏi, bản dịch, đáp án, giải thích và hình minh họa được mã hóa bằng AES-256-GCM trước khi đưa vào repo này. Mật khẩu không nằm trong mã nguồn.

## Truy cập

Mở GitHub Pages của repo và đăng nhập bằng tài khoản do chủ dự án cung cấp. Khóa giải mã được tạo trong trình duyệt bằng PBKDF2-SHA256. Tiến độ học và bài thi thử lưu trên từng trình duyệt. Sau khi tải lại trang, cần đăng nhập lại.

## Giới hạn bảo mật

Đây là ứng dụng tĩnh. Người khác có thể tải bản mã và thử đoán mật khẩu ngoại tuyến; mật khẩu yếu có thể bị phá. Nếu cần bảo vệ nội dung nghiêm ngặt hoặc cấp tài khoản riêng, hãy dùng máy chủ với xác thực thực sự.
