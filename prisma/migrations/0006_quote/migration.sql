-- R3: báo giá có phiên bản và chấp thuận của khách.
CREATE TYPE quote_kind   AS ENUM ('service', 'transport');
CREATE TYPE quote_status AS ENUM ('proposed', 'approved', 'rejected', 'superseded');
CREATE TYPE quote_line_kind AS ENUM ('labor', 'part', 'transport', 'surcharge', 'tax', 'prior', 'waived');

CREATE TABLE quote (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           uuid NOT NULL REFERENCES rescue_job (id),
  version          integer NOT NULL,
  kind             quote_kind NOT NULL,
  status           quote_status NOT NULL DEFAULT 'proposed',
  destination      text,
  note             text,
  total_amount     integer NOT NULL CHECK (total_amount >= 0),
  valid_until      timestamptz NOT NULL,
  created_by       uuid NOT NULL REFERENCES staff (id),
  decided_at       timestamptz,
  decided_by_kind  actor_kind,
  decided_by_id    uuid,
  decision_channel text,
  reject_note      text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT quote_job_version UNIQUE (job_id, version),
  CONSTRAINT quote_transport_destination CHECK (kind <> 'transport' OR destination IS NOT NULL)
);
-- Mỗi việc chỉ có một báo giá đang chờ duyệt.
CREATE UNIQUE INDEX quote_one_proposed ON quote (job_id) WHERE status = 'proposed';

CREATE TABLE quote_line (
  id       integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  quote_id uuid NOT NULL REFERENCES quote (id),
  label    text NOT NULL,
  kind     quote_line_kind NOT NULL,
  amount   integer NOT NULL,
  part_id  uuid REFERENCES part (id),
  CONSTRAINT quote_line_sign CHECK ((kind = 'waived' AND amount <= 0) OR (kind <> 'waived' AND amount >= 0))
);
CREATE INDEX quote_line_quote ON quote_line (quote_id, id);
