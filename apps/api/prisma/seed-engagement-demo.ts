import type { Prisma, PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import type { DemoCampaign, DemoCoupon, DemoDealer, DemoTrim, DemoUser, OrderPlan } from './seed-commerce-demo';

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const CHAT_SESSION_COUNT = 48;
const ASSISTANT_CONSULT_COUNT = 18;
const AUDIT_ROW_COUNT = 180;

type SlotSeed = {
  id: string;
  dealerId: string;
  date: Date;
  startTime: string;
  capacity: number;
};

type EngagementSummary = {
  staffSellers: number;
  staffManagers: number;
  savedVehicles: number;
  reviews: number;
  testDrives: number;
  serviceAppointments: number;
  notifications: number;
  chatSessions: number;
  chatMessages: number;
  assistantConsults: number;
  auditLogs: number;
  outboxEvents: number;
};

function pad(value: number, width = 3): string {
  return String(value).padStart(width, '0');
}

function addMs(date: Date, ms: number): Date {
  return new Date(date.getTime() + ms);
}

function daysAgo(now: Date, days: number, extraHours = 0): Date {
  return new Date(now.getTime() - days * DAY_MS - extraHours * HOUR_MS);
}

function clampNotAfter(date: Date, latest: Date): Date {
  return date.getTime() > latest.getTime() ? new Date(latest.getTime()) : date;
}

function utcMidnightOffset(now: Date, offsetDays: number): Date {
  const base = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(base + offsetDays * DAY_MS);
}

function demoSlotSentinelDate(index: number): Date {
  return new Date(Date.UTC(2099, 0, 1) + index * DAY_MS);
}

function vietnamScheduledAt(date: Date, startTime: string): Date {
  const [hour, minute] = startTime.split(':').map(Number);
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), hour - 7, minute));
}

function vndText(value: bigint): string {
  return `${value.toLocaleString('vi-VN')} ₫`;
}

function viStaffName(index: number): string {
  const family = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Đỗ', 'Vũ', 'Bùi'];
  const middle = ['Minh', 'Thanh', 'Quốc', 'Thu', 'Hải', 'Ngọc'];
  const given = ['An', 'Bảo', 'Châu', 'Duy', 'Hà', 'Khoa', 'Linh', 'Phúc'];
  return `${family[index % family.length]} ${middle[(index * 3 + 1) % middle.length]} ${given[(index * 5 + 2) % given.length]}`;
}

async function upsertDemoStaff(prisma: PrismaClient, dealers: DemoDealer[]): Promise<{ sellers: number; managers: number }> {
  const sellerHash = await bcrypt.hash('Seller123!', 12);
  const managerHash = await bcrypt.hash('Manager123!', 12);
  for (const [index, dealer] of dealers.entries()) {
    const suffix = pad(index + 1, 2);
    const name = viStaffName(index + 20);
    await prisma.user.upsert({
      where: { email: `demo.seller${suffix}@autonova.local` },
      update: { name, role: 'SELLER', dealerId: dealer.id },
      create: {
        id: `seed-demo-seller-${suffix}`,
        email: `demo.seller${suffix}@autonova.local`,
        passwordHash: sellerHash,
        name,
        role: 'SELLER',
        dealerId: dealer.id,
      },
    });
  }
  const managerDealers = dealers.slice(0, 3);
  for (const [index, dealer] of managerDealers.entries()) {
    const suffix = pad(index + 1, 2);
    const name = viStaffName(index + 40);
    await prisma.user.upsert({
      where: { email: `demo.manager${suffix}@autonova.local` },
      update: { name, role: 'DEALER_MANAGER', dealerId: dealer.id },
      create: {
        id: `seed-demo-manager-${suffix}`,
        email: `demo.manager${suffix}@autonova.local`,
        passwordHash: managerHash,
        name,
        role: 'DEALER_MANAGER',
        dealerId: dealer.id,
      },
    });
  }
  return { sellers: dealers.length, managers: managerDealers.length };
}

async function upsertDemoCapacitySlots(
  prisma: PrismaClient,
  dealers: DemoDealer[],
  now: Date,
): Promise<{ testDriveSlots: SlotSeed[]; serviceSlots: SlotSeed[] }> {
  const testDriveSlots: SlotSeed[] = [];
  const serviceSlots: SlotSeed[] = [];
  const futureOffsets = [0, 1, 2, 4, 6, 9, 12];
  const pastTestDriveOffsets = [-3, -10, -21, -38, -62, -91];
  const pastServiceOffsets = [-5, -14, -27, -49, -76];

  for (const [dealerIndex, dealer] of dealers.entries()) {
    for (const dayOffset of futureOffsets) {
      for (const [timeIndex, startTime] of ['10:30', '16:30'].entries()) {
        const slot: SlotSeed = {
          id: `seed-demo-testdrive-slot-future-${pad(dealerIndex, 2)}-${pad(dayOffset, 2)}-${startTime.replace(':', '')}`,
          dealerId: dealer.id,
          date: utcMidnightOffset(now, dayOffset),
          startTime,
          capacity: 4 + ((dealerIndex + dayOffset + timeIndex) % 3),
        };
        const sentinelDate = demoSlotSentinelDate(testDriveSlots.length);
        await prisma.testDriveSlot.upsert({
          where: { id: slot.id },
          update: { date: sentinelDate, startTime: slot.startTime, capacity: slot.capacity },
          create: { ...slot, date: sentinelDate, booked: 0 },
        });
        testDriveSlots.push(slot);
      }
      for (const [timeIndex, startTime] of ['10:30', '16:00'].entries()) {
        const slot: SlotSeed = {
          id: `seed-demo-service-slot-future-${pad(dealerIndex, 2)}-${pad(dayOffset, 2)}-${startTime.replace(':', '')}`,
          dealerId: dealer.id,
          date: utcMidnightOffset(now, dayOffset),
          startTime,
          capacity: 3 + ((dealerIndex + dayOffset + timeIndex) % 2),
        };
        const sentinelDate = demoSlotSentinelDate(serviceSlots.length);
        await prisma.dealerServiceSlot.upsert({
          where: { id: slot.id },
          update: { date: sentinelDate, startTime: slot.startTime, capacity: slot.capacity },
          create: { ...slot, date: sentinelDate, booked: 0 },
        });
        serviceSlots.push(slot);
      }
    }

    for (const [offsetIndex, dayOffset] of pastTestDriveOffsets.entries()) {
      const slot: SlotSeed = {
        id: `seed-demo-testdrive-slot-history-${pad(dealerIndex, 2)}-${pad(offsetIndex, 2)}`,
        dealerId: dealer.id,
        date: utcMidnightOffset(now, dayOffset),
        startTime: offsetIndex % 2 === 0 ? '10:30' : '16:30',
        capacity: 5 + ((dealerIndex + offsetIndex) % 2),
      };
      const sentinelDate = demoSlotSentinelDate(testDriveSlots.length);
      await prisma.testDriveSlot.upsert({
        where: { id: slot.id },
        update: { date: sentinelDate, startTime: slot.startTime, capacity: slot.capacity },
        create: { ...slot, date: sentinelDate, booked: 0 },
      });
      testDriveSlots.push(slot);
    }

    for (const [offsetIndex, dayOffset] of pastServiceOffsets.entries()) {
      const slot: SlotSeed = {
        id: `seed-demo-service-slot-history-${pad(dealerIndex, 2)}-${pad(offsetIndex, 2)}`,
        dealerId: dealer.id,
        date: utcMidnightOffset(now, dayOffset),
        startTime: offsetIndex % 2 === 0 ? '10:30' : '16:00',
        capacity: 4,
      };
      const sentinelDate = demoSlotSentinelDate(serviceSlots.length);
      await prisma.dealerServiceSlot.upsert({
        where: { id: slot.id },
        update: { date: sentinelDate, startTime: slot.startTime, capacity: slot.capacity },
        create: { ...slot, date: sentinelDate, booked: 0 },
      });
      serviceSlots.push(slot);
    }
  }

  for (const slot of testDriveSlots) {
    await prisma.testDriveSlot.update({ where: { id: slot.id }, data: { date: slot.date, startTime: slot.startTime, capacity: slot.capacity } });
  }
  for (const slot of serviceSlots) {
    await prisma.dealerServiceSlot.update({ where: { id: slot.id }, data: { date: slot.date, startTime: slot.startTime, capacity: slot.capacity } });
  }

  return { testDriveSlots, serviceSlots };
}

