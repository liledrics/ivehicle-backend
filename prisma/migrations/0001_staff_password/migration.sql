-- Giai đoạn 1: mật khẩu băm (argon2id) cho nhân sự. NULL nghĩa là chưa đặt mật khẩu, không đăng nhập được.
ALTER TABLE staff ADD COLUMN password_hash text;
