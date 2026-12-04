// Khớp API iVehicle đang chạy sẵn (backend/src/core.ts: toJob, toVan, toPart, toQuote, toPayment). Chỉ khai báo các trường app dùng.
export type JobStatus =
  | 'requested' | 'assigned' | 'en_route' | 'on_site' | 'quote_review' | 'quote_sent'
  | 'in_progress' | 'awaiting_acceptance' | 'completed' | 'unresolved' | 'cancelled';
export type Problem = 'wontStart' | 'battery' | 'flatTire' | 'outOfFuel' | 'evDepleted' | 'accident' | 'towing' | 'locked' | 'other';
export type DiagnosisCategory = 'battery' | 'tire' | 'fuel' | 'engine' | 'electrical' | 'lockout' | 'accident' | 'other';
export type Resolution = 'repair' | 'tow' | 'garage' | 'out_of_scope';
export type QuoteLineKind = 'labor' | 'part' | 'travel' | 'towing';
export type QuoteLine = { kind: QuoteLineKind; title: string; quantity: number; unitPriceVnd: number };
export type Quote = { id: string; version: number; status: 'proposed' | 'sent' | 'approved' | 'rejected' | 'superseded'; lines: QuoteLine[]; totalVnd: number; note: string; decisionNote: string };
export type Payment = { id: string; method: 'cash' | 'transfer'; amountVnd: number; reference: string; recordedAt: string; confirmedAt: string | null };
export type PhotoStage = 'before' | 'during' | 'after';

export type UsedPart = { id: string; sku: string; name: string; quantity: number; unitPriceVnd: number; totalVnd: number };
export type Job = {
  id: string; vehicleId: string; problem: Problem; status: JobStatus; estimateVnd: number; afterHours: boolean; distanceKm: number;
  latitude: number | null; longitude: number | null; branch: { id: string; name: string } | null;
  vehicle: { plateNumber: string; manufacturer: string; model: string };
  technician: { id: string; displayName: string } | null;
  // Số của khách: máy chủ chỉ gửi khi ca đang chạy (từ lúc được giao tới lúc khách nghiệm thu).
  customer?: { displayName: string; phone: string | null };
  parts: UsedPart[]; partsTotalVnd: number; photos: { id: string; stage: PhotoStage; createdAt: string }[];
  // Xác nhận xe tại hiện trường (POST /vehicle-check); null khi chưa làm.
  vehicleCheck?: VehicleCheck | null;
  diagnosis: { category: DiagnosisCategory; note: string; safetyNote: string; plateConfirmed: boolean | null; resolution: Resolution } | null;
  quotes: Quote[]; currentQuote: Quote | null;
  amountDueVnd: number; paidVnd: number; paymentStatus: 'none' | 'pending' | 'paid' | 'over'; payments: Payment[];
  createdAt: string; updatedAt: string; events: { status: JobStatus; note: string; occurredAt: string }[];
};

export type User = { id: string; email: string | null; displayName: string; role: string; phone?: string };
export type Van = { id: string; name: string; plateNumber: string; technicianId: string | null; latitude: number | null; longitude: number | null };
export type Part = { id: string; sku: string; name: string; unitPriceVnd: number };
export type StockItem = { part: Part; location: string; onHand: number };
export type Coords = { latitude: number; longitude: number };
// Ca trực (GET /duty): null = đang hết ca. Hết ca thì kèm danh sách xe còn trống để chọn khi vào ca.
export type DutyVan = { id: string; name: string; plateNumber: string };
export type Duty = { onDutySince: string | null; vehicle: DutyVan | null; freeVehicles: DutyVan[] };

// Chi nhánh / xưởng (GET /catalog/branches, công khai).
export type Branch = { id: string; name: string; address: string; latitude: number; longitude: number };

export type VehicleCheck = { plateMatches: boolean; modelMatches: boolean; sceneSafe: boolean; note: string; checkedAt: string };