function provinceForDealer(dealerId: string): string {
  if (dealerId.includes('timescity') || dealerId.includes('smartcity')) return 'Ha Noi';
  if (dealerId.includes('danang')) return 'Da Nang';
  if (dealerId.includes('haiphong')) return 'Hai Phong';
  if (dealerId.includes('cantho')) return 'Can Tho';
  return 'Ho Chi Minh';
}

function homeFields(index: number, dealerId: string): Pick<Prisma.TestDriveCreateManyInput, 'deliveryMode' | 'homeAddress' | 'homeWard' | 'homeDistrict' | 'homeCity'> {
  if (index % 4 !== 0) return { deliveryMode: 'AT_DEALER', homeAddress: null, homeWard: null, homeDistrict: null, homeCity: null };
  const province = provinceForDealer(dealerId);
  const city = province === 'Ha Noi' ? 'Hà Nội' : province === 'Ho Chi Minh' ? 'TP. Hồ Chí Minh' : province;
  return {
    deliveryMode: 'AT_HOME',
    homeAddress: `${18 + (index % 70)} đường số ${3 + (index % 18)}`,
    homeWard: `Phường ${1 + (index % 12)}`,
    homeDistrict: index % 2 === 0 ? 'Quận trung tâm' : 'Khu đô thị mới',
    homeCity: city,
  };
}

async function seedDemoTestDrives(
  prisma: PrismaClient,
  users: DemoUser[],
  trims: DemoTrim[],
  slots: SlotSeed[],
  now: Date,
): Promise<SeededTestDriveRow[]> {
  const rows: SeededTestDriveRow[] = [];
  const today = utcMidnightOffset(now, 0).getTime();
  const orderedSlots = [...slots].sort((left, right) => left.date.getTime() - right.date.getTime() || left.startTime.localeCompare(right.startTime) || left.id.localeCompare(right.id));
  let sequence = 1;
  for (const [slotIndex, slot] of orderedSlots.entries()) {
    const futureOrToday = slot.date.getTime() >= today;
    const desired = futureOrToday ? (slotIndex % 5 === 0 ? 0 : 1 + (slotIndex % 2)) : 2 + (slotIndex % 3);
    for (let bookingIndex = 0; bookingIndex < Math.min(desired, slot.capacity); bookingIndex += 1) {
      const user = users[(slotIndex * 11 + bookingIndex * 17) % users.length];
      const trim = trims[(slotIndex * 5 + bookingIndex * 3) % trims.length];
      let status: string;
      if (futureOrToday) status = sequence % 9 === 0 ? 'CANCELLED' : 'CONFIRMED';
      else if (sequence % 10 < 6) status = 'COMPLETED';
      else if (sequence % 10 < 8) status = 'CONFIRMED';
      else status = 'CANCELLED';
      const createdAt = clampNotAfter(
        addMs(slot.date, -(1 + ((sequence * 3) % 6)) * DAY_MS + (8 + (sequence % 5)) * HOUR_MS),
        addMs(now, -HOUR_MS),
      );
      rows.push({
        id: `seed-demo-testdrive-${pad(sequence, 4)}`,
        userId: user.id,
        dealerId: slot.dealerId,
        slotId: slot.id,
        modelSlug: trim.model.slug,
        status,
        ...homeFields(sequence, slot.dealerId),
        createdAt,
      });
      sequence += 1;
    }
  }
  await prisma.testDrive.createMany({ data: rows, skipDuplicates: true });
  return rows;
}

async function seedDemoServiceAppointments(
  prisma: PrismaClient,
  users: DemoUser[],
  trims: DemoTrim[],
  slots: SlotSeed[],
  now: Date,
): Promise<SeededServiceAppointmentRow[]> {
  const rows: SeededServiceAppointmentRow[] = [];
  const today = utcMidnightOffset(now, 0).getTime();
  const serviceTypes = ['MAINTENANCE', 'BATTERY_CHECK', 'SOFTWARE_UPDATE', 'REPAIR_INSPECTION'];
  const orderedSlots = [...slots].sort((left, right) => left.date.getTime() - right.date.getTime() || left.startTime.localeCompare(right.startTime) || left.id.localeCompare(right.id));
  let sequence = 1;
  for (const [slotIndex, slot] of orderedSlots.entries()) {
    const futureOrToday = slot.date.getTime() >= today;
    const desired = futureOrToday ? (slotIndex % 4 === 0 ? 0 : 1 + (slotIndex % 2)) : 2 + (slotIndex % 2);
    for (let bookingIndex = 0; bookingIndex < Math.min(desired, slot.capacity); bookingIndex += 1) {
      const user = users[(slotIndex * 13 + bookingIndex * 19) % users.length];
      const trim = trims[(slotIndex * 7 + bookingIndex * 2) % trims.length];
      let status: string;
      if (futureOrToday) {
        if (slot.date.getTime() === today && slot.startTime < '12:00' && sequence % 3 !== 0) status = 'IN_SERVICE';
        else if (sequence % 11 === 0) status = 'CANCELLED';
        else if (sequence % 3 === 0) status = 'BOOKED';
        else status = 'CONFIRMED';
      } else if (sequence % 10 < 7) status = 'COMPLETED';
      else if (sequence % 10 < 9) status = 'CONFIRMED';
      else status = 'CANCELLED';
      const createdAt = clampNotAfter(
        addMs(slot.date, -(2 + ((sequence * 5) % 9)) * DAY_MS + (7 + (sequence % 6)) * HOUR_MS),
        addMs(now, -HOUR_MS),
      );
      rows.push({
        id: `seed-demo-service-appointment-${pad(sequence, 4)}`,
        userId: user.id,
        dealerId: slot.dealerId,
        slotId: slot.id,
        serviceType: serviceTypes[sequence % serviceTypes.length],
        vehiclePlate: `${30 + (sequence % 9)}${String.fromCharCode(65 + (sequence % 6))}-${pad(10_000 + sequence * 37, 5)}`,
        modelSlug: trim.model.slug,
        scheduledAt: vietnamScheduledAt(slot.date, slot.startTime),
        status,
        note: sequence % 5 === 0 ? null : 'Khách yêu cầu kiểm tra kỹ báo pin và phanh tái sinh.',
        createdAt,
        updatedAt: clampNotAfter(addMs(createdAt, 3 * HOUR_MS), now),
      });
      sequence += 1;
    }
  }
  await prisma.serviceAppointment.createMany({ data: rows, skipDuplicates: true });
  return rows;
}

