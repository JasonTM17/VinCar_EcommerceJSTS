# VinFast Web - Backend API 🚗⚡

Hệ thống Backend RESTful API hoàn chỉnh phục vụ nền tảng Web VinFast (giới thiệu dòng xe ô tô & xe máy điện, cấu hình dự toán giá lăn bánh, đặt lịch lái thử xe tại đại lý, mạng lưới showroom & trạm sạc định vị GPS, và đặt cọc xe trực tuyến tích hợp cổng VNPay).

---

## 🛠️ Công Nghệ Sử Dụng (Tech Stack)

- **Framework**: [NestJS](https://nestjs.com/) v11 (TypeScript)
- **Database ORM**: [Prisma ORM](https://www.prisma.io/) v6
- **Database**: PostgreSQL
- **Bảo mật**: JWT (JSON Web Token), Passport, Bcrypt, Helmet, CORS
- **Cổng thanh toán**: VNPay Sandbox (Tạo URL & Xác thực chữ ký số HMAC-SHA512)
- **Tài liệu API**: Swagger UI (OpenAPI 3.0)

---

## 📁 Cấu Trúc Dự Án

```
server/
├── prisma/
│   ├── schema.prisma       # Định nghĩa Schema Cơ sở dữ liệu (Xe, Showroom, Cọc, ...)
│   └── seed.ts             # Dữ liệu khởi tạo (VF 3, VF 7, Evo 200, Showroom, Admin)
├── src/
│   ├── modules/
│   │   ├── auth/           # Đăng ký, Đăng nhập, JWT Guard, Phân quyền RBAC
│   │   ├── vehicles/       # Quản lý dòng xe, biến thể (Eco/Plus), màu sắc, specs
│   │   ├── showrooms/      # Tra cứu showroom & trạm sạc gần nhất (Haversine GPS)
│   │   ├── test-drives/    # Đăng ký và quản lý lịch lái thử xe
│   │   └── orders/         # Đặt cọc xe và tích hợp thanh toán VNPay
│   ├── prisma/             # Prisma Service kết nối CSDL
│   ├── app.module.ts       # Module gốc của ứng dụng
│   └── main.ts             # Điểm khởi chạy hệ thống, cấu hình Swagger & Validation
├── docker-compose.yml      # Cấu hình container PostgreSQL
├── package.json
└── tsconfig.json
```

---

## 🚀 Hướng Dẫn Cài Đặt & Chạy Hệ Thống

### 1. Cài đặt các gói phụ thuộc (Dependencies)
Mở terminal tại thư mục `server`:
```bash
cd D:\VinFast.web\server
npm install
```

### 2. Khởi động Cơ sở dữ liệu (PostgreSQL)
Nếu máy bạn có cài Docker:
```bash
docker compose up -d
```
*(Nếu bạn đã cài sẵn PostgreSQL cục bộ trên máy, hãy mở file `.env` và cập nhật thông số kết nối `DATABASE_URL`)*.

### 3. Đồng bộ Database Schema & Khởi tạo dữ liệu mẫu (Seed Data)
```bash
# 3.1. Đồng bộ cấu trúc bảng vào PostgreSQL
npx prisma db push

# 3.2. Nạp dữ liệu mẫu (các dòng xe VF 3, VF 7, Evo 200, Showroom và Tài khoản Admin)
npm run db:seed
```

### 4. Khởi chạy Server ở chế độ Phát triển (Development)
```bash
npm run dev
```

Server sẽ lắng nghe tại:
- **API Base URL**: `http://localhost:5000/api/v1`
- **Swagger UI (Test API trực quan trên trình duyệt)**: `http://localhost:5000/api/docs`
- **Giao diện quản lý Database trực quan (Prisma Studio)**: `npm run db:studio` (mở tại `http://localhost:5555`)

---

## 🔑 Tài Khoản Mẫu Được Khởi Tạo Sẵn (Seed Accounts)

| Vai trò | Email | Mật khẩu | Quyền hạn |
| :--- | :--- | :--- | :--- |
| **Quản trị viên (ADMIN)** | `admin@vinfast.example` | `VinFast@2026` | Toàn quyền quản trị danh mục xe, duyệt cọc, quản lý nhân viên |
| **Tư vấn viên (STAFF)** | `staff.thaodien@vinfast.example` | `VinFast@2026` | Tiếp nhận và duyệt lịch hẹn lái thử của khách |
| **Khách hàng (CUSTOMER)** | `khachhang@gmail.com` | `VinFast@2026` | Xem lịch sử đặt cọc, thông tin xe cá nhân |

---

## 📌 Danh Mục API Chính (Tóm Tắt)

### 1. Xác thực & Người dùng (`/api/v1/auth`)
- `POST /api/v1/auth/register` : Đăng ký tài khoản
- `POST /api/v1/auth/login` : Đăng nhập lấy Bearer JWT Token
- `GET /api/v1/auth/me` : Lấy thông tin cá nhân hiện tại

### 2. Danh mục Xe VinFast (`/api/v1/vehicles`)
- `GET /api/v1/vehicles` : Danh sách tất cả các xe (hỗ trợ query `type=CAR|MOTORBIKE`, `search`, `isFeatured`)
- `GET /api/v1/vehicles/:slug` : Thông tin chi tiết kèm các gói pin, biến thể, bảng màu và thông số kỹ thuật đã nhóm
- `POST /api/v1/vehicles` : [Admin] Thêm mẫu xe mới
- `PATCH /api/v1/vehicles/:id` : [Admin] Sửa thông tin xe
- `DELETE /api/v1/vehicles/:id` : [Admin] Xóa xe

### 3. Bản đồ Showroom & Trạm sạc (`/api/v1/locations`)
- `GET /api/v1/locations/showrooms` : Danh sách showroom theo tỉnh thành
- `GET /api/v1/locations/charging-stations` : Danh sách trạm sạc pin
- `GET /api/v1/locations/nearby?lat=...&lng=...&radiusKm=15` : Tìm kiếm trạm sạc & showroom gần nhất theo định vị GPS

### 4. Đặt lịch lái thử (`/api/v1/test-drives`)
- `POST /api/v1/test-drives` : Khách hàng đăng ký lái thử xe
- `GET /api/v1/test-drives` : [Staff/Admin] Xem danh sách đăng ký
- `PATCH /api/v1/test-drives/:id/status` : [Staff/Admin] Cập nhật trạng thái

### 5. Đặt cọc & Thanh toán (`/api/v1/orders`)
- `POST /api/v1/orders/deposit` : Đặt cọc xe và tự động sinh link thanh toán VNPay
- `GET /api/v1/orders/payment-return` : Tiếp nhận kết quả thanh toán từ VNPay
- `GET /api/v1/orders/my-orders` : Khách hàng xem lịch sử các đơn đặt cọc
- `GET /api/v1/orders/:orderNumber` : Tra cứu tình trạng đơn cọc bằng mã đơn
