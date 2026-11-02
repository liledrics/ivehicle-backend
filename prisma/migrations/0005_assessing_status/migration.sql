-- R3: trạng thái kiểm tra, chờ duyệt phương án, vận chuyển; cờ tranh chấp. Giá trị mới dùng ở 0006 trở đi.
ALTER TYPE job_status ADD VALUE 'assessing';
ALTER TYPE job_status ADD VALUE 'awaiting_service_consent';
ALTER TYPE job_status ADD VALUE 'transporting';
ALTER TYPE flag_kind ADD VALUE 'dispute';