async function syncSlotBookedCounts(prisma: PrismaClient, testDriveSlots: SlotSeed[], serviceSlots: SlotSeed[]): Promise<void> {
  const testDriveSlotIds = testDriveSlots.map((slot) => slot.id);
  const testDriveCounts = await prisma.testDrive.groupBy({
    by: ['slotId'],
    where: { slotId: { in: testDriveSlotIds }, status: { not: 'CANCELLED' } },
    _count: { _all: true },
  });
  const testDriveCountMap = new Map(testDriveCounts.map((row) => [row.slotId, row._count._all]));
  const currentTestDriveSlots = await prisma.testDriveSlot.findMany({ where: { id: { in: testDriveSlotIds } }, select: { id: true, booked: true } });
  for (const slot of currentTestDriveSlots) {
    const booked = testDriveCountMap.get(slot.id) ?? 0;
    if (slot.booked !== booked) await prisma.testDriveSlot.update({ where: { id: slot.id }, data: { booked } });
  }

  const serviceSlotIds = serviceSlots.map((slot) => slot.id);
  const serviceCounts = await prisma.serviceAppointment.groupBy({
    by: ['slotId'],
    where: { slotId: { in: serviceSlotIds }, status: { not: 'CANCELLED' } },
    _count: { _all: true },
  });
  const serviceCountMap = new Map(serviceCounts.map((row) => [row.slotId, row._count._all]));
  const currentServiceSlots = await prisma.dealerServiceSlot.findMany({ where: { id: { in: serviceSlotIds } }, select: { id: true, booked: true } });
  for (const slot of currentServiceSlots) {
    const booked = serviceCountMap.get(slot.id) ?? 0;
    if (slot.booked !== booked) await prisma.dealerServiceSlot.update({ where: { id: slot.id }, data: { booked } });
  }
}

