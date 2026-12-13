import { PrismaClient, Role, VehicleCategory, VehicleType } from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Starting VinFast Database Seeding...');

  // 1. Dọn sạch dữ liệu cũ (nếu có)
  await prisma.serviceBooking.deleteMany();
  await prisma.order.deleteMany();
  await prisma.testDrive.deleteMany();
  await prisma.vehicleSpec.deleteMany();
  await prisma.vehicleColor.deleteMany();
  await prisma.vehicleVariant.deleteMany();
  await prisma.vehicleModel.deleteMany();
  await prisma.chargingStation.deleteMany();
  await prisma.showroom.deleteMany();
  await prisma.user.deleteMany();

  // 2. Tạo tài khoản mẫu (Admin & Staff & Customer)
  const passwordHash = await bcrypt.hash('VinFast@2026', 10);

  const admin = await prisma.user.create({
    data: {
      email: 'admin@vinfast.example',
      fullName: 'Quản Trị Viên Hệ Thống',
      passwordHash,
      role: Role.ADMIN,
      phoneNumber: '1900232389',
    },
  });

  const staff = await prisma.user.create({
    data: {
      email: 'staff.thaodien@vinfast.example',
      fullName: 'Nguyễn Văn Tư Vấn',
      passwordHash,
      role: Role.STAFF,
      phoneNumber: '0901234567',
    },
  });

  const customer = await prisma.user.create({
    data: {
      email: 'khachhang@gmail.com',
      fullName: 'Trần Thị Ngọc Quyên',
      passwordHash,
      role: Role.CUSTOMER,
      phoneNumber: '0988776655',
      address: 'TP. Thủ Đức, TP. Hồ Chí Minh',
    },
  });

  console.log(`✅ Users created: Admin (${admin.email}), Staff (${staff.email}), Customer (${customer.email})`);

  // 3. Tạo Showroom đại diện
  const showroom1 = await prisma.showroom.create({
    data: {
      name: 'VinFast Landmark 81',
      address: 'Tầng B1, TTTM Vincom Center Landmark 81, 720A Điện Biên Phủ, P. 22, Bình Thạnh',
      city: 'TP. Hồ Chí Minh',
      district: 'Bình Thạnh',
      phoneNumber: '02838218888',
      latitude: 10.795,
      longitude: 106.7218,
      openHours: '09:00 - 22:00',
    },
  });

  const showroom2 = await prisma.showroom.create({
    data: {
      name: 'VinFast Thảo Điền',
      address: '159 Xa Lộ Hà Nội, P. Thảo Điền, TP. Thủ Đức',
      city: 'TP. Hồ Chí Minh',
      district: 'TP. Thủ Đức',
      phoneNumber: '02873008888',
      latitude: 10.803,
      longitude: 106.738,
      openHours: '08:00 - 21:00',
    },
  });

  const showroom3 = await prisma.showroom.create({
    data: {
      name: 'VinFast Royal City',
      address: 'TTTM Vincom Mega Mall Royal City, 72A Nguyễn Trãi, Thượng Đình, Thanh Xuân',
      city: 'Hà Nội',
      district: 'Thanh Xuân',
      phoneNumber: '02439758888',
      latitude: 21.002,
      longitude: 105.815,
      openHours: '09:00 - 22:00',
    },
  });

  console.log('✅ Showrooms created.');

  // 4. Tạo Trạm Sạc Mẫu (Charging Stations)
  await prisma.chargingStation.createMany({
    data: [
      {
        name: 'Trạm Sạc Vincom Landmark 81 - Tầng Hầm B2',
        address: '720A Điện Biên Phủ, P. 22, Bình Thạnh, TP.HCM',
        city: 'TP. Hồ Chí Minh',
        latitude: 10.795,
        longitude: 106.7218,
        totalPorts: 12,
        availablePorts: 8,
        powerType: 'DC 60kW, DC 250kW (Siêu nhanh)',
        is247: true,
      },
      {
        name: 'Trạm Sạc Vincom Mega Mall Thảo Điền',
        address: '159 Xa Lộ Hà Nội, P. Thảo Điền, TP. Thủ Đức, TP.HCM',
        city: 'TP. Hồ Chí Minh',
        latitude: 10.803,
        longitude: 106.738,
        totalPorts: 8,
        availablePorts: 5,
        powerType: 'AC 11kW, DC 60kW',
        is247: true,
      },
      {
        name: 'Trạm Sạc Trạm Dừng Nghỉ Cao Tốc Long Thành - Dầu Giây',
        address: 'Km41 Cao tốc TP.HCM - Long Thành',
        city: 'Đồng Nai',
        latitude: 10.822,
        longitude: 106.945,
        totalPorts: 16,
        availablePorts: 11,
        powerType: 'DC 250kW (Siêu nhanh 24/7)',
        is247: true,
      },
    ],
  });

  console.log('✅ Charging stations created.');

  // 5. Tạo Dòng Xe Điện Theo Phân Khúc Số Hành Khách & Khối Lượng Thực Tải
  // 5.1. Xe máy điện đô thị: Evo 200 EV (2 hành khách • Thực tải 150 kg)
  const evo200 = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast Evo 200 EV',
      slug: 'vinfast-evo-200',
      type: VehicleType.MOTORBIKE,
      category: VehicleCategory.MOTORBIKE_2P,
      passengerCapacity: 2,
      payloadKg: 150,
      tagline: 'Xe máy điện 2 chỗ • Thực tải 150 kg • Quán quân cự ly 205 km',
      description:
        'Mẫu xe máy điện quốc dân tối ưu cho 2 hành khách với khối lượng thực tải 150 kg, pin LFP chống cháy nổ và chi phí vận hành siêu tiết kiệm.',
      basePrice: 15000000,
      thumbnailUrl: '/assets/cars/evo200.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'Evo 200 Lite (Thuê Pin • Không cần bằng lái)',
            price: 15000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 205,
            powerHp: 3,
            acceleration: 'Tốc độ tối đa 49 km/h',
          },
          {
            name: 'Evo 200 Tiêu Chuẩn (Thuê Pin)',
            price: 17500000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 203,
            powerHp: 3,
            acceleration: 'Tốc độ tối đa 70 km/h',
          },
          {
            name: 'Evo 200 LFP (Kèm Pin Vĩnh Viễn)',
            price: 22900000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 203,
            powerHp: 3,
            acceleration: 'Tốc độ tối đa 70 km/h',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Đỏ Tươi', colorHex: '#C00000', imageUrl: '/assets/cars/evo200.jpg', extraPrice: 0 },
          { colorName: 'Trắng Ngọc Trai', colorHex: '#FAFAFA', imageUrl: '/assets/cars/evo200.jpg', extraPrice: 0 },
          { colorName: 'Xanh Đen', colorHex: '#1C2833', imageUrl: '/assets/cars/evo200.jpg', extraPrice: 0 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '2 người' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '150 kg' },
          { category: 'Kích thước & Trọng lượng', specKey: 'Dài x Rộng x Cao', specValue: '1.804 x 683 x 1.127 mm' },
          { category: 'Động cơ & Vận hành', specKey: 'Tốc độ tối đa', specValue: '70 km/h' },
          { category: 'Pin & Sạc', specKey: 'Loại pin', specValue: 'Pin LFP chống cháy nổ' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường tối đa', specValue: '205 km / lần sạc' },
        ],
      },
    },
  });

  // 5.2. Mini EV 4 chỗ: VF 3 (4 hành khách • Thực tải 300 kg)
  const vf3 = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast VF 3 Mini EV',
      slug: 'vinfast-vf-3',
      type: VehicleType.CAR,
      category: VehicleCategory.MINI_4P,
      passengerCapacity: 4,
      payloadKg: 300,
      tagline: 'Ô tô điện mini 4 chỗ • Thực tải 300 kg • Linh hoạt đô thị',
      description:
        'VinFast VF 3 thiết kế tối ưu cho 4 hành khách với khối lượng thực tải 300 kg, nhỏ gọn linh hoạt trong đô thị cùng chi phí sở hữu dễ tiếp cận.',
      basePrice: 189000000,
      thumbnailUrl: '/assets/cars/vf3.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'VF 3 Eco (Thuê Pin • Thực tải 300 kg)',
            price: 189000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 215,
            powerHp: 43,
            acceleration: '5.3 giây (0–50 km/h)',
          },
          {
            name: 'VF 3 Plus (Kèm Pin LFP • Thực tải 300 kg)',
            price: 239000000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 215,
            powerHp: 43,
            acceleration: '5.3 giây (0–50 km/h)',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Vàng Nắng Mai (Solar Yellow)', colorHex: '#FDB813', imageUrl: '/assets/cars/vf3.jpg', extraPrice: 0 },
          { colorName: 'Xanh Lá Nhạt (Zenith Grey)', colorHex: '#8DA399', imageUrl: '/assets/cars/vf3.jpg', extraPrice: 0 },
          { colorName: 'Trắng Tinh Khôi (Brahminy White)', colorHex: '#F5F5F5', imageUrl: '/assets/cars/vf3.jpg', extraPrice: 0 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '4 người' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '300 kg' },
          { category: 'Kích thước & Trọng lượng', specKey: 'Dài x Rộng x Cao', specValue: '3.190 x 1.679 x 1.622 mm' },
          { category: 'Động cơ & Vận hành', specKey: 'Công suất tối đa', specValue: '32 kW (43 HP)' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường 1 lần sạc (NEDC)', specValue: '215 km' },
          { category: 'Pin & Sạc', specKey: 'Thời gian sạc nhanh (10-70%)', specValue: '36 phút' },
        ],
      },
    },
  });

  // 5.3. Van Điện Chở Hàng: EC Van Cargo (2 hành khách • Thực tải 900 kg)
  const ecVan = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast EC Van Cargo',
      slug: 'vinfast-ec-van',
      type: VehicleType.CAR,
      category: VehicleCategory.CARGO_VAN,
      passengerCapacity: 2,
      payloadKg: 900,
      tagline: 'Xe tải Van điện • 2 hành khách • Thực tải 900 kg (2.600L)',
      description:
        'Dòng xe điện thương mại chuyên chở hàng hóa nội đô với khoang chở hàng rộng 2.600 lít, sức tải thực tế lên đến 900 kg và chi phí sạc siêu rẻ.',
      basePrice: 245000000,
      thumbnailUrl: '/assets/cars/ec-van.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'EC Van Tiêu Chuẩn (Thuê Pin • Thực tải 900 kg)',
            price: 245000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 220,
            powerHp: 45,
            acceleration: 'Tải nặng leo dốc 20%',
          },
          {
            name: 'EC Van Pro (Kèm Pin LFP • Thực tải 900 kg)',
            price: 295000000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 240,
            powerHp: 54,
            acceleration: 'Sạc nhanh DC 42 phút',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Bạc Thương Mại (Commercial Silver)', colorHex: '#CBD5E1', imageUrl: '/assets/cars/ec-van.jpg', extraPrice: 0 },
          { colorName: 'Trắng Ngọc Trai', colorHex: '#F8FAFC', imageUrl: '/assets/cars/ec-van.jpg', extraPrice: 0 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '2 người (Cabin kép)' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '900 kg' },
          { category: 'Sức chở & Tải trọng', specKey: 'Dung tích khoang hàng', specValue: '2.600 lít' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường 1 lần sạc', specValue: '240 km' },
        ],
      },
    },
  });

  // 5.4. SUV Điện 5 Chỗ: VF 7 EV (5 hành khách • Thực tải 450 kg)
  const vf7 = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast VF 7 EV',
      slug: 'vinfast-vf-7',
      type: VehicleType.CAR,
      category: VehicleCategory.EV_5P,
      passengerCapacity: 5,
      payloadKg: 450,
      tagline: 'SUV điện 5 chỗ • Thực tải 450 kg • Hiệu suất AWD & ADAS Lv.2',
      description:
        'Mẫu SUV điện cỡ C dành cho 5 hành khách với khối lượng thực tải 450 kg, thiết kế phi thuyền tương lai từ Torino Design và công nghệ ADAS cấp độ 2.',
      basePrice: 549000000,
      thumbnailUrl: '/assets/cars/vf7.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'VF 7 Eco (Thuê Pin • 174 HP)',
            price: 549000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 375,
            powerHp: 174,
            acceleration: '10.0 giây',
          },
          {
            name: 'VF 7 Plus (Thuê Pin • ADAS Lv.2)',
            price: 629000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 431,
            powerHp: 349,
            acceleration: '5.8 giây',
          },
          {
            name: 'VF 7 Plus (Kèm Pin LFP)',
            price: 699000000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 431,
            powerHp: 349,
            acceleration: '5.8 giây',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Xanh VinFast Blue', colorHex: '#003366', imageUrl: '/assets/cars/vf7.jpg', extraPrice: 0 },
          { colorName: 'Đỏ Crimson Red', colorHex: '#8B0000', imageUrl: '/assets/cars/vf7.jpg', extraPrice: 6000000 },
          { colorName: 'Xám Desat Silver', colorHex: '#808080', imageUrl: '/assets/cars/vf7.jpg', extraPrice: 0 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '5 người' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '450 kg' },
          { category: 'Kích thước & Trọng lượng', specKey: 'Dài x Rộng x Cao', specValue: '4.545 x 1.890 x 1.635 mm' },
          { category: 'Động cơ & Vận hành', specKey: 'Công suất tối đa', specValue: '349 HP (Bản Plus)' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường di chuyển (WLTP)', specValue: '431 km' },
        ],
      },
    },
  });

  // 5.5. Sedan Thuần Điện 5 Chỗ: Lux EV Sedan (5 hành khách • Thực tải 500 kg)
  const luxSedan = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast Lux EV Sedan',
      slug: 'vinfast-lux-sedan',
      type: VehicleType.CAR,
      category: VehicleCategory.EV_5P,
      passengerCapacity: 5,
      payloadKg: 500,
      tagline: 'Sedan thuần điện 5 chỗ • Thực tải 500 kg • Thiết kế Pininfarina',
      description:
        'Phiên bản thuần điện hạng sang với đường nét khí động học từ studio Pininfarina Ý, tối ưu cho 5 hành khách, thực tải 500 kg và tầm di chuyển 520 km.',
      basePrice: 589000000,
      thumbnailUrl: '/assets/cars/vinfast-sedan.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'Lux EV Tiêu Chuẩn (Thuê Pin • Thực tải 500 kg)',
            price: 589000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 480,
            powerHp: 228,
            acceleration: '6.8 giây',
          },
          {
            name: 'Lux EV Cao Cấp (Kèm Pin • Da Nappa + ADAS)',
            price: 689000000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 520,
            powerHp: 268,
            acceleration: '5.9 giây',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Đen Huyền Bí (Jet Black)', colorHex: '#111318', imageUrl: '/assets/cars/vinfast-sedan.jpg', extraPrice: 0 },
          { colorName: 'Xanh VinFast Blue', colorHex: '#0047AB', imageUrl: '/assets/cars/vinfast-sedan.jpg', extraPrice: 0 },
          { colorName: 'Đỏ Crimson Red', colorHex: '#990011', imageUrl: '/assets/cars/vinfast-sedan.jpg', extraPrice: 6000000 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '5 người' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '500 kg' },
          { category: 'Động cơ & Vận hành', specKey: 'Hệ truyền động', specValue: 'Thuần điện (100% Electric)' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường 1 lần sạc', specValue: '520 km' },
        ],
      },
    },
  });

  // 5.6. MPV Điện Gia Đình 7 Chỗ: Limo 7 EV (7 hành khách • Thực tải 650 kg)
  const limo7 = await prisma.vehicleModel.create({
    data: {
      name: 'VinFast Limo 7 EV',
      slug: 'vinfast-limo-7',
      type: VehicleType.CAR,
      category: VehicleCategory.MPV_7P,
      passengerCapacity: 7,
      payloadKg: 650,
      tagline: 'MPV điện 7 chỗ • Thực tải 650 kg • Rộng rãi cho cả gia đình',
      description:
        'Mẫu MPV thuần điện 3 hàng ghế chở đủ 7 hành khách với khối lượng thực tải 650 kg, khoang hành lý rộng lớn và chi phí vận hành tiết kiệm vượt trội.',
      basePrice: 695000000,
      thumbnailUrl: '/assets/cars/mpv7.jpg',
      isFeatured: true,
      variants: {
        create: [
          {
            name: 'Limo 7 Eco (Thuê Pin • 7 chỗ • Thực tải 650 kg)',
            price: 695000000,
            batteryOption: 'THUE_PIN',
            rangePerCharge: 450,
            powerHp: 201,
            acceleration: '8.5 giây',
          },
          {
            name: 'Limo 7 Plus (Kèm Pin LFP • 7 chỗ Thương gia)',
            price: 785000000,
            batteryOption: 'KEM_PIN',
            rangePerCharge: 470,
            powerHp: 241,
            acceleration: '7.9 giây',
          },
        ],
      },
      colors: {
        create: [
          { colorName: 'Xanh Đại Dương (Deep Ocean)', colorHex: '#0F3D5E', imageUrl: '/assets/cars/mpv7.jpg', extraPrice: 0 },
          { colorName: 'Đen Huyền Bí (Jet Black)', colorHex: '#111318', imageUrl: '/assets/cars/mpv7.jpg', extraPrice: 0 },
        ],
      },
      specs: {
        create: [
          { category: 'Sức chở & Tải trọng', specKey: 'Số hành khách chở được', specValue: '7 người (3 hàng ghế)' },
          { category: 'Sức chở & Tải trọng', specKey: 'Khối lượng thực tải', specValue: '650 kg' },
          { category: 'Pin & Sạc', specKey: 'Quãng đường 1 lần sạc', specValue: '470 km' },
        ],
      },
    },
  });

  console.log(
    `✅ Vehicles created: Evo 200 (${evo200.id}), VF 3 (${vf3.id}), EC Van (${ecVan.id}), VF 7 (${vf7.id}), Lux EV (${luxSedan.id}), Limo 7 (${limo7.id})`,
  );

  // 8. Tạo 1 Đơn Đặt Cọc Mẫu (Sample Order)
  const vf7Variant = await prisma.vehicleVariant.findFirst({ where: { modelId: vf7.id } });
  const vf7Color = await prisma.vehicleColor.findFirst({ where: { modelId: vf7.id } });

  if (vf7Variant && vf7Color) {
    const order = await prisma.order.create({
      data: {
        orderNumber: 'VF-20261112-9832',
        userId: customer.id,
        customerName: customer.fullName,
        customerPhone: customer.phoneNumber || '0988776655',
        customerEmail: customer.email,
        citizenId: '079204012345',
        modelId: vf7.id,
        variantId: vf7Variant.id,
        colorId: vf7Color.id,
        showroomId: showroom1.id,
        depositAmount: 15000000, // 15 triệu đặt cọc
        totalCarPrice: vf7Variant.price,
        status: 'PAID',
        paymentMethod: 'VNPAY',
        transactionId: 'VNPAY_TRANS_89127391',
        paidAt: new Date(),
      },
    });

    console.log(`✅ Sample Deposit Order created: ${order.orderNumber}`);
  }

  console.log('🎉 Seeding successfully finished!');
}

main()
  .catch((e) => {
    console.error('❌ Error during seeding:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
