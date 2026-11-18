# VinFast.web 🚗⚡

Nền tảng thương mại điện tử xe điện VinFast với giao diện Luxury Automotive chuẩn **OneWeb** kết hợp **Backend NestJS + Prisma ORM + PostgreSQL** và **Trợ lý AI tư vấn xe điện (OpenAI ChatGPT / Fallback Engine)**.

---

## Cấu trúc dự án:
- `client/` : Giao diện Frontend React 19 + TypeScript + Vite + Tailwind CSS + Framer Motion (chạy tại `http://localhost:3000`).
- `server/` : Backend API NestJS + Prisma ORM + PostgreSQL + VNPay Sandbox + OpenAI AI Chatbot (chạy tại `http://localhost:5000/api/v1`, Swagger UI tại `http://localhost:5000/api/docs`).

---

## 🤖 Trợ lý ảo AI VinFast (AI Chatbot - VinFast EV Genius)

Hệ thống tích hợp trợ lý AI thông minh tư vấn xe điện 24/7:
- **Tư vấn toàn diện:** Dải sản phẩm ô tô điện (VF 3, VF 5 Plus, VF 6, VF 7, VF 8, VF 9) & xe máy điện (Evo 200, Feliz S, Klara S, Vento S, Theon S).
- **Chính sách Pin & Trạm sạc:** So sánh thuê pin vs mua pin, bảo hành pin/xe 7-10 năm, mạng lưới trạm sạc V-GREEN phủ sóng 63 tỉnh thành.
- **Tài chính & Ưu đãi:** Miễn 100% lệ phí trước bạ, chiến dịch "Mãnh liệt Tinh thần Việt Nam", dự toán chi phí lăn bánh & trả góp.
- **Tương tác trực tiếp:** Đăng ký lái thử miễn phí, đặt cọc giữ xe trực tuyến qua VNPay, câu hỏi gợi ý thông minh (Prompt Suggestions).

---

## ⚙️ Cấu hình OpenAI API & Chế độ Mock / Fallback

Hệ thống hỗ trợ 2 chế độ vận hành linh hoạt thông qua file cấu hình `server/.env`:

### 1. Chế độ ChatGPT Trực tiếp (Live OpenAI)
Điền API Key của OpenAI vào file `server/.env`:
```env
OPENAI_API_KEY="sk-proj-your-actual-openai-api-key"
OPENAI_MODEL="gpt-4o-mini"
OPENAI_BASE_URL="https://api.openai.com/v1"
CHAT_MOCK_MODE=false
```
> **Bảo mật:** API Key được lưu trữ và đọc an toàn từ biến môi trường phía server, không bao giờ lộ ra client bundle hoặc đẩy lên repository.

### 2. Chế độ Mô phỏng Chuyên gia Nội bộ (Demo / Fallback Mode)
Khi không có API key hoặc muốn chạy demo ngoại tuyến hoàn toàn miễn phí, chỉ cần để trống `OPENAI_API_KEY` hoặc đặt `CHAT_MOCK_MODE=true`:
```env
OPENAI_API_KEY=""
CHAT_MOCK_MODE=true
```
Hệ thống tích hợp sẵn kho tri thức tư vấn xe điện VinFast chuyên sâu (VF 3, VF 5, VF 6, VF 7, VF 8, VF 9, pin LFP, trạm sạc V-GREEN, bảo hành, lái thử và đặt cọc), phản hồi tức thì với cấu trúc chuẩn mà không bao giờ bị lỗi kết nối hay gián đoạn.

> **Cơ chế Fallback thông minh:** Khi đã cấu hình `OPENAI_API_KEY`, nếu xảy ra sự cố mạng, timeout hoặc lỗi phía OpenAI, backend tự động chuyển sang bộ tư vấn fallback nội bộ để yêu cầu của người dùng luôn thành công (HTTP 200).

---

## 🧪 Hướng dẫn chạy Automated Tests (Kiểm thử tự động)

Bộ kiểm thử tự động toàn diện kiểm tra tính hợp lệ dữ liệu đầu vào (ValidationPipe), định dạng hợp đồng phản hồi (Response Contract), các kịch bản tư vấn kiến thức xe điện và cơ chế xử lý lỗi/fallback:

