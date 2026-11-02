// Dữ liệu mẫu để thử với web và mobile. Chạy lại nhiều lần không nhân đôi dữ liệu.
import argon2 from 'argon2';
import type { staff_role } from '@prisma/client';
import { prisma } from '../src/db.js';

if (process.env.NODE_ENV === 'production') throw new Error('Không chạy seed trên production');

// Mật khẩu chung của mọi tài khoản mẫu; đổi bằng biến SEED_PASSWORD.
const PASSWORD = process.env.SEED_PASSWORD ?? 'ivehicle-dev-123';

async function location(name: string, kind: 'central' | 'vehicle') {
  return (await prisma.stock_location.findFirst({ where: { name, kind } })) ?? prisma.stock_location.create({ data: { name, kind } });
}

async function vehicle(plate: string, name: string, lat: number, lng: number) {
  const existing = await prisma.rescue_vehicle.findUnique({ where: { plate } });
  if (existing) return existing;
  const loc = await location(`Xe ${plate}`, 'vehicle');
  return prisma.rescue_vehicle.create({ data: { plate, name, location_id: loc.id, last_lat: lat, last_lng: lng, last_seen_at: new Date() } });
}

async function staff(email: string, full_name: string, role: staff_role, vehicle_id?: string) {
  const existing = await prisma.staff.findFirst({ where: { email: { equals: email, mode: 'insensitive' } } });
  if (existing) return existing;
  return prisma.staff.create({ data: { email, full_name, role, vehicle_id, password_hash: await argon2.hash(PASSWORD) } });
}

async function part(sku: string, name: string, reorder_point: number, compatible: [string, string][] = []) {
  const p = await prisma.part.upsert({ where: { sku }, create: { sku, name, reorder_point }, update: {} });
  for (const [vehicle_make, vehicle_model] of compatible) {
    await prisma.part_compatibility.upsert({
      where: { part_id_vehicle_make_vehicle_model: { part_id: p.id, vehicle_make, vehicle_model } },
      create: { part_id: p.id, vehicle_make, vehicle_model }, update: {},
    });
  }
  return p;
}

// Nhập hàng bằng giao dịch receive, chỉ khi vị trí đó chưa có món này.
async function stock(part_id: string, location_id: string, qty: number) {
  const has = await prisma.stock_level.findUnique({ where: { part_id_location_id: { part_id, location_id } } });
  if (!has) await prisma.stock_movement.create({ data: { type: 'receive', part_id, to_location_id: location_id, qty, note: 'Dữ liệu mẫu' } });
}

const central = await location('Kho trung tâm Thủ Đức', 'central');
const v1 = await vehicle('51D-123.45', 'Xe cứu hộ 01', 10.7769, 106.7009);
const v2 = await vehicle('51D-678.90', 'Xe cứu hộ 02', 10.8231, 106.6297);

// Xe 01 nhận cả xe máy và ô tô xăng/dầu; xe 02 chỉ nhận xe máy. Xe điện chưa xe nào nhận (cần khai báo rõ).
await prisma.vehicle_capability.createMany({
  data: [
    { vehicle_id: v1.id, vehicle_kind: 'motorbike', power_type: 'petrol' },
    { vehicle_id: v1.id, vehicle_kind: 'car', power_type: 'petrol' },
    { vehicle_id: v1.id, vehicle_kind: 'car', power_type: 'diesel' },
    { vehicle_id: v2.id, vehicle_kind: 'motorbike', power_type: 'petrol' },
  ],
  skipDuplicates: true,
});

await staff('admin@ivehicle.dev', 'Quản trị viên', 'admin');
await staff('dieuphoi@ivehicle.dev', 'Nguyễn Điều Phối', 'dispatcher');
await staff('kho@ivehicle.dev', 'Trần Thủ Kho', 'warehouse');
await staff('ktv1@ivehicle.dev', 'Lê Kỹ Thuật 1', 'technician', v1.id);
await staff('ktv2@ivehicle.dev', 'Phạm Kỹ Thuật 2', 'technician', v2.id);

for (const [phone, full_name] of [['+84901000001', 'Khách Một'], ['+84901000002', 'Khách Hai']] as const) {
  await prisma.customer.upsert({ where: { phone }, create: { phone, full_name }, update: {} });
}

const parts = [
  await part('BAT-12V-45', 'Ắc quy 12V 45Ah', 3),
  await part('FUSE-10A', 'Cầu chì 10A', 10),
  await part('TIRE-185-60R15', 'Lốp 185/60R15', 2, [['Toyota', 'Vios'], ['Honda', 'City']]),
  await part('OIL-5W30-4L', 'Dầu máy 5W-30 4L', 4),
];
for (const p of parts) {
  await stock(p.id, central.id, 30);
  await stock(p.id, v1.location_id, 4);
  await stock(p.id, v2.location_id, 2);
}

console.log(`Đã tạo dữ liệu mẫu. Mật khẩu nhân sự: biến SEED_PASSWORD hoặc mặc định trong scripts/seed.ts. OTP khách (dev): 000000.`);
await prisma.$disconnect();
