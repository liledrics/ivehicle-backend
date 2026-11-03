// Khớp API iVehicle đang chạy sẵn (backend/src/core.ts: toJob, toVan, toPart). Chỉ khai báo các trường app dùng.
export type JobStatus = 'requested' | 'assigned' | 'en_route' | 'on_site' | 'completed' | 'cancelled';
export type Problem = 'wontStart' | 'battery' | 'flatTire' | 'outOfFuel' | 'evDepleted' | 'accident' | 'towing' | 'locked' | 'other';

export type UsedPart = { id: string; sku: string; name: string; quantity: number; unitPriceVnd: number; totalVnd: number };
export type Job = {
  id: string; vehicleId: string; problem: Problem; status: JobStatus; estimateVnd: number; afterHours: boolean; distanceKm: number;
  latitude: number | null; longitude: number | null; branch: { id: string; name: string } | null;
  vehicle: { plateNumber: string; manufacturer: string; model: string };
  technician: { id: string; displayName: string } | null;
  parts: UsedPart[]; partsTotalVnd: number; photos: { id: string; createdAt: string }[];
  createdAt: string; updatedAt: string; events: { status: JobStatus; note: string; occurredAt: string }[];
};

export type User = { id: string; email: string | null; displayName: string; role: string };
export type Van = { id: string; name: string; plateNumber: string; technicianId: string | null; latitude: number | null; longitude: number | null };
export type Part = { id: string; sku: string; name: string; unitPriceVnd: number };
export type StockItem = { part: Part; location: string; onHand: number };
