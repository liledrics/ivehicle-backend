-- R1: tiếp nhận cứu hộ. Khách không GPS hoặc không rõ lỗi vẫn tạo được ca; mã ca RQ-xxxx; chống gửi trùng.
CREATE TYPE vehicle_kind AS ENUM ('motorbike', 'car');
CREATE TYPE power_type   AS ENUM ('petrol', 'diesel', 'electric', 'unknown');
CREATE TYPE symptom      AS ENUM ('no_start', 'flat_tire', 'stalled', 'cannot_move', 'accident', 'unknown');
CREATE TYPE urgency      AS ENUM ('normal', 'priority', 'immediate');

CREATE SEQUENCE rescue_job_code_seq;

ALTER TABLE rescue_job
  ALTER COLUMN lat DROP NOT NULL,
  ALTER COLUMN lng DROP NOT NULL,
  ALTER COLUMN description DROP NOT NULL,
  ADD COLUMN code text NOT NULL DEFAULT 'RQ-' || lpad(nextval('rescue_job_code_seq')::text, 4, '0'),
  ADD COLUMN vehicle_kind vehicle_kind,
  ADD COLUMN power_type power_type NOT NULL DEFAULT 'unknown',
  ADD COLUMN symptom symptom NOT NULL DEFAULT 'unknown',
  ADD COLUMN urgency urgency NOT NULL DEFAULT 'normal',
  ADD COLUMN location_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN owner_dispatcher_id uuid REFERENCES staff (id),
  ADD CONSTRAINT rescue_job_code_key UNIQUE (code),
  ADD CONSTRAINT rescue_job_latlng_pair CHECK ((lat IS NULL) = (lng IS NULL)),
  ADD CONSTRAINT rescue_job_has_location CHECK (lat IS NOT NULL OR address IS NOT NULL);

-- Việc cũ có toạ độ nên đã được xác minh.
UPDATE rescue_job SET location_verified = true WHERE lat IS NOT NULL;

-- Một (người gửi, khoá) ứng với đúng một việc; request_hash phát hiện cùng khoá nhưng khác nội dung.
CREATE TABLE idempotency_key (
  actor_id     uuid NOT NULL,
  key          text NOT NULL,
  request_hash text NOT NULL,
  job_id       uuid NOT NULL REFERENCES rescue_job (id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, key)
);
