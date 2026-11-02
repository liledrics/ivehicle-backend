import { EventEmitter } from 'node:events';
import type { quote, rescue_job } from '@prisma/client';
import type { Principal } from './auth.js';

export type AppEvent =
  | { type: 'job.created' | 'job.assigned' | 'job.status_changed'; job: rescue_job }
  | { type: 'quote.proposed'; quote: quote; customer_id: string }
  | { type: 'vehicle.location_updated'; vehicle: { id: string; last_lat: number | null; last_lng: number | null; last_seen_at: Date | null }; customer_ids: string[] }
  | { type: 'stock.low'; stock: { part_id: string; location_id: string; qty: number; reorder_point: number } };

// shortcut: bus trong tiến trình, chỉ đúng khi chạy một instance; chạy nhiều instance thì chuyển sang Postgres LISTEN/NOTIFY hoặc Redis.
const bus = new EventEmitter().setMaxListeners(0);

export const publish = (e: AppEvent) => { bus.emit('event', e); };
export function subscribe(fn: (e: AppEvent) => void) {
  bus.on('event', fn);
  return () => { bus.off('event', fn); };
}

export function canSee(p: Principal, e: AppEvent): boolean {
  const all = p.role === 'dispatcher' || p.role === 'admin';
  switch (e.type) {
    case 'job.created':
    case 'job.assigned':
    case 'job.status_changed':
      if (p.role === 'customer') return e.job.customer_id === p.id;
      if (p.role === 'technician') return !!p.vehicle_id && e.job.assigned_vehicle_id === p.vehicle_id;
      return all;
    case 'quote.proposed':
      return p.role === 'customer' ? e.customer_id === p.id : all;
    case 'vehicle.location_updated':
      if (p.role === 'customer') return e.customer_ids.includes(p.id);
      if (p.role === 'technician') return p.vehicle_id === e.vehicle.id;
      return all;
    case 'stock.low':
      return p.role === 'warehouse' || p.role === 'admin';
  }
}

export function payloadOf(e: AppEvent) {
  switch (e.type) {
    case 'vehicle.location_updated': return e.vehicle;
    case 'stock.low': return e.stock;
    case 'quote.proposed': return e.quote;
    default: return e.job;
  }
}
