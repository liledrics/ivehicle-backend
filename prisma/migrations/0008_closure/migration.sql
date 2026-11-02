-- R4: kết quả cứu hộ, nghiệm thu, ghi nhận tiền (thủ công, chưa có cổng thanh toán).
CREATE TYPE job_outcome    AS ENUM ('fixed_onsite', 'temp_support', 'towed', 'cancelled', 'unfulfilled');
CREATE TYPE payment_status AS ENUM ('not_due', 'pending', 'paid', 'reconciling');
CREATE TYPE payment_method AS ENUM ('cash', 'transfer');

ALTER TABLE rescue_job
  ADD COLUMN outcome          job_outcome,
  ADD COLUMN result_note      text,
  ADD COLUMN accepted_at      timestamptz,
  ADD COLUMN accepted_by_kind actor_kind,
  ADD COLUMN accepted_by_id   uuid,
  ADD COLUMN payment_status   payment_status NOT NULL DEFAULT 'not_due',
  ADD COLUMN amount_due       integer CHECK (amount_due >= 0),
  ADD COLUMN amount_paid      integer NOT NULL DEFAULT 0 CHECK (amount_paid >= 0);

-- Mỗi giao dịch thu tiền chỉ được ghi một lần; gửi lại cùng external_ref không sinh dòng thứ hai.
CREATE TABLE payment_record (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id       uuid NOT NULL REFERENCES rescue_job (id),
  amount       integer NOT NULL CHECK (amount > 0),
  method       payment_method NOT NULL,
  external_ref text NOT NULL,
  recorded_by  uuid NOT NULL REFERENCES staff (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payment_record_ref UNIQUE (job_id, external_ref)
);

-- Sửa lỗi ở 0004/0006: xe vẫn bận khi đang kiểm tra, chờ khách duyệt hoặc vận chuyển.
DROP INDEX rescue_job_one_active_per_vehicle;
CREATE UNIQUE INDEX rescue_job_one_active_per_vehicle ON rescue_job (assigned_vehicle_id)
  WHERE status IN ('confirming_team', 'assigned', 'accepted', 'en_route', 'arrived', 'assessing',
                   'awaiting_service_consent', 'in_progress', 'transporting');
