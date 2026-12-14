# PRD — Lạc Việt EV (C001)

## Sản phẩm

Nền tảng thương mại điện tử O2O cho xe điện: nghiên cứu → cấu hình → dự toán lăn bánh/trả góp → báo giá → lái thử tại showroom → đặt cọc → thanh toán → phân bổ xe → giao xe. Bao trọn ba bề mặt: storefront công khai cho người mua, cổng `/seller` cho nhân viên/quản lý đại lý, trung tâm `/admin` cho quản trị viên — cùng một backend làm source of truth.

## Actors

| Vai trò | Bề mặt | Phạm vi |
|---|---|---|
| Customer | storefront + `/me` | đơn của mình, trade-in, referral, reviews, thông báo |
| SELLER | `/seller` | dealer-scoped: chỉ đơn/kho/payout/lái thử của đại lý mình |
| DEALER_MANAGER | `/admin` (ghim đại lý) | như seller cộng thêm sellers, refund queue, slots — pinned `User.dealerId`, fail-closed khi unbound |
| ADMIN | `/admin` platform-wide | mọi số liệu, feature flags, finance insights, audit |

## Scope đã hiện thực

**Catalog & storefront** — 12 mẫu xe (PUBLISHED/ARCHIVED), trims với giá/tầm/công suất, màu ngoại thất, 6 model 3D GLB tương tác đổi màu trực tiếp, showroom VR 360° nhúng theo đại lý, SEO đầy đủ (JSON-LD, sitemap, OG image), accessories aggregate theo trim, compare tới 3 xe, đề xuất xe bằng ngôn ngữ tự nhiên (nhập tay hoặc giọng nói vi-VN trên `/recommend`), phim giới thiệu ngắn (poster riêng, dialog trong header, nút phát/tạm dừng và tắt tiếng trên trang chủ, tôn trọng reduced-motion, `VideoObject` JSON-LD chỉ ở trang chủ).

**Commerce** — configurator (trim/màu/pin/phụ kiện/bảo hiểm), báo giá snapshot, đặt cọc 10% số net, coupon (basis points + cap), trade-in credit (atomic consumption), referral attribution, mock payments demo + webhook HMAC-SHA256 dùng chung (`POST /webhooks/payments/mock`, header `x-signature`); nhãn provider vnpay/vietqr trong dữ liệu demo chỉ là lịch sử mô phỏng, chưa tích hợp SDK/ký riêng của VNPAY/VietQR, refunds có approve/reject, inventory reservation có expiry release.

**Dịch vụ hậu mãi** — đặt lịch bảo dưỡng theo slot, đăng ký lái thử, cứu hộ/showroom locator với lọc tỉnh thành.

**Marketing** — campaigns UTM-attributed (conversion ghi trong order transaction), coupons, banners có tracking, newsletter, funnel events batch-collapsed.

**Settlement** — commission rules phân tầng (dealer+category → global ALL), accrual khi cọc thành công, reversal idempotent khi hủy, payout PENDING→APPROVED→PAID re-validate balance từng bước.

**AI/RAG** — retrieval nội bộ (không vector store ngoài): hashed n-gram embeddings 384-dim, hybrid cosine+IDF, per-document chunk cap, confidence threshold fail-closed về rule-based. Nguồn tri thức: CMS published revisions (re-index ngay khi publish qua lifecycle events), catalog fact sheets, builtin support facts. Ba bề mặt: chatbot storefront (flag `RAG_CHAT_ENABLED`), admin assistant với business snapshot 30 ngày (`RAG_ADMIN_ASSISTANT_ENABLED`), role consults buyer owner-scoped/seller dealer-scoped (`RAG_ROLE_CONSULT_ENABLED`). Mọi reply kèm citations, mọi consult audited. Generation: DeepSeek primary → LongCat fallback → deterministic extractive khi không có key.

**Trade-in** — khách gửi yêu cầu định giá xe cũ (upload ảnh direct-to-Blob), staff review và offer credit áp dụng server-side vào tổng đơn.

## Key rules (bất biến)

- Backend là source of truth cho giá, tồn kho, trạng thái đơn. Frontend không bao giờ quyết định số tiền.
- Tiền lưu integer VND (BigInt), serialize string — không bao giờ float.
- Order snapshot giá+config tại xác nhận; quote hết hạn phải re-price; order không bao giờ re-price.
- Idempotency chống double-submit/double-webhook (idempotency keys, unique provider event ids — một event chỉ ghi nhận đúng một lần).
- Transaction DB ngắn; không chờ payment gateway trong transaction.
- Dealer scope fail-closed: unbound manager/seller resolve về dealer không tồn tại thay vì lộ dữ liệu.
- Chat/RAG fail-closed: lỗi retrieval hay flag không được phép 500 chatbot; flag OFF giữ nguyên rule-based replies byte-identical.

## Out of scope

Dự báo thị trường/giá, hợp đồng điện tử, mobile app native, thanh toán trả thường xuyên (recurring).
