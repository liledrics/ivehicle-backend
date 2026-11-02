-- R2: đề xuất đội, giữ chỗ, năng lực xe, cờ cần can thiệp.
CREATE TYPE offer_status AS ENUM ('proposed', 'accepted_by_customer', 'team_confirmed', 'expired', 'declined', 'superseded');
CREATE TYPE flag_kind    AS ENUM ('no_team', 'late', 'immediate');

ALTER TABLE rescue_vehicle ADD COLUMN on_duty boolean NOT NULL DEFAULT true;

-- Xe nhận được loại xe và động lực nào. Không có dòng nghĩa là không nhận (xe điện cần khai báo rõ).
CREATE TABLE vehicle_capability (
  vehicle_id   uuid NOT NULL REFERENCES rescue_vehicle (id) ON DELETE CASCADE,
  vehicle_kind vehicle_kind NOT NULL,
  power_type   power_type NOT NULL,
  PRIMARY KEY (vehicle_id, vehicle_kind, power_type)
);

CREATE TABLE dispatch_offer (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id             uuid NOT NULL REFERENCES rescue_job (id),
  vehicle_id         uuid NOT NULL REFERENCES rescue_vehicle (id),
  status             offer_status NOT NULL DEFAULT 'proposed',
  eta_minutes        integer CHECK (eta_minutes >= 0),
  inspection_fee     integer CHECK (inspection_fee >= 0),
  undetermined_note  text,
  expires_at         timestamptz NOT NULL,
  team_expires_at    timestamptz,
  consented_by_kind  actor_kind,
  consented_by_id    uuid,
  consent_channel    text,
  created_by         uuid REFERENCES staff (id),
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX dispatch_offer_job ON dispatch_offer (job_id);
-- Một ca một đề xuất còn hiệu lực, và một xe chỉ được giữ cho một đề xuất.
CREATE UNIQUE INDEX dispatch_offer_one_live_per_job ON dispatch_offer (job_id) WHERE status IN ('proposed', 'accepted_by_customer');
CREATE UNIQUE INDEX dispatch_offer_one_live_per_vehicle ON dispatch_offer (vehicle_id) WHERE status IN ('proposed', 'accepted_by_customer');

-- Một xe chỉ có một ca đang hoạt động (đảo quyết định "gán xe không kiểm tra xe đang bận").
CREATE UNIQUE INDEX rescue_job_one_active_per_vehicle ON rescue_job (assigned_vehicle_id)
  WHERE status IN ('confirming_team', 'assigned', 'accepted', 'en_route', 'arrived', 'in_progress');

CREATE TABLE job_flag (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id         uuid NOT NULL REFERENCES rescue_job (id),
  kind           flag_kind NOT NULL,
  owner_staff_id uuid REFERENCES staff (id),
  opened_at      timestamptz NOT NULL DEFAULT now(),
  closed_at      timestamptz
);
CREATE UNIQUE INDEX job_flag_one_open ON job_flag (job_id, kind) WHERE closed_at IS NULL;
CREATE INDEX job_flag_open ON job_flag (opened_at) WHERE closed_at IS NULL;
