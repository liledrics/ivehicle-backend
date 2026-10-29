-- iVehicle: cơ sở dữ liệu cứu hộ phương tiện. PostgreSQL 16.
-- Tệp này là migration đầu tiên. Không sửa sau khi đã chạy; thay đổi đi vào migration mới.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE staff_role     AS ENUM ('dispatcher', 'technician', 'warehouse', 'admin');
CREATE TYPE job_status     AS ENUM ('new', 'assigned', 'accepted', 'en_route', 'arrived', 'in_progress',
                                    'completed', 'towing_needed', 'cancelled');
CREATE TYPE location_kind  AS ENUM ('central', 'vehicle');
CREATE TYPE movement_type  AS ENUM ('receive', 'issue_to_job', 'transfer', 'adjust');
CREATE TYPE request_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE actor_kind     AS ENUM ('customer', 'staff', 'system');

-- Khách hàng: đăng nhập bằng số điện thoại.
CREATE TABLE customer (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone      text NOT NULL UNIQUE,
  full_name  text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Vị trí giữ hàng: một kho trung tâm và mỗi xe cứu hộ là một vị trí.
CREATE TABLE stock_location (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  kind location_kind NOT NULL
);
CREATE UNIQUE INDEX stock_location_one_central ON stock_location (kind) WHERE kind = 'central';

CREATE TABLE rescue_vehicle (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plate        text NOT NULL UNIQUE,
  name         text NOT NULL,
  location_id  uuid NOT NULL UNIQUE REFERENCES stock_location (id),
  last_lat     double precision CHECK (last_lat BETWEEN -90 AND 90),
  last_lng     double precision CHECK (last_lng BETWEEN -180 AND 180),
  last_seen_at timestamptz,
  active       boolean NOT NULL DEFAULT true
);

-- Nhân sự nội bộ. Kỹ thuật viên gắn với một xe qua vehicle_id.
CREATE TABLE staff (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL,
  full_name  text NOT NULL,
  role       staff_role NOT NULL,
  vehicle_id uuid REFERENCES rescue_vehicle (id),
  locked_at  timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX staff_email_lower ON staff (lower(email));
CREATE INDEX staff_vehicle ON staff (vehicle_id);

CREATE TABLE part (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku           text NOT NULL UNIQUE,
  name          text NOT NULL,
  unit          text NOT NULL DEFAULT 'cái',
  reorder_point integer NOT NULL DEFAULT 0 CHECK (reorder_point >= 0)
);

-- Không có dòng nào cho một phụ tùng nghĩa là phụ tùng dùng chung, không cần kiểm tra.
CREATE TABLE part_compatibility (
  part_id       uuid NOT NULL REFERENCES part (id) ON DELETE CASCADE,
  vehicle_make  text NOT NULL,
  vehicle_model text NOT NULL,
  PRIMARY KEY (part_id, vehicle_make, vehicle_model)
);

-- Tồn kho hiện tại. Chỉ trigger của stock_movement được ghi vào bảng này.
CREATE TABLE stock_level (
  part_id     uuid NOT NULL REFERENCES part (id),
  location_id uuid NOT NULL REFERENCES stock_location (id),
  qty         integer NOT NULL DEFAULT 0 CONSTRAINT stock_level_qty_nonneg CHECK (qty >= 0),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (part_id, location_id)
);

CREATE TABLE rescue_job (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id         uuid NOT NULL REFERENCES customer (id),
  status              job_status NOT NULL DEFAULT 'new',
  lat                 double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng                 double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  address             text,
  description         text NOT NULL,
  vehicle_make        text,
  vehicle_model       text,
  vehicle_plate       text,
  assigned_vehicle_id uuid REFERENCES rescue_vehicle (id),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rescue_job_status ON rescue_job (status);
CREATE INDEX rescue_job_customer ON rescue_job (customer_id);
CREATE INDEX rescue_job_vehicle ON rescue_job (assigned_vehicle_id);

-- Dòng thời gian của việc. Mỗi lần đổi trạng thái thêm một dòng.
CREATE TABLE job_event (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id      uuid NOT NULL REFERENCES rescue_job (id),
  from_status job_status,
  to_status   job_status NOT NULL,
  actor_kind  actor_kind NOT NULL,
  actor_id    uuid,
  vehicle_id  uuid REFERENCES rescue_vehicle (id),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX job_event_job ON job_event (job_id, id);

CREATE TABLE job_photo (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id      uuid NOT NULL REFERENCES rescue_job (id),
  storage_key text NOT NULL UNIQUE,
  actor_kind  actor_kind NOT NULL,
  actor_id    uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX job_photo_job ON job_photo (job_id);

-- Sổ cái tồn kho, chỉ được thêm dòng. qty luôn dương; chiều đi do from/to quyết định.
CREATE TABLE stock_movement (
  id               integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type             movement_type NOT NULL,
  part_id          uuid NOT NULL REFERENCES part (id),
  qty              integer NOT NULL CHECK (qty > 0),
  from_location_id uuid REFERENCES stock_location (id),
  to_location_id   uuid REFERENCES stock_location (id),
  job_id           uuid REFERENCES rescue_job (id),
  created_by       uuid REFERENCES staff (id),
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT stock_movement_shape CHECK (
    CASE type
      WHEN 'receive'      THEN from_location_id IS NULL AND to_location_id IS NOT NULL AND job_id IS NULL
      WHEN 'issue_to_job' THEN from_location_id IS NOT NULL AND to_location_id IS NULL AND job_id IS NOT NULL
      WHEN 'transfer'     THEN from_location_id IS NOT NULL AND to_location_id IS NOT NULL
                               AND from_location_id <> to_location_id AND job_id IS NULL
      WHEN 'adjust'       THEN (from_location_id IS NULL) <> (to_location_id IS NULL) AND job_id IS NULL
    END
  )
);
CREATE INDEX stock_movement_part ON stock_movement (part_id);
CREATE INDEX stock_movement_job ON stock_movement (job_id);

-- Đề xuất bổ sung hàng từ kho trung tâm lên xe.
CREATE TABLE replenishment_request (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  part_id        uuid NOT NULL REFERENCES part (id),
  qty            integer NOT NULL CHECK (qty > 0),
  to_location_id uuid NOT NULL REFERENCES stock_location (id),
  status         request_status NOT NULL DEFAULT 'pending',
  requested_by   uuid NOT NULL REFERENCES staff (id),
  decided_by     uuid REFERENCES staff (id),
  decided_at     timestamptz,
  movement_id    integer REFERENCES stock_movement (id),
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX replenishment_request_status ON replenishment_request (status);

CREATE TABLE audit_log (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_kind  actor_kind NOT NULL,
  actor_id    uuid,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   text NOT NULL,
  detail      jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id);
CREATE INDEX audit_log_created ON audit_log (created_at);

-- Áp giao dịch vào stock_level. Hàng thiếu thì báo lỗi stock_level_qty_nonneg (SQLSTATE 23514).
CREATE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.from_location_id IS NOT NULL THEN
    UPDATE stock_level SET qty = qty - NEW.qty, updated_at = now()
     WHERE part_id = NEW.part_id AND location_id = NEW.from_location_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'insufficient stock' USING ERRCODE = '23514', CONSTRAINT = 'stock_level_qty_nonneg';
    END IF;
  END IF;
  IF NEW.to_location_id IS NOT NULL THEN
    INSERT INTO stock_level (part_id, location_id, qty) VALUES (NEW.part_id, NEW.to_location_id, NEW.qty)
    ON CONFLICT (part_id, location_id) DO UPDATE SET qty = stock_level.qty + EXCLUDED.qty, updated_at = now();
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER stock_movement_apply AFTER INSERT ON stock_movement
  FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();

CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = '55000';
END $$;
CREATE TRIGGER stock_movement_append_only BEFORE UPDATE OR DELETE ON stock_movement
  FOR EACH ROW EXECUTE FUNCTION reject_change();

-- Chặn ghi thẳng vào stock_level; chỉ cho phép khi đi từ trigger apply_stock_movement (độ sâu >= 2).
CREATE FUNCTION guard_stock_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'stock_level is written only through stock_movement' USING ERRCODE = '55000';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
CREATE TRIGGER stock_level_guard BEFORE INSERT OR UPDATE OR DELETE ON stock_level
  FOR EACH ROW EXECUTE FUNCTION guard_stock_level();
