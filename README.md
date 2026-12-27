# Lạc Việt EV — Nền tảng thương mại điện tử xe điện

Đồ án thương mại điện tử hoàn chỉnh cho showroom ô tô điện: storefront 3D tương tác, luồng đặt cọc – thanh toán – hoàn tiền đầy đủ, cổng bán hàng theo đại lý, trung tâm quản trị với phân tích tài chính đa chiều, và hệ thống trợ lý AI (RAG) phục vụ riêng cho ba vai trò người mua – người bán – quản trị viên.

## Demo trực tuyến (production)

| | |
|---|---|
| **Storefront** | https://lacviet-ev.vercel.app |
| **API** | https://lacviet-ev-api.onrender.com/api/v1 |
| **Tài khoản demo** | [`docs/demo-accounts.md`](docs/demo-accounts.md) — admin / dealer manager / seller / 180 khách hàng, copy là đăng nhập được |
| **Container images** | `ghcr.io/jasontm17/vincar-web` · `vincar-api` · `vincar-worker` (tag `v1.0.0`, `latest`) |
| **Release** | [v1.0.0](https://github.com/JasonTM17/VinCar_EcommerceJSTS/releases/tag/v1.0.0) |

## Hành trình người mua end-to-end

Nghiên cứu danh mục 12 mẫu xe → xem chi tiết với **showroom 3D tương tác** (model GLB, đổi màu sơn trực tiếp) → so sánh tới 3 mẫu → ước tính chi phí lăn bánh theo tỉnh thành → mô phỏng trả góp → cấu hình xe (trim, màu, gói pin thuê/mua, phụ kiện) → đăng ký lái thử theo slot showroom → đặt cọc trực tuyến → thanh toán (mock gateway demo + webhook HMAC-SHA256 qua header `x-signature`; dữ liệu demo gắn nhãn provider vnpay/vietqr mô phỏng, chưa tích hợp SDK riêng) → theo dõi đơn, hoàn tiền, lịch bảo dưỡng tại trang cá nhân.

Mọi bước đều chạy được trên production với dữ liệu demo đầy đủ — không phải mockup tĩnh.

## Bề mặt tính năng theo vai trò

**Người mua (storefront công khai)**
- Catalogue 12 mẫu xe, 6 mẫu có stage 3D tương tác đổi màu (4 model GLB + 2 thân xe parametric dựng bằng code); showroom VR nhúng theo từng đại lý (stage 3D nội bộ `/vr/<id>` của showroom, mở từ công cụ **Showroom VR** trên header)
- Phim giới thiệu Lạc Việt EV (`ev-intro.mp4` + poster riêng): nút phát/dừng và tắt tiếng ngay trên khối trang chủ, dialog toàn màn hình từ header, tôn trọng `prefers-reduced-motion`, khai báo `VideoObject` JSON-LD duy nhất ở trang chủ
- Configurator đầy đủ: trim, màu ngoại thất, gói thuê pin (Tiêu chuẩn 1,9 tr/tháng · Mở rộng 2,9 tr/tháng · Cao cấp 3,9 tr/tháng), phụ kiện chính hãng — sao chép liên kết cấu hình chia sẻ được
- Thanh toán cọc: coupon, mã giới thiệu, trừ tiền trade-in; mock-payment demo một chạm trên production
- Chatbot tư vấn AI có trích nguồn, đề xuất xe theo nhu cầu tự nhiên (`/recommend`) — nhập tay hoặc **tìm bằng giọng nói tiếng Việt** (Web Speech API vi-VN, mic chỉ bật ở `/recommend`; trình duyệt không hỗ trợ thì nút tự ẩn), CMS tin tức/chính sách
- Trang cá nhân `/me`: đơn cọc, lái thử, lịch bảo dưỡng, trade-in, referral, đánh giá, thông báo, tài chính

**Người bán / quản lý đại lý (`/seller`)**
- Đơn hàng dealer-scoped, tồn kho, payout/hoa hồng, lịch lái thử, thống kê; trợ lý AI phân tích trong phạm vi đại lý mình

**Quản trị viên (`/admin`)**
- Finance insights đa chiều + cockpit chủ doanh nghiệp (`/admin/finance`, `/admin/finance/owner`), công cụ trả góp/thuế (`/finance`, `/on-road`), quản trị quy tắc phí lăn bánh (`/admin/fees`)
- Marketing: chiến dịch/banner/coupon, hiệu quả khuyến mãi & phễu báo giá (`/admin/promotion-analytics`), nhịp ngân sách & đề xuất tái phân bổ (`/admin/marketing-pacing`)
- Vận hành: sức khỏe kho xe (`/admin/inventory`), hậu mãi đa đại lý (`/admin/service`), vận hành lái thử & chuyển đổi (`/admin/test-drives`, có thao tác hoàn tất/vắng mặt), điểm đại lý (`/admin/dealer-scorecard`), vận hành chung (`/admin/operations`)
- Khách hàng & tăng trưởng: RFM/cohort retention (`/admin/customers`), giới thiệu (`/admin/referrals`), đánh giá, newsletter/banner, SEO & CMS + knowledge base RAG (`/admin/seo`, `/admin/cms`)
- Quản trị hệ thống: catalog, feature flags, dealers/sellers, định giá xe cũ (`/admin/trade-in`), audit explorer có lọc/tải CSV (`/admin/audit`), trợ lý AI admin phân tích số liệu kinh doanh 30 ngày thật kèm trích dẫn

## AI/RAG — cấu hình chuyên sâu ba vai trò

Pipeline retrieval nội bộ (không vector store ngoài): hybrid cosine trên hashed n-gram embedding 384-dim (FNV-1a, trọng số 0,65) + IDF-weighted lexical overlap (0,35) trên knowledge base CMS, catalog fact sheets và support facts. Sinh câu trả lời qua **DeepSeek** (primary) → **LongCat** (fallback) → extractive fallback xác định khi không có key — thiết kế **fail-closed**: chatbot không bao giờ 500 vì lỗi retrieval, flag tắt thì trả lời nguyên bản rule-based. Knowledge base 21 trang chuyên sâu (thuê pin, trả góp, đổi xe cũ, sạc pin, bảo hành, đặt lịch lái thử, cam kết showroom, chỉ số kinh doanh, …) — chunk index tính lúc khởi động, không phải số cố định — prewarm khi khởi động. Mọi câu trả lời kèm citation, mọi consult đều ghi audit.

## Kiến trúc

```
├── apps/
│   ├── api/        NestJS 11 + Prisma 6 — REST /api/v1, JWT RBAC 4 vai trò,
│   │               idempotent payments, outbox notifications, maintenance loop
│   ├── web/        Next.js 16 (App Router) + React 19 + Tailwind 4 + three.js
│   │               storefront + /seller + /admin trong cùng một app
│   └── worker/     Transactional outbox poller/dispatcher (email, notifications)
├── packages/
│   ├── pricing/    logic giá, trả góp, khuyến mãi (shared BE/FE)
│   ├── outbox/     transactional outbox primitives
│   └── shared-js/  VND formatting, slug helpers
├── scripts/        live e2e journeys (checkout, chat, RAG, marketing, …)
├── docs/           PRD, architecture, engineering notes, demo accounts
└── archive/        frozen pre-monorepo sources (tham chiếu lịch sử)
```

**Nguyên tắc nghiệp vụ bất biến:** backend là source of truth cho giá/tồn kho/trạng thái; tiền lưu integer VND (BigInt), không bao giờ float; đơn hàng snapshot giá tại thời điểm xác nhận; idempotency chống double-submit/double-webhook; transaction DB ngắn, không chờ gateway bên trong.

## Chạy local

```bash
docker compose up -d db redis          # PostgreSQL :5434 + Redis
pnpm install
# Lần đầu: tạo env từ file mẫu. `-n` để KHÔNG ghi đè .env đang dùng.
cp -n apps/api/.env.example apps/api/.env
cp -n apps/web/.env.example apps/web/.env.local
pnpm prisma:generate                    # Prisma client (typecheck/build/test cũng tự chạy)
pnpm --filter @autonova/api exec prisma migrate deploy
pnpm db:seed                           # seed idempotent, corpus demo đầy đủ
pnpm dev                               # API :4000 + web :3000 (+ worker)
```

Gates (giống hệt CI): `pnpm lint` · `pnpm typecheck` · `pnpm test` · `pnpm build`

Production-like stack đầy đủ một lệnh (db, redis, migrate, api, worker, web, db-backup).
Compose **trượt ngay** nếu thiếu secret, nên phải có env file trước:

```bash
cp -n .env.prod.example .env.prod       # điền secret thật, không commit
docker compose -p autonova-prod -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

## Chất lượng & vận hành

- **CI:** gitleaks quét secret theo commit range, typecheck strict (kể cả seed.ts), 1.600+ unit tests, build + 15 live e2e journeys (bao gồm browser E2E bằng Chrome/playwright-core: 54 kiểm tra cho admin login, test-drive lifecycle UI, audit filter, toàn bộ route admin/seller, storefront công khai, `/finance` + `/on-road` và mobile home) — concurrency cancel-in-progress, timeout 20 phút (quality) / 40 phút (e2e)
- **Docker:** multi-stage pruned images (api 685 MB / web 479 MB / worker 631 MB), layer caching (rebuild sau đổi source ~95 s), context 82 MB nhờ exclude `**/node_modules`, non-root runtime, healthcheck cho api/web (worker cố ý không probe — xem `apps/worker/Dockerfile`)
- **Deploy:** push `main` → Render (API, Docker) + Vercel (storefront) tự động; release → workflow publish images lên ghcr.io
- **Dữ liệu demo production:** 420 đơn · 709 thanh toán · 1.387 payment events · 55 hoàn tiền · 194 users · 209 reviews · 244 lái thử · 21 trang knowledge

## Tài liệu

| File | Nội dung |
|---|---|
| [`docs/prd.md`](docs/prd.md) | Product requirements — actors, scope, business rules |
| [`docs/architecture.md`](docs/architecture.md) | Kiến trúc chi tiết — modules, luồng dữ liệu, contracts |
| [`docs/engineering.md`](docs/engineering.md) | Hướng dẫn dev — commands, invariants, do-nots |
| [`docs/demo-accounts.md`](docs/demo-accounts.md) | Tài khoản/mật khẩu demo mọi vai trò + kịch bản demo |
