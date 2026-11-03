// Khớp openapi.yaml ở gốc repo (Job, JobDetail, Offer, Quote). Chỉ khai báo các trường app dùng.
export type JobStatus =
  | 'new' | 'matching' | 'awaiting_dispatch_consent' | 'confirming_team' | 'assigned' | 'accepted' | 'en_route' | 'arrived'
  | 'assessing' | 'awaiting_service_consent' | 'in_progress' | 'transporting' | 'awaiting_acceptance'
  | 'completed' | 'towing_needed' | 'cancelled' | 'unfulfilled';

export type Job = {
  id: string; code: string; status: JobStatus; lat: number | null; lng: number | null; address: string | null;
  vehicle_kind: 'motorbike' | 'car' | null; vehicle_make: string | null; vehicle_model: string | null; vehicle_plate: string | null;
  symptom: string; urgency: string; description: string | null;
  outcome: string | null; result_note: string | null;
  payment_status: 'not_due' | 'pending' | 'paid' | 'reconciling'; amount_due: number | null; amount_paid: number;
  assigned_vehicle_id: string | null; created_at: string; updated_at: string;
};
export type JobEvent = { id: number; to_status: JobStatus; note: string | null; created_at: string };
export type Payment = { id: string; amount: number; method: string; external_ref: string };
export type JobDetail = Job & { events: JobEvent[]; payments: Payment[] };

export type Offer = {
  id: string; status: string; eta_minutes: number | null; inspection_fee: number | null;
  expires_at: string; team_expires_at: string | null;
};

export type LineKind = 'labor' | 'part' | 'transport' | 'surcharge' | 'tax' | 'prior' | 'waived';
export type QuoteLine = { label: string; kind: LineKind; amount: number };
export type Quote = {
  id: string; version: number; kind: 'service' | 'transport'; status: 'proposed' | 'approved' | 'rejected' | 'superseded';
  total_amount: number; destination: string | null; lines: QuoteLine[];
};

export type Principal = { kind: 'staff'; id: string; role: string; vehicle_id: string | null };