async function seedDemoSavedVehicles(prisma: PrismaClient, users: DemoUser[], trims: DemoTrim[], now: Date): Promise<number> {
  const rows: Prisma.SavedVehicleCreateManyInput[] = [];
  const seen = new Set<string>();
  let sequence = 1;
  for (const [userIndex, user] of users.entries()) {
    const saveCount = userIndex % 3 === 0 ? 2 : 1;
    for (let saveIndex = 0; saveIndex < saveCount; saveIndex += 1) {
      const trim = trims[(userIndex * 7 + saveIndex * 11) % trims.length];
      const key = `${user.id}:${trim.model.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({
        id: `seed-demo-saved-vehicle-${pad(sequence, 4)}`,
        userId: user.id,
        modelId: trim.model.id,
        createdAt: daysAgo(now, (sequence * 5) % 150, sequence % 9),
      });
      sequence += 1;
    }
  }
  await prisma.savedVehicle.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

const REVIEW_POSITIVE_TITLES = [
  'Vận hành êm và tiết kiệm',
  'Rất hợp đi phố hằng ngày',
  'Trải nghiệm giao xe chuyên nghiệp',
  'Đáng tiền trong tầm giá',
  'Cabin yên tĩnh, trang bị dễ dùng',
  'Hài lòng sau thời gian sử dụng',
  'Phù hợp cho gia đình nhỏ',
  'Chi phí vận hành rất tốt',
];

const REVIEW_BALANCED_TITLES = [
  'Tốt trong tầm giá',
  'Ổn cho nhu cầu gia đình',
  'Nhiều điểm cộng, vài điểm cần chờ',
  'Trải nghiệm nhìn chung hài lòng',
  'Đáng cân nhắc nếu đi phố nhiều',
];

function reviewCopy(rating: number, modelName: string, index: number): { title: string; body: string } {
  if (rating >= 5) {
    const openings = [
      `${modelName} chạy đầu êm, lên tốc nhẹ và cảm giác lái rất dễ làm quen.`,
      `Sau tuần đầu sử dụng, điểm tôi thích nhất ở ${modelName} là cabin yên tĩnh và vô-lăng nhẹ.`,
      `${modelName} có kích thước dễ điều khiển, camera hỗ trợ rõ và việc đỗ xe trong phố ít áp lực hơn.`,
      `Trải nghiệm nhận xe rất chỉn chu, từ hướng dẫn sạc pin, bảo hành đến cài đặt tài khoản trước khi bàn giao.`,
      `Ghế ngồi thoải mái, tầm nhìn tốt và các phím điều khiển của ${modelName} không mất nhiều thời gian làm quen.`,
      `Xe chạy đường trường khá chắc, động cơ điện đáp ứng nhanh khi cần vượt xe ở tốc độ vừa phải.`,
    ];
    const details = [
      'Chi phí sạc mỗi tuần thấp hơn rõ rệt so với chi phí xăng trước đây.',
      'Tính năng cảnh báo va chạm và giữ làn hoạt động ổn, không gây cảm giác giật mình.',
      'Ứng dụng hiển thị trạng thái pin rõ ràng nên việc chủ động lên lịch sạc khá thuận tiện.',
      'Khoang hành lý đủ cho nhu cầu cuối tuần, hàng ghế sau ngồi người lớn vẫn có khoảng để chân hợp lý.',
      'Nội thất dễ vệ sinh, các chi tiết tiếp xúc thường xuyên có độ hoàn thiện tốt.',
      'Điều hòa làm lạnh nhanh và giữ nhiệt độ đều khi phải đợi trong xe.',
    ];
    const closers = [
      'Sau thời gian sử dụng, tôi thấy xe hoàn toàn đáp ứng đúng nhu cầu đã chọn.',
      'Gia đình tôi hài lòng với sự cân bằng giữa giá mua, trang bị và chi phí nuôi xe.',
      'Đại lý cập nhật tiến độ rõ ràng nên trải nghiệm mua xe ít phải chờ đợi.',
      'Nếu bạn cân nhắc chuyển sang xe điện, đây là lựa chọn đáng thử trước khi quyết định.',
      'Tôi sẵn sàng giới thiệu mẫu xe này cho người quen đang cần xe vận hành tiết kiệm.',
    ];
    const opening = openings[(index * 5 + 1) % openings.length];
    const detail = details[(index * 5 + 2) % details.length];
    const closer = closers[(index * 7 + 3) % closers.length];
    return { title: REVIEW_POSITIVE_TITLES[index % REVIEW_POSITIVE_TITLES.length], body: `${opening} ${detail} ${closer}` };
  }
  if (rating === 4) {
    const positives = [
      `${modelName} vận hành ổn định, đi phố nhẹ nhàng và có nhiều trang bị hữu ích trong tầm giá.`,
      `Không gian ngồi và cốp đồ của ${modelName} đáp ứng đủ cho gia đình nhỏ.`,
      `Cách sạc pin, bảo hành và hướng dẫn tại đại lý được trình bày khá rõ ràng.`,
      `Xe có cảm giác lái thân thiện, phù hợp người lần đầu chuyển từ xe xăng sang xe điện.`,
    ];
    const tradeoffs = [
      'Điểm cần cải thiện là một vài tùy chọn màu hoặc nội thất còn phải chờ.',
      'Ứng dụng đôi lúc tải trạng thái xe hơi chậm, nhưng thông tin pin chính vẫn đáng tin.',
      'Ở tốc độ cao tiếng gió lọt vào cabin nhiều hơn kỳ vọng, tuy không ảnh hưởng trò chuyện bình thường.',
      'Lần đầu dùng cần chút thời gian làm quen với phanh tái sinh và màn hình trung tâm.',
    ];
    const positivesIndex = (index * 3 + 1) % positives.length;
    const tradeoff = tradeoffs[(index * 5 + positivesIndex) % tradeoffs.length];
    return { title: REVIEW_BALANCED_TITLES[index % REVIEW_BALANCED_TITLES.length], body: `${positives[positivesIndex]} ${tradeoff}` };
  }
  if (rating === 3) {
    const openings = [
      `${modelName} đáp ứng nhu cầu cơ bản, đi lại hằng ngày ổn nhưng trải nghiệm chưa thật sự trọn vẹn.`,
      `Xe dùng được và chi phí vận hành thấp, nhưng một số chi tiết phụ kiện còn phải chờ lâu.`,
      `Phần vận hành của ${modelName} khá ổn, dịch vụ hẹn lịch và phản hồi cần đồng đều hơn.`,
    ];
    const details = [
      'Nhân viên hỗ trợ nhiệt tình và cập nhật rõ ràng khi được hỏi trực tiếp.',
      'Nếu ưu tiên sự ổn định hơn nhu cầu trang bị cao cấp, xe vẫn đáng cân nhắc.',
      'Mong hãng cải thiện khả năng sẵn hàng của phụ kiện và tốc độ xác nhận lịch sau bán.',
    ];
    const opening = openings[index % openings.length];
    return { title: 'Tạm ổn', body: `${opening} ${details[(index * 2 + 1) % details.length]}` };
  }
  const openings = [
    `Xe vận hành cơ bản ổn, nhưng trải nghiệm hẹn lịch và phản hồi sau bán còn chậm.`,
    `Bản thân ${modelName} không gặp lỗi lớn, tuy vậy quá trình xử lý phụ kiện khiến tôi chưa hài lòng.`,
    `Chi phí điện tiết kiệm là điểm rõ nhất, còn trải nghiệm chăm sóc khách hàng cần cải thiện.`,
  ];
  const details = [
    'Mong hãng chuẩn hóa cách xác nhận thời gian và phụ trách từng trường hợp rõ ràng hơn.',
    'Nếu vấn đề dịch vụ được xử lý tốt hơn, đánh giá của tôi sẽ cao hơn vì xe vẫn dùng ổn.',
    'Tôi ghi nhận thái độ hỗ trợ của nhân viên trực tiếp, nhưng quy trình liên kết giữa các bộ phận chưa mượt.',
  ];
  const opening = openings[index % openings.length];
  return { title: 'Cần cải thiện dịch vụ', body: `${opening} ${details[(index * 2 + 1) % details.length]}` };
}

async function seedDemoReviews(prisma: PrismaClient, plans: OrderPlan[], now: Date): Promise<number> {
  const rows: Prisma.VehicleReviewCreateManyInput[] = [];
  const seen = new Set<string>();
  let sequence = 1;
  for (const plan of plans) {
    if (plan.status !== 'DELIVERED') continue;
    const key = `${plan.user.id}:${plan.trim.model.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const rating = sequence % 20 < 11 ? 5 : sequence % 20 < 17 ? 4 : sequence % 20 < 19 ? 3 : 2;
    const copy = reviewCopy(rating, plan.trim.model.name, sequence);
    const createdAt = clampNotAfter(addMs(plan.createdAt, (7 + (plan.index % 18)) * DAY_MS), addMs(now, -3 * HOUR_MS));
    rows.push({
      id: `seed-demo-review-${pad(sequence, 4)}`,
      userId: plan.user.id,
      vehicleModelId: plan.trim.model.id,
      rating,
      title: copy.title,
      body: copy.body,
      status: sequence % 17 === 0 ? 'HIDDEN' : 'PUBLISHED',
      createdAt,
      updatedAt: createdAt,
    });
    sequence += 1;
  }
  await prisma.vehicleReview.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

type NotificationSourceBooking = { id: string; userId: string; dealerId: string; status: string; modelSlug: string; deliveryMode?: string; createdAt: Date };
type NotificationSourceAppointment = NotificationSourceBooking & { serviceType: string; scheduledAt: Date; vehiclePlate: string };
type SeededTestDriveRow = Prisma.TestDriveCreateManyInput & NotificationSourceBooking;
type SeededServiceAppointmentRow = Prisma.ServiceAppointmentCreateManyInput & NotificationSourceAppointment;

async function seedDemoNotifications(
  prisma: PrismaClient,
  dealers: DemoDealer[],
  plans: OrderPlan[],
  testDrives: NotificationSourceBooking[],
  appointments: NotificationSourceAppointment[],
  now: Date,
): Promise<number> {
  const rows: Prisma.NotificationCreateManyInput[] = [];
  const push = (id: string, userId: string, type: string, title: string, body: string, href: string | null, createdAtInput: Date) => {
    const createdAt = clampNotAfter(createdAtInput, now);
    const unread = createdAt.getTime() > now.getTime() - 7 * DAY_MS && rows.length % 3 === 0;
    rows.push({
      id,
      userId,
      type,
      title,
      body,
      href,
      read: !unread,
      readAt: unread ? null : clampNotAfter(addMs(createdAt, 2 * HOUR_MS), now),
      createdAt,
    });
  };

  for (const plan of plans) {
    push(
      `seed-demo-notification-order-created-${pad(plan.index)}`,
      plan.user.id,
      'ORDER_CREATED',
      'Đơn đặt cọc đã tạo',
      `Đơn ${plan.orderId} đang chờ thanh toán đặt cọc.`,
      null,
      addMs(plan.createdAt, 90_000),
    );
    if (plan.paid) {
      push(
        `seed-demo-notification-order-paid-${pad(plan.index)}`,
        plan.user.id,
        'ORDER_DEPOSIT_PAID',
        'Đặt cọc thành công',
        `Đơn hàng ${plan.orderId} đã được xác nhận đặt cọc ${vndText(plan.depositVnd)}.`,
        '/me?tab=orders',
        addMs(plan.paymentCreatedAt, 4 * 60_000),
      );
    }
    if (plan.status === 'ALLOCATED' || plan.status === 'DELIVERED') {
      push(
        `seed-demo-notification-order-allocated-${pad(plan.index)}`,
        plan.user.id,
        'ORDER_ALLOCATED',
        'Xe đã được phân bổ',
        `Đơn hàng ${plan.orderId} đã được phân bổ xe tại đại lý.`,
        '/me?tab=orders',
        addMs(plan.createdAt, 18 * HOUR_MS),
      );
    }
    if (plan.status === 'DELIVERED') {
      push(
        `seed-demo-notification-order-delivered-${pad(plan.index)}`,
        plan.user.id,
        'ORDER_DELIVERED',
        'Đã bàn giao xe',
        `Đơn hàng ${plan.orderId} đã được bàn giao thành công.`,
        '/me?tab=orders',
        addMs(plan.createdAt, 6 * DAY_MS),
      );
    }
    if (plan.status === 'CANCELLED') {
      push(
        `seed-demo-notification-order-cancelled-${pad(plan.index)}`,
        plan.user.id,
        'ORDER_CANCELLED',
        'Đơn hàng đã hủy',
        `Đơn hàng ${plan.orderId} đã được hủy.${plan.paidCancellation ? ` Khoản hoàn ${vndText(plan.depositVnd)} đang chờ xử lý.` : ''}`,
        '/me?tab=orders',
        addMs(plan.createdAt, 5 * HOUR_MS),
      );
    }
    if (plan.refundStatus && plan.refundCreatedAt) {
      push(
        `seed-demo-notification-refund-requested-${pad(plan.index)}`,
        plan.user.id,
        'REFUND_REQUESTED',
        'Yêu cầu hoàn tiền đã ghi nhận',
        `Khoản hoàn ${plan.depositVnd.toString()} VND cho đơn ${plan.orderId} đang chờ nhân viên duyệt.`,
        null,
        addMs(plan.refundCreatedAt, 90_000),
      );
      const reviewedAt = clampNotAfter(addMs(plan.refundCreatedAt, 36 * HOUR_MS), now);
      if (plan.refundStatus === 'PROCESSED') {
        push(
          `seed-demo-notification-refund-processed-${pad(plan.index)}`,
          plan.user.id,
          'REFUND_PROCESSED',
          'Đã hoàn tiền',
          `Chúng tôi đã hoàn ${plan.depositVnd.toString()} VND cho đơn ${plan.orderId}. Vui lòng kiểm tra lại trong 1-3 ngày làm việc.`,
          null,
          addMs(reviewedAt, 90_000),
        );
      } else if (plan.refundStatus === 'REJECTED') {
        push(
          `seed-demo-notification-refund-rejected-${pad(plan.index)}`,
          plan.user.id,
          'REFUND_REJECTED',
          'Yêu cầu hoàn tiền bị từ chối',
          `Yêu cầu hoàn ${plan.depositVnd.toString()} VND cho đơn ${plan.orderId} không được duyệt. Vui lòng liên hệ showroom để biết chi tiết.`,
          null,
          addMs(reviewedAt, 90_000),
        );
      }
    }
    if (plan.tradeInRequestId && plan.status !== 'CANCELLED' && plan.index % 4 === 0) {
      push(
        `seed-demo-notification-trade-in-${pad(plan.index)}`,
        plan.user.id,
        'TRADE_IN_OFFERED',
        'Đã có báo giá xe cũ',
        `Báo giá thu mua xe cũ cho đơn ${plan.orderId} đã sẵn sàng để bạn xem.`,
        '/me?tab=tradein',
        addMs(plan.createdAt, -DAY_MS),
      );
    }
  }

  const dealerById = new Map(dealers.map((dealer) => [dealer.id, dealer]));
  for (const [index, booking] of testDrives.entries()) {
    if (booking.status === 'CANCELLED') continue;
    const dealerName = dealerById.get(booking.dealerId ?? '')?.name ?? 'đại lý';
    const atHome = booking.deliveryMode === 'AT_HOME';
    push(
      `seed-demo-notification-testdrive-${pad(index, 4)}`,
      booking.userId,
      'TEST_DRIVE_CONFIRMED',
      'Lịch lái thử đã xác nhận',
      atHome
        ? `Lịch lái thử ${booking.modelSlug} tại nhà đã được ghi nhận. Nhân viên ${dealerName} sẽ liên hệ xác nhận thời gian và khu vực phục vụ.`
        : `Lịch lái thử ${booking.modelSlug} tại ${dealerName} đã được xác nhận.`,
      '/me?tab=testdrives',
      addMs(booking.createdAt, 90_000),
    );
  }

  for (const [index, appointment] of appointments.entries()) {
    if (appointment.status === 'CANCELLED' || appointment.status === 'BOOKED') continue;
    push(
      `seed-demo-notification-service-confirmed-${pad(index, 4)}`,
      appointment.userId,
      'SERVICE_CONFIRMED',
      'Lịch bảo dưỡng đã xác nhận',
      `Lịch bảo dưỡng xe ${appointment.vehiclePlate} đã được xác nhận.`,
      '/me?tab=service',
      addMs(appointment.createdAt, 120_000),
    );
    if (appointment.status === 'COMPLETED') {
      push(
        `seed-demo-notification-service-completed-${pad(index, 4)}`,
        appointment.userId,
        'SERVICE_COMPLETED',
        'Bảo dưỡng hoàn tất',
        `Lịch bảo dưỡng xe ${appointment.vehiclePlate} đã hoàn tất.`,
        '/me?tab=service',
        addMs(appointment.scheduledAt, 2 * HOUR_MS),
      );
    }
  }

  await prisma.notification.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

async function seedDemoOutbox(
  prisma: PrismaClient,
  dealers: DemoDealer[],
  plans: OrderPlan[],
  testDrives: SeededTestDriveRow[],
  testDriveSlots: SlotSeed[],
  now: Date,
): Promise<number> {
  const rows: Prisma.OutboxEventCreateManyInput[] = [];
  const push = (id: string, type: string, payload: Prisma.InputJsonObject, createdAt: Date) => {
    rows.push({
      id,
      type,
      payload,
      status: 'PROCESSED',
      attempts: 0,
      createdAt,
      processedAt: clampNotAfter(addMs(createdAt, 90_000), now),
    });
  };
  for (const plan of plans) {
    push(`seed-demo-outbox-order-${pad(plan.index)}`, 'ORDER_CREATED', {
      userId: plan.user.id,
      orderId: plan.orderId,
      payableVnd: plan.netAmountVnd.toString(),
      depositVnd: plan.depositVnd.toString(),
      dealerName: plan.dealer.name,
      dealerAddress: plan.dealer.address,
      dealerCity: plan.dealer.city,
    }, plan.createdAt);
    if (plan.paid) {
      push(`seed-demo-outbox-payment-${pad(plan.index)}`, 'PAYMENT_SUCCEEDED', {
        userId: plan.user.id,
        orderId: plan.orderId,
        amountVnd: plan.depositVnd.toString(),
        channels: ['email'],
      }, plan.paymentCreatedAt);
    }
    if (plan.status === 'CANCELLED') {
      push(`seed-demo-outbox-cancelled-${pad(plan.index)}`, 'ORDER_CANCELLED', {
        userId: plan.user.id,
        orderId: plan.orderId,
        ...(plan.paidCancellation ? { refundVnd: plan.depositVnd.toString() } : {}),
        channels: ['email'],
      }, plan.refundCreatedAt ?? addMs(plan.createdAt, HOUR_MS));
    }
    if (plan.refundStatus && plan.refundCreatedAt) {
      const refundId = `seed-demo-refund-${pad(plan.index)}`;
      push(`seed-demo-outbox-refund-requested-${pad(plan.index)}`, 'REFUND_REQUESTED', {
        userId: plan.user.id,
        orderId: plan.orderId,
        amountVnd: plan.depositVnd.toString(),
      }, plan.refundCreatedAt);
      const reviewedAt = clampNotAfter(addMs(plan.refundCreatedAt, 36 * HOUR_MS), now);
      if (plan.refundStatus === 'PROCESSED') {
        push(`seed-demo-outbox-refund-processed-${pad(plan.index)}`, 'REFUND_PROCESSED', {
          userId: plan.user.id,
          orderId: plan.orderId,
          refundId,
          amountVnd: plan.depositVnd.toString(),
        }, reviewedAt);
      } else if (plan.refundStatus === 'REJECTED') {
        push(`seed-demo-outbox-refund-rejected-${pad(plan.index)}`, 'REFUND_REJECTED', {
          userId: plan.user.id,
          orderId: plan.orderId,
          refundId,
          amountVnd: plan.depositVnd.toString(),
        }, reviewedAt);
      }
    }
  }

  const dealerById = new Map(dealers.map((dealer) => [dealer.id, dealer]));
  const slotById = new Map(testDriveSlots.map((slot) => [slot.id, slot]));
  for (const booking of testDrives) {
    if (booking.status === 'CANCELLED') continue;
    const dealer = dealerById.get(booking.dealerId);
    const slot = slotById.get(booking.slotId ?? '');
    if (!dealer || !slot) continue;
    push(`seed-demo-outbox-testdrive-${booking.id.replace('seed-demo-testdrive-', '')}`, 'TEST_DRIVE_BOOKED', {
      userId: booking.userId,
      bookingId: booking.id,
      modelSlug: booking.modelSlug,
      dealerName: dealer.name,
      dealerAddress: dealer.address,
      dealerCity: dealer.city,
      slotDate: slot.date.toISOString(),
      startTime: slot.startTime,
      deliveryMode: booking.deliveryMode ?? 'AT_DEALER',
      homeAddress: booking.homeAddress ?? null,
      homeWard: booking.homeWard ?? null,
      homeDistrict: booking.homeDistrict ?? null,
      homeCity: booking.homeCity ?? null,
      channels: ['email'],
    }, booking.createdAt);
  }

  await prisma.outboxEvent.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

const CHAT_TOPICS = [
  { title: 'So sánh LV-5 SUV và LV-7 MPV', question: 'Gia đình 5 người nên chọn LV-5 SUV hay LV-7 MPV?', answer: 'Nếu thường xuyên đi 5 người, LV-5 SUV cân bằng hơn về giá, tầm chạy và khả năng đi phố. LV-7 MPV phù hợp khi cần hàng ghế thứ ba hoặc chở nhiều hành lý.' },
  { title: 'Tư vấn thuê pin', question: 'Tôi nên mua đứt pin hay thuê pin?', answer: 'Thuê pin phù hợp khi muốn giảm giá mua ban đầu và cần chi phí pin đổi theo tháng. Mua đứt pin phù hợp khi đi ít, muốn sở hữu đầy đủ và tránh phí thuê dài hạn.' },
  { title: 'Chi phí lăn bánh', question: 'Giá lăn bánh ở Hà Nội khác TP.HCM thế nào?', answer: 'Chênh lệch chủ yếu nằm ở phí biển số: Hà Nội hiện cao hơn TP.HCM. Các khoản đăng kiểm, bảo trì và phí đường bộ vẫn được tính theo cấu hình và tỉnh thành đăng ký.' },
  { title: 'Sạc tại nhà', question: 'Xe có sạc được ở nhà chung cư không?', answer: 'Có thể sạc nếu ban quản lý cho phép và đường điện đáp ứng yêu cầu kỹ thuật. Cần kiểm tra công suất, aptomat, nối đất và vị trí lắp đặt trước khi lắp bộ sạc.' },
  { title: 'Bảo hành pin', question: 'Pin được bảo hành bao lâu?', answer: 'Pin được bảo hành theo chính sách hiện hành của hãng, ưu tiên kiểm tra tại đại lý khi có cảnh báo hệ thống hoặc suy giảm bất thường. Bạn nên giữ đầy đủ lịch sử bảo dưỡng.' },
  { title: 'Xe cho doanh nghiệp', question: 'LV-Cargo V9 có phù hợp giao hàng nội đô?', answer: 'LV-Cargo V9 phù hợp giao hàng nội đô nhờ tải trọng, chi phí vận hành thấp và khả năng sạc qua đêm. Doanh nghiệp nên tính tuyến đường theo km/ngày để chọn đúng cấu hình pin.' },
  { title: 'Thủ tục đặt cọc', question: 'Đặt cọc online sau bao lâu có nhân viên liên hệ?', answer: 'Sau khi hệ thống ghi nhận đặt cọc, đại lý phụ trách sẽ liên hệ để xác nhận cấu hình, màu xe và thời gian bàn giao. Trạng thái đơn có thể theo dõi trong tài khoản.' },
  { title: 'Lái thử tại nhà', question: 'Có hỗ trợ lái thử tại nhà không?', answer: 'Một số đại lý hỗ trợ lái thử tại nhà theo khu vực phục vụ. Sau khi đặt lịch, nhân viên sẽ xác nhận địa chỉ, khung giờ và điều kiện đường xung quanh.' },
];

async function seedDemoChatAndConsults(
  prisma: PrismaClient,
  users: DemoUser[],
  trims: DemoTrim[],
  adminId: string,
  now: Date,
): Promise<{ sessions: number; messages: number; consults: number }> {
  const sessions: Prisma.ChatSessionCreateManyInput[] = [];
  const messages: Prisma.ChatMessageCreateManyInput[] = [];
  let messageSequence = 1;
  for (let sessionIndex = 0; sessionIndex < CHAT_SESSION_COUNT; sessionIndex += 1) {
    const topic = CHAT_TOPICS[sessionIndex % CHAT_TOPICS.length];
    const user = sessionIndex % 7 === 0 ? null : users[(sessionIndex * 17 + 5) % users.length];
    const sessionId = `seed-demo-chat-session-${pad(sessionIndex + 1, 3)}`;
    const startedAt = clampNotAfter(daysAgo(now, (sessionIndex * 5) % 68, sessionIndex % 9), addMs(now, -2 * HOUR_MS));
    const turns = 1 + (sessionIndex % 3);
    let updatedAt = startedAt;
    for (let turn = 0; turn < turns; turn += 1) {
      const userAt = addMs(startedAt, turn * 35 * 60_000);
      const assistantAt = addMs(userAt, 2 * 60_000);
      const userMessage: Prisma.ChatMessageCreateManyInput = {
        id: `seed-demo-chat-message-${pad(messageSequence, 4)}`,
        sessionId,
        role: 'USER',
        content: turn === 0 ? topic.question : `${topic.question} Nếu đi nhiều vào cuối tuần thì sao?`,
        createdAt: userAt,
      };
      if (turn !== 0) userMessage.metadata = { pageContext: { path: '/vehicles' } } as Prisma.InputJsonValue;
      messages.push(userMessage);
      messageSequence += 1;
      const grounded = (sessionIndex + turn) % 4 !== 0;
      const ragMode = (sessionIndex + turn) % 5 === 0 ? 'extractive' : 'llm';
      const trim = trims[(sessionIndex * 3 + turn) % trims.length];
      const vehicleCard = {
        id: trim.model.id,
        slug: trim.model.slug,
        name: trim.model.name,
        category: trim.model.category,
        seats: trim.model.seats,
        powertrain: trim.model.powertrain,
        priceFromVnd: trim.basePriceVnd.toString(),
        rangeUpToKm: trim.rangeKm,
        href: `/vehicles/${trim.model.slug}`,
      };
      const baseMetadata = {
        intent: 'vehicle_consultation',
        actions: [{ type: 'primary', label: 'Xem chi tiết xe', href: `/vehicles/${trim.model.slug}` }],
        vehicles: [vehicleCard],
      };
      const metadata = grounded
        ? {
            ...baseMetadata,
            mode: 'rag',
            ragMode,
            citations: [
              { sourceType: 'vehicle', sourceKey: trim.model.slug, title: trim.model.name, href: `/vehicles/${trim.model.slug}` },
              { sourceType: 'cms', sourceKey: 'chinh-sach-bao-hanh', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
            ],
          }
        : baseMetadata;
      messages.push({
        id: `seed-demo-chat-message-${pad(messageSequence, 4)}`,
        sessionId,
        role: 'ASSISTANT',
        content: turn === 0 ? topic.answer : 'Nếu đi xa cuối tuần, nên ưu tiên cấu hình có tầm chạy cao hơn và lên lịch kiểm tra sạc trước chuyến đi. Bạn cũng có thể đặt lái thử để đánh giá ghế ngồi và tầm nhìn.',
        metadata: metadata as Prisma.InputJsonValue,
        createdAt: assistantAt,
      });
      messageSequence += 1;
      updatedAt = assistantAt;
    }
    sessions.push({
      id: sessionId,
      userId: user?.id ?? null,
      title: topic.title,
      createdAt: startedAt,
      updatedAt,
    });
  }
  await prisma.chatSession.createMany({ data: sessions, skipDuplicates: true });
  await prisma.chatMessage.createMany({ data: messages, skipDuplicates: true });

  const consults: Prisma.AssistantConsultCreateManyInput[] = [];
  for (let index = 0; index < ASSISTANT_CONSULT_COUNT; index += 1) {
    const llm = index % 3 !== 0;
    consults.push({
      id: `seed-demo-assistant-consult-${pad(index + 1, 2)}`,
      userId: adminId,
      question: index % 2 === 0 ? 'Nên ưu tiên dòng xe nào đang thiếu tồn kho?' : 'Chi tiếp thị so với giá trị đơn quy đổi thế nào?',
      answer: index % 2 === 0
        ? 'Ưu tiên kiểm tra các mẫu có đơn tăng nhanh nhưng tồn kho còn thấp, sau đó cân đối phân bổ xe về các đại lý có tỷ lệ lái thử chuyển đổi tốt.'
        : 'Chi tiếp thị cần được đọc cùng giá trị quy đổi theo kênh và theo tuần. Các chiến dịch có ROAS cao nhưng ít chuyển đổi gần nhất vẫn nên được kiểm tra nguồn khách trước khi tăng ngân sách.',
      mode: llm ? 'llm' : 'extractive',
      citations: [
        { sourceType: 'cms', sourceKey: 'huong-dan-dat-coc', title: 'Hướng dẫn đặt cọc', href: '/cms/huong-dan-dat-coc' },
        { sourceType: 'cms', sourceKey: 'chinh-sach-bao-hanh', title: 'Chính sách bảo hành', href: '/cms/chinh-sach-bao-hanh' },
      ] as Prisma.InputJsonValue,
      createdAt: daysAgo(now, (index * 4) % 42, index % 6),
    });
  }
  await prisma.assistantConsult.createMany({ data: consults, skipDuplicates: true });
  return { sessions: sessions.length, messages: messages.length, consults: consults.length };
}

function resourceIdFallback(index: number, coupons: DemoCoupon[], campaigns: DemoCampaign[]): string {
  const choice = index % 6;
  if (choice === 0) return coupons[index % coupons.length].id;
  if (choice === 1) return campaigns[index % campaigns.length].id;
  if (choice === 2) return 'RAG_ADMIN_ASSISTANT_ENABLED';
  if (choice === 3) return 'chinh-sach-bao-hanh';
  if (choice === 4) return `seed-demo-review-${pad((index % 120) + 1, 4)}`;
  return `seed-demo-payout-${pad(index % 7, 2)}-0`;
}

async function seedDemoAuditLogs(
  prisma: PrismaClient,
  plans: OrderPlan[],
  users: DemoUser[],
  coupons: DemoCoupon[],
  campaigns: DemoCampaign[],
  adminId: string,
  now: Date,
): Promise<number> {
  const rows: Prisma.AuditLogCreateManyInput[] = [];
  const actionSpecs: Array<{ action: string; resource: string; admin: boolean }> = [
    { action: 'ORDER_CREATED', resource: 'Order', admin: false },
    { action: 'PAYMENT_SUCCEEDED', resource: 'Payment', admin: false },
    { action: 'ORDER_ALLOCATED', resource: 'Order', admin: true },
    { action: 'ORDER_DELIVERED', resource: 'Order', admin: true },
    { action: 'ORDER_CANCELLED', resource: 'Order', admin: false },
    { action: 'REFUND_REQUESTED', resource: 'Refund', admin: false },
    { action: 'REFUND_PROCESSED', resource: 'Refund', admin: true },
    { action: 'TEST_DRIVE_BOOKED', resource: 'TestDrive', admin: false },
    { action: 'SERVICE_BOOKING_BOOKED', resource: 'ServiceAppointment', admin: false },
    { action: 'SERVICE_BOOKING_CONFIRMED', resource: 'ServiceAppointment', admin: true },
    { action: 'TRADE_IN_OFFERED', resource: 'TradeInRequest', admin: true },
    { action: 'TRADE_IN_REVIEW_STARTED', resource: 'TradeInRequest', admin: true },
    { action: 'PAYOUT_APPROVED', resource: 'Payout', admin: true },
    { action: 'COUPON_CREATED', resource: 'Coupon', admin: true },
    { action: 'CAMPAIGN_SPEND_RECORDED', resource: 'MarketingCampaign', admin: true },
    { action: 'FEATURE_FLAG_UPDATED', resource: 'FeatureFlag', admin: true },
    { action: 'CMS_PAGE_PUBLISHED', resource: 'CmsPage', admin: true },
    { action: 'REVIEW_PUBLISHED', resource: 'VehicleReview', admin: true },
  ];
  for (let index = 0; index < AUDIT_ROW_COUNT; index += 1) {
    const spec = actionSpecs[index % actionSpecs.length];
    const plan = plans[(index * 7) % plans.length];
    const actorId = spec.admin ? adminId : users[(index * 13) % users.length].id;
    const resourceId = spec.resource === 'Payment'
      ? plan.paymentId
      : spec.resource === 'Order'
        ? plan.orderId
        : spec.resource === 'Refund'
          ? `seed-demo-refund-${pad(plan.index)}`
          : spec.resource === 'TestDrive'
            ? `seed-demo-testdrive-${pad((index % 120) + 1, 4)}`
            : spec.resource === 'ServiceAppointment'
              ? `seed-demo-service-appointment-${pad((index % 120) + 1, 4)}`
              : spec.resource === 'TradeInRequest'
                ? plan.tradeInRequestId ?? `seed-demo-trade-in-queue-${pad((index % 54) + 1)}`
                : resourceIdFallback(index, coupons, campaigns);
    rows.push({
      id: `seed-demo-audit-${pad(index + 1, 4)}`,
      actorId,
      action: spec.action,
      resource: spec.resource,
      resourceId,
      meta: {
        source: 'seed-engagement-demo',
        ...(spec.resource === 'Order' || spec.resource === 'Payment' || spec.resource === 'Refund' ? { orderId: plan.orderId } : {}),
        dealerId: plan.dealer.id,
      } as Prisma.InputJsonValue,
      createdAt: daysAgo(now, (index * 11) % 120, index % 10),
    });
  }
  await prisma.auditLog.createMany({ data: rows, skipDuplicates: true });
  return rows.length;
}

export async function seedEngagementDemo(
  prisma: PrismaClient,
  input: { users: DemoUser[]; dealers: DemoDealer[]; trims: DemoTrim[]; plans: OrderPlan[]; coupons: DemoCoupon[]; campaigns: DemoCampaign[]; adminId: string; now: Date },
): Promise<EngagementSummary> {
  // Same reseed-convergence contract as the commerce seed: rows in these
  // tables exist conditionally on order status, which drifts with wall-clock
  // time. Prune the seed-demo-* namespace (never real user rows) so a reseed
  // rebuilds engagement data exactly. Chat messages cascade with sessions.
  await prisma.chatMessage.deleteMany({ where: { id: { startsWith: 'seed-demo-chat-message-' } } });
  await prisma.chatSession.deleteMany({ where: { id: { startsWith: 'seed-demo-chat-session-' } } });
  await prisma.notification.deleteMany({ where: { id: { startsWith: 'seed-demo-notification-' } } });
  await prisma.outboxEvent.deleteMany({ where: { id: { startsWith: 'seed-demo-outbox-' } } });
  await prisma.auditLog.deleteMany({ where: { id: { startsWith: 'seed-demo-audit-' } } });
  await prisma.assistantConsult.deleteMany({ where: { id: { startsWith: 'seed-demo-assistant-consult-' } } });
  await prisma.vehicleReview.deleteMany({ where: { id: { startsWith: 'seed-demo-review-' } } });
  await prisma.savedVehicle.deleteMany({ where: { id: { startsWith: 'seed-demo-saved-vehicle-' } } });
  await prisma.testDrive.deleteMany({ where: { id: { startsWith: 'seed-demo-testdrive-' } } });
  await prisma.serviceAppointment.deleteMany({ where: { id: { startsWith: 'seed-demo-service-appointment-' } } });
  const staff = await upsertDemoStaff(prisma, input.dealers);
  const slots = await upsertDemoCapacitySlots(prisma, input.dealers, input.now);
  const testDrives = await seedDemoTestDrives(prisma, input.users, input.trims, slots.testDriveSlots, input.now);
  const serviceAppointments = await seedDemoServiceAppointments(prisma, input.users, input.trims, slots.serviceSlots, input.now);
  for (const slot of slots.serviceSlots) {
    await prisma.serviceAppointment.updateMany({ where: { slotId: slot.id }, data: { scheduledAt: vietnamScheduledAt(slot.date, slot.startTime) } });
  }
  await syncSlotBookedCounts(prisma, slots.testDriveSlots, slots.serviceSlots);
  const savedVehicles = await seedDemoSavedVehicles(prisma, input.users, input.trims, input.now);
  const reviews = await seedDemoReviews(prisma, input.plans, input.now);
  const notifications = await seedDemoNotifications(prisma, input.dealers, input.plans, testDrives, serviceAppointments, input.now);
  const chat = await seedDemoChatAndConsults(prisma, input.users, input.trims, input.adminId, input.now);
  const auditLogs = await seedDemoAuditLogs(prisma, input.plans, input.users, input.coupons, input.campaigns, input.adminId, input.now);
  const outboxEvents = await seedDemoOutbox(prisma, input.dealers, input.plans, testDrives, slots.testDriveSlots, input.now);
  return {
    staffSellers: staff.sellers,
    staffManagers: staff.managers,
    savedVehicles,
    reviews,
    testDrives: testDrives.length,
    serviceAppointments: serviceAppointments.length,
    notifications,
    chatSessions: chat.sessions,
    chatMessages: chat.messages,
    assistantConsults: chat.consults,
    auditLogs,
    outboxEvents,
  };
}