```bash
cd server
npm test
# hoặc
npm run test:chat
```

### Các kịch bản được kiểm thử (22 test cases toàn diện):
1. **Kiểm tra trạng thái cấu hình:** Endpoint `GET /api/v1/chat/status` trả về thông tin nhà cung cấp và model.
2. **Xác thực dữ liệu đầu vào (Input Validation & DoS Prevention):**
   - Từ chối body rỗng (`{}`) với mã lỗi HTTP 400 Bad Request.
   - Từ chối tin nhắn chỉ chứa khoảng trắng (`"   "`) với mã lỗi HTTP 400 Bad Request.
   - Từ chối tin nhắn vượt quá giới hạn độ dài cho phép (2000 ký tự) với HTTP 400.
   - Từ chối mảng lịch sử trò chuyện `history` vượt quá 30 tin nhắn với HTTP 400.
   - Từ chối `vehicleSlug` vượt quá 100 ký tự hoặc chứa ký tự đặc biệt nguy hiểm (ngừa Prompt Injection / XSS) với HTTP 400.
   - Từ chối tin nhắn trong `history` có vai trò (role) không hợp lệ với HTTP 400.
3. **Hợp đồng phản hồi (Contract Verification):** `POST /api/v1/chat` trả về HTTP 200 cùng các trường bắt buộc: `reply`, `source`, `model`, `suggestedQuestions`, `timestamp`.
4. **Kiến thức chuyên gia xe điện toàn diện:** Kiểm thử truy vấn chuyên sâu về VF 3, VF 7 thể thao AWD, VF e34, EC Van Cargo (tải 900 kg, 2600L), Lux EV Sedan (520 km, Pininfarina), Limo 7 MPV (khoang thương gia 7 chỗ), chính sách pin & trạm sạc V-GREEN, đặt cọc và lái thử.
5. **Cơ chế Error Handling & Fallback:** Giả lập lỗi kết nối/key không hợp lệ để chứng minh hệ thống fallback an toàn không gây sập ứng dụng, tự động chuyển sang mock engine.

---

## 🚀 Khởi chạy ứng dụng

### 1. Build kiểm tra toàn bộ Client & Server:
```bash
# Kiểm tra build Server
cd server
npm run build

# Kiểm tra build Client
cd ../client
npm run build
```

### 2. Khởi chạy môi trường Development:
1. **Backend:** Chạy [server/start-dev.bat](server/start-dev.bat) (hoặc `cd server && npm run dev`).
   - Server: `http://localhost:5000/api/v1`
   - Tài liệu tương tác Swagger API: `http://localhost:5000/api/docs`
2. **Frontend:** Chạy [client/start-client.bat](client/start-client.bat) (hoặc `cd client && npm run dev`).
   - Client: `http://localhost:3000`

---

## 📱 Trải nghiệm tính năng AI trên giao diện

1. **Từ thanh Menu chính (Navbar):** Nhấn nút **"AI Tư vấn"** với biểu tượng ngôi sao để mở nhanh hộp thoại chat thông minh.
2. **Từ Concierge góc phải màn hình:**
   - Nhấn trực tiếp vào nút tròn biểu tượng chữ V hoặc chọn mục **"Trợ lý AI VinFast (AI 24/7)"** trong menu hỗ trợ.
3. **Từ trang Chi tiết xe (/vehicles/:slug):**
   - Nhấn nút **"Hỏi AI tư vấn về [Tên xe]"** để chat trực tiếp với ngữ cảnh về dòng xe đang xem.
4. **Tính năng trong cửa sổ chat:**
   - Các câu hỏi gợi ý nhanh (Gợi ý câu hỏi thường gặp).
   - Hiệu ứng gõ phản hồi (Typing indicator) mượt mà.
   - Định dạng văn bản danh sách, thông số kỹ thuật rõ ràng.
   - Phím tắt Enter để gửi câu hỏi, Shift+Enter để xuống dòng.
   - Nút hành động nhanh: Đặt lịch lái thử, Tìm trạm sạc V-GREEN, Khám phá bảng giá xe.
   - Thông báo lỗi mạng rõ ràng kèm nút "Thử lại" (Retry).
