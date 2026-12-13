import { Injectable, Logger } from '@nestjs/common';
import { ChatMessageDto, ChatRequestDto, ChatRole } from './dto/chat-request.dto';
import { ChatResponseDto, ChatStatusDto } from './dto/chat-response.dto';

interface MockTopic {
  keywords: string[];
  reply: string;
  suggestedQuestions: string[];
}

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);

  private readonly mockKnowledgeBase: MockTopic[] = [
    {
      keywords: ['vf3', 'vf 3', 'mini', 'xe nhỏ', '240', '322'],
      reply: `🚗 **VinFast VF 3 - Mẫu xe điện đô thị quốc dân:**
• **Giá niêm yết:** 240.000.000 VNĐ (thuê pin) | 322.000.000 VNĐ (kèm pin).
• **Quãng đường di chuyển:** Lên tới ~215 km cho mỗi lần sạc đầy (chuẩn NEDC).
• **Khả năng sạc nhanh:** Nạp 10% - 70% pin chỉ trong 36 phút tại trạm sạc nhanh.
• **Trang bị nổi bật:** Màn hình cảm ứng 10 inch, khoảng sáng gầm 191 mm vượt địa hình phố ngập lội ấn tượng, thiết kế hình khối cá tính với 9 tùy chọn màu sắc thời thượng.
• **Chi phí vận hành:** Chỉ khoảng 300 - 400 VNĐ/km, tiết kiệm gấp 3-4 lần xe xăng cùng phân khúc.

Quý khách có thể nhấn **"Lái thử"** hoặc chọn **"Đặt cọc"** để nhận xe sớm nhất!`,
      suggestedQuestions: [
        'VF 3 có những tùy chọn màu sắc nào?',
        'Chính sách thuê pin VF 3 tính phí thế nào?',
        'VF 3 sạc tại nhà mất bao lâu?',
      ],
    },
    {
      keywords: ['vf7', 'vf 7', 'c-suv', 'thể thao', 'phi thuyền', 'awd'],
      reply: `⚡ **VinFast VF 7 - Tuyệt tác SUV điện phân khúc C cá tính:**
• **Thiết kế:** Chắp bút bởi studio danh tiếng Torino Design (Ý) với triết lý "Vũ trụ phi đối xứng", dải LED cánh chim cánh én độc bản.
• **Phiên bản & Hiệu năng:**
  - VF 7 Base: Động cơ đơn FWD 174 mã lực, pin 59.6 kWh, tầm hoạt động ~375 km.
  - VF 7 Plus: Động cơ kép AWD 349 mã lực, mô-men xoắn cực đại 500 Nm, tăng tốc 0-100 km/h chỉ 5.8s, pin 75.3 kWh đi được ~431 - 496 km/lần sạc.
• **Giá bán tham khảo:** Từ 850.000.000 VNĐ (Base) đến 999.000.000 VNĐ (Plus thuê pin).
• **Trang bị cao cấp:** Màn hình cảm ứng 12.9 inch hướng về người lái, trần kính toàn cảnh panorama, hệ thống an toàn ADAS cấp độ 2 tiên tiến.`,
      suggestedQuestions: [
        'So sánh VF 7 và VF 8 nên chọn xe nào?',
        'VF 7 Plus tăng tốc 0-100 km/h mất bao lâu?',
        'Thời gian bảo hành của VinFast VF 7 là bao lâu?',
      ],
    },
    {
      keywords: ['vf6', 'vf 6', 'b-suv', 'gia đình trẻ'],
      reply: `🌟 **VinFast VF 6 - B-SUV thuần điện dành cho gia đình hiện đại:**
• **Giá bán tham khảo:** Từ 675.000.000 VNĐ (Base) đến 765.000.000 VNĐ (Plus thuê pin).
• **Động cơ & Hiệu năng:** Công suất tối đa 201 mã lực, mô-men xoắn 310 Nm (bản Plus), lái cực bốc và êm ái.
• **Tầm hoạt động:** Khoảng 381 - 399 km/lần sạc (chuẩn WLTP) với khối pin LFP 59.6 kWh an toàn vượt trội.
• **Không gian nội thất:** Trục cơ sở dài 2.730 mm mang lại hàng ghế sau rộng rãi bậc nhất phân khúc B.`,
      suggestedQuestions: [
        'VF 6 có trang bị gói hỗ trợ lái ADAS không?',
        'Chi phí bảo dưỡng VF 6 so với xe xăng hạng B?',
        'Tôi muốn đăng ký lái thử VF 6 tại showroom gần nhất',
      ],
    },
    {
      keywords: ['vf8', 'vf 8', 'vf9', 'vf 9', 'd-suv', 'e-suv', 'cao cấp', 'hạng sang', 'adas'],
      reply: `👑 **VinFast VF 8 & VF 9 - Bộ đôi SUV điện đẳng cấp toàn cầu:**
• **VinFast VF 8 (D-SUV 5 chỗ):**
  - Công suất 402 mã lực (AWD), tăng tốc 0-100 km/h trong 5.5 giây.
  - Quãng đường ~471 km/lần sạc. Đạt chứng nhận an toàn 5 sao ASEAN NCAP & NHTSA.
  - Giá từ 1.079.000.000 VNĐ.
• **VinFast VF 9 (E-SUV 7 chỗ Full-size Hạng Sang):**
  - Chiều dài hơn 5.1m, trục cơ sở 3.150 mm, ghế cơ trưởng Captain Seat tích hợp massage/sưởi/làm mát.
  - Tầm hoạt động vượt trội lên tới ~626 km/lần sạc (chuẩn WLTP).
  - Trang bị trợ lý ảo tương tác bằng giọng nói tiếng Việt đa vùng miền cùng gói ADAS Level 2 toàn diện.
  - Giá từ 1.589.000.000 VNĐ.`,
      suggestedQuestions: [
        'VF 9 có phiên bản 6 chỗ ghế cơ trưởng không?',
        'Tính năng tự hành ADAS trên VF 8 gồm những gì?',
        'Chính sách bảo hành 10 năm của VinFast dành cho xe nào?',
      ],
    },
    {
      keywords: ['vf5', 'vf 5', 'a-suv', 'đô thị', 'phố', '468'],
      reply: `⚡ **VinFast VF 5 Plus - Lựa chọn số 1 di chuyển thông minh trong phố:**
• **Giá bán:** 468.000.000 VNĐ (thuê pin) | 548.000.000 VNĐ (kèm pin).
• **Tầm di chuyển:** ~326 km/lần sạc (chuẩn NEDC).
• **Vận hành:** Động cơ 134 mã lực, mô-men xoắn 135 Nm giúp tăng tốc mượt mà, phản hồi chân ga tức thì.
• **Ưu thế đặc quyền:** Miễn 100% lệ phí trước bạ, chi phí sử dụng năng lượng siêu tiết kiệm chỉ ~400 VNĐ/km.`,
      suggestedQuestions: [
        'VF 5 Plus sạc nhanh bao lâu thì đầy?',
        'Thủ tục mua trả góp VF 5 Plus cần những gì?',
        'Chi phí lăn bánh VF 5 Plus tại Hà Nội và TP.HCM?',
      ],
    },
    {
      keywords: ['ec-van', 'ec van', 'cargo', 'xe van', 'xe tải', 'chở hàng', '245', '295'],
      reply: `🚛 **VinFast EC Van Cargo - Xe tải Van điện đô thị thông minh:**
• **Giá bán niêm yết:** Từ 245.000.000 VNĐ (thuê pin) đến 295.000.000 VNĐ (kèm pin LFP).
• **Khả năng chuyên chở vượt trội:** Khối lượng thực tải lên đến **900 kg**, thể tích khoang chứa hàng **2.600 lít**.
• **Thiết kế tối ưu vận chuyển:** Cabin kép 2 chỗ ngồi, cửa trượt lùa 2 bên tiện lợi bốc dỡ hàng hóa trong ngõ nhỏ nội đô.
• **Tầm hoạt động & Sạc nhanh:** Tầm di chuyển 220 - 240 km/lần sạc; sạc nhanh DC 10% - 70% chỉ trong 42 phút.
• **Hiệu quả kinh tế:** Tiết kiệm hơn 70% chi phí nhiên liệu so với xe tải xăng/dầu truyền thống, lưu thông thuận tiện 24/7 không lo cấm tải giờ cao điểm.`,
      suggestedQuestions: [
        'EC Van Cargo sạc đầy pin chạy được bao nhiêu km?',
        'Chính sách thuê pin dành cho xe tải EC Van?',
        'EC Van có được lưu thông giờ cao điểm không?',
      ],
    },
    {
      keywords: ['lux-sedan', 'lux sedan', 'sedan', 'lux ev', 'pininfarina', '589'],
      reply: `💎 **VinFast Lux EV Sedan - Đỉnh cao phong cách Sedan thuần điện:**
• **Giá bán niêm yết:** Từ 589.000.000 VNĐ (thuê pin) đến 669.000.000 VNĐ (kèm pin).
• **Thiết kế khí động học:** Chắp bút bởi studio thiết kế lừng danh nước Ý **Pininfarina**, hệ số cản gió cực thấp mang lại vẻ đẹp thanh lịch và cuốn hút.
• **Hiệu năng & Tầm hoạt động:** Động cơ 228 mã lực, tăng tốc 0-100 km/h trong 6.8 giây, tầm di chuyển lên tới **520 km/lần sạc** với khối pin 82 kWh.
• **Tiện nghi sang trọng:** Ghế da cao cấp chỉnh điện 12 hướng, màn hình giải trí trung tâm 15.6 inch, hệ thống âm thanh vòm sống động.`,
      suggestedQuestions: [
        'Lux EV Sedan đi được bao nhiêu km một lần sạc?',
        'Nội thất Lux EV Sedan có những trang bị tiện nghi gì?',
        'Tôi muốn đăng ký lái thử VinFast Lux EV Sedan',
      ],
    },
    {
      keywords: ['limo-7', 'limo 7', 'mpv', 'limo', '7 chỗ', 'thương gia', '695'],
      reply: `🚐 **VinFast Limo 7 MPV - Khoang thương gia điện 7 chỗ đích thực:**
• **Giá bán niêm yết:** Từ 695.000.000 VNĐ (thuê pin) đến 785.000.000 VNĐ (kèm pin).
• **Không gian rộng rãi:** Chiều dài tổng thể 4.9m, cấu hình 7 chỗ ngồi thực thụ (2+2+3) với hàng ghế giữa phong cách thương gia Captain Seat ngả 160 độ.
• **Tầm di chuyển:** Đạt **450 km/lần sạc**, sạc nhanh DC 10% - 70% trong 30 phút, tối ưu cho gia đình đông thành viên và dịch vụ đưa đón cao cấp.
• **An toàn toàn diện:** 8 túi khí quanh xe, camera 360 độ siêu nét và hệ thống giám sát điểm mù chủ động.`,
      suggestedQuestions: [
        'Limo 7 MPV hàng ghế sau có gập phẳng được không?',
        'Chi phí sạc điện cho một chuyến đi 400 km của Limo 7?',
        'Thời gian giao xe VinFast Limo 7 là bao lâu?',
      ],
    },
    {
      keywords: ['vfe34', 'vf e34', 'e34', '710'],
      reply: `⚡ **VinFast VF e34 - Mẫu C-SUV điện tiên phong thông minh:**
• **Giá niêm yết:** Từ 710.000.000 VNĐ (thuê pin) đến 830.000.000 VNĐ (kèm pin).
• **Tầm di chuyển:** ~318.6 km/lần sạc (chuẩn NEDC).
• **Công nghệ thông minh:** Trợ lý ảo tương tác giọng nói tiếng Việt ViVi điều khiển điều hòa, giải trí và dẫn đường thông minh.
• **Bảo hành:** 10 năm hoặc 200.000 km, dịch vụ cứu hộ pin 24/7 toàn quốc.`,
      suggestedQuestions: [
        'Trợ lý ảo ViVi trên VF e34 điều khiển được những tính năng gì?',
        'Chính sách thuê pin VF e34 hiện nay?',
        'Thời gian sạc nhanh VF e34 tại trạm sạc V-GREEN?',
      ],
    },
    {
      keywords: ['xe máy', 'xe máy điện', 'evo', 'feliz', 'klara', 'vento', 'theon'],
      reply: `🛵 **Hệ sinh thái Xe máy điện VinFast thông minh & bền bỉ:**
• **Evo 200 / Evo 200 Lite:** Quãng đường kỷ lục lên đến **203 km/lần sạc**, vận tốc tối đa 70 km/h (Evo Lite giới hạn 49 km/h cho học sinh không cần bằng lái), giá chỉ từ 18.000.000 VNĐ.
• **Feliz S:** Xe tay ga thanh lịch, cốp rộng 25L, quãng đường 198 km/lần sạc.
• **Klara S:** Đậm phong cách Ý quý phái, đèn pha LED kim cương, chống nước chuẩn IP67 lội nước sâu 0.5m trong 30 phút.
• **Vento S & Theon S:** Phân khúc cao cấp, động cơ đặt giữa công suất tới 7.100W, phanh ABS 2 kênh, vận tốc 99 km/h.`,
      suggestedQuestions: [
        'Học sinh cấp 3 đi xe điện VinFast nào không cần bằng lái?',
        'Xe máy điện VinFast có đi trời mưa ngập được không?',
        'Chi phí thuê pin xe máy điện VinFast bao nhiêu 1 tháng?',
      ],
    },
    {
      keywords: ['pin', 'thuê pin', 'mua pin', 'chai pin', 'bảo hành pin', 'lfp'],
      reply: `🔋 **Chính sách Pin & Thuê Pin tiên phong của VinFast:**
• **Chính sách Thuê pin linh hoạt:**
  - Giúp khách hàng giảm sâu giá mua xe ban đầu từ hàng trăm triệu đồng.
  - **Bảo hành trọn đời:** VinFast chịu mọi rủi ro về pin, cam kết **đổi mới pin hoàn toàn miễn phí** khi dung lượng khả dụng suy giảm dưới 70%.
• **Chính sách Mua đứt pin:** Khách hàng sở hữu trọn đời khối pin với thời hạn bảo hành chính hãng từ **7 đến 10 năm** hoặc 160.000 - 200.000 km.
• **Công nghệ pin LFP hiện đại:** Chống cháy nổ tuyệt đối, tuổi thọ chu kỳ nạp xả cao gấp 3-4 lần pin thông thường, thân thiện với môi trường.`,
      suggestedQuestions: [
        'Nên chọn mua xe kèm pin hay thuê pin?',
        'Khi pin xe điện VinFast bị chai dưới 70% thì xử lý thế nào?',
        'Bảng giá các gói thuê pin ô tô VinFast hiện nay?',
      ],
    },
    {
      keywords: ['trạm sạc', 'sạc', 'v-green', 'vgreen', 'ở đâu', 'cổng sạc', 'sạc nhanh', 'sạc tại nhà'],
      reply: `🔌 **Hệ sinh thái Trạm sạc V-GREEN rộng khắp Việt Nam:**
• **Mạng lưới trạm sạc lớn nhất:** Phủ sóng toàn diện 63/63 tỉnh thành, trên các tuyến cao tốc huyết mạch, quốc lộ, trung tâm thương mại Vincom, khu đô thị Vinhomes và bãi đỗ xe công cộng.
• **Đa dạng công suất:**
  - Sạc siêu nhanh DC từ 60 kW, 150 kW đến 250 kW (nạp 10% - 70% pin chỉ từ 20 - 30 phút).
  - Trụ sạc AC công cộng 7 kW - 11 kW cho nhu cầu gửi xe làm việc hoặc mua sắm.
• **Sạc tiện lợi tại nhà:** VinFast cung cấp bộ sạc di động kèm theo xe và hỗ trợ lắp đặt bộ sạc treo tường Home Charger 7.4 kW / 11 kW với chế độ ngắt thông minh an toàn.
• Quý khách có thể xem mục **"Showroom/Trạm sạc"** trên thanh menu để tìm trạm sạc gần nhất qua bản đồ định vị!`,
      suggestedQuestions: [
        'Tìm trạm sạc VinFast gần nhất ở đâu?',
        'Giá điện sạc tại trạm V-GREEN là bao nhiêu?',
        'Lắp trụ sạc ô tô tại nhà cần chuẩn bị nguồn điện gì?',
      ],
    },
    {
      keywords: ['giá', 'lăn bánh', 'chi phí', 'ưu đãi', 'khuyến mại', 'trước bạ', 'mãnh liệt tinh thần'],
      reply: `💰 **Chính sách Giá lăn bánh & Ưu đãi đặc quyền của VinFast:**
• **Miễn 100% Lệ phí trước bạ:** Xe ô tô điện được Nhà nước miễn 100% lệ phí trước bạ, giúp quý khách tiết kiệm ngay từ 50 - 200 triệu VNĐ so với xe xăng cùng tầm giá.
• **Chương trình "Mãnh liệt Tinh thần Việt Nam":**
  - Hỗ trợ vay ngân hàng trả góp lên tới 70% - 80% giá trị xe trong thời hạn đến 8 năm.
  - Lãi suất cố định ưu đãi vượt trội trong những năm đầu.
• **Đặc quyền VinClub:** Tích điểm nâng hạng, miễn phí đỗ xe tại các địa điểm thuộc tập đoàn Vingroup (Vincom, Vinhomes, Vinmec...).
• **Chi phí vận hành siêu rẻ:** Tiết kiệm hơn 60% chi phí nhiên liệu và bảo dưỡng so với xe động cơ đốt trong.`,
      suggestedQuestions: [
        'Vay mua xe VinFast trả góp hàng tháng trả bao nhiêu?',
        'Cách tính giá lăn bánh xe điện VinFast chính xác?',
        'Chương trình ưu đãi hiện hành áp dụng cho mẫu xe nào?',
      ],
    },
    {
      keywords: ['lái thử', 'đặt lịch', 'trải nghiệm', 'showroom', 'thử xe'],
      reply: `🏎️ **Đăng ký Lái thử xe điện VinFast hoàn toàn Miễn Phí:**
• Quý khách có thể trải nghiệm cảm giác lái êm ái, bứt tốc tức thì và tính năng trợ lái ADAS thông minh của tất cả các dòng xe: VF 3, VF 5, VF 6, VF 7, VF 8, VF 9.
• **Hình thức linh hoạt:**
  1. Trải nghiệm trực tiếp tại hơn 150 Showroom VinFast trên toàn quốc.
  2. Hỗ trợ lái thử tận nhà hoặc cơ quan theo lịch hẹn thuận tiện của quý khách.
• **Cách đăng ký nhanh:** Nhấp vào nút **"Lái thử"** trên thanh điều hướng hoặc ở góc màn hình, điền thông tin và chuyên viên tư vấn VinFast sẽ liên hệ xác nhận trong vòng 15 phút!`,
      suggestedQuestions: [
        'Tôi cần chuẩn bị giấy tờ gì khi đăng ký lái thử xe?',
        'Lái thử xe VinFast có mất phí không?',
        'Showroom VinFast nào có sẵn xe VF 7 để lái thử?',
      ],
    },
    {
      keywords: ['đặt cọc', 'mua xe', 'thanh toán', 'vnpay', 'hợp đồng', 'tiền cọc'],
      reply: `📑 **Quy trình Đặt cọc xe trực tuyến tiện lợi & minh bạch:**
• Quý khách có thể đặt cọc giữ xe trực tiếp ngay trên website VinFast.web:
  - Mức đặt cọc: Chỉ từ **10.000.000 VNĐ** (với VF 3, VF 5) đến **50.000.000 VNĐ** (với các dòng cao cấp).
  - Cổng thanh toán: Hỗ trợ thanh toán bảo mật tức thì qua cổng VNPay Sandbox (thẻ ATM nội địa, thẻ quốc tế Visa/Mastercard hoặc quét mã QR VNPAY-QR).
  - Sau khi đặt cọc thành công, hệ thống tự động sinh mã đơn hàng chuẩn (VD: VF-YYYYMMDD-XXXX) và gửi thông tin xác nhận.
  - Quý khách có thể theo dõi tiến độ đơn hàng tại mục **"Tra cứu đơn hàng"** bất kỳ lúc nào!`,
      suggestedQuestions: [
        'Mức tiền đặt cọc xe VinFast là bao nhiêu?',
        'Tôi có thể đổi màu xe hoặc phiên bản sau khi đã đặt cọc không?',
        'Thời gian giao xe dự kiến sau khi đặt cọc là bao lâu?',
      ],
    },
    {
      keywords: ['bảo hành', 'bảo dưỡng', 'cứu hộ', 'dịch vụ', 'sửa chữa'],
      reply: `🛡️ **Chính sách Bảo hành & Dịch vụ Hậu mãi số 1 thị trường:**
• **Thời hạn bảo hành kỷ lục:** Lên tới **7 - 10 năm** hoặc 160.000 - 200.000 km (tùy dòng xe), đứng đầu toàn ngành ô tô tại Việt Nam.
• **Cứu hộ 24/7 Miễn phí:** Dịch vụ cứu hộ pin và cứu hộ giao thông 24/7 trên toàn quốc trong suốt thời gian bảo hành.
• **Dịch vụ Mobile Service:** Xe sửa chữa lưu động VinFast đến tận nơi phục vụ bảo dưỡng định kỳ và xử lý kỹ thuật cho khách hàng.
• **Xưởng dịch vụ chính hãng:** Hệ thống xưởng dịch vụ rộng khắp với phụ tùng sẵn sàng và giá niêm yết minh bạch.`,
      suggestedQuestions: [
        'Xe điện VinFast bảo dưỡng định kỳ mỗi bao nhiêu km?',
        'Số điện thoại tổng đài cứu hộ khẩn cấp của VinFast?',
        'Chi phí bảo dưỡng định kỳ xe điện có đắt không?',
      ],
    },
  ];

  isConfigured(): boolean {
    const rawKey = process.env.OPENAI_API_KEY?.trim();
    const isMockKey = !rawKey || rawKey === 'mock' || rawKey === 'dummy' || rawKey === 'placeholder';
    const mockModeVal = (process.env.CHAT_MOCK_MODE || '').toLowerCase().trim();
    const isMockForced = ['true', '1', 'yes'].includes(mockModeVal);
    return Boolean(rawKey && !isMockKey && !isMockForced);
  }

  getStatus(): ChatStatusDto {
    const configured = this.isConfigured();
    const model = process.env.OPENAI_MODEL || (configured ? 'gpt-4o-mini' : 'mock-consultant-v1');
    return {
      configured,
      provider: configured ? 'openai' : 'mock',
      model,
    };
  }

  async sendMessage(dto: ChatRequestDto): Promise<ChatResponseDto> {
    const userMessage = dto.message.trim();

    // Nếu không cấu hình API Key hoặc ở chế độ mock thì phục vụ bằng bộ tư vấn mô phỏng nội bộ
    if (!this.isConfigured()) {
      return this.generateMockResponse(userMessage, dto.vehicleSlug);
    }

    // Nếu đã cấu hình API Key, gọi đến OpenAI Chat Completions API
    try {
      return await this.callOpenAiChat(userMessage, dto.history, dto.vehicleSlug);
    } catch (err: any) {
      this.logger.warn(
        `OpenAI API call failed: ${err?.message || err}. Gracefully falling back to structured VinFast EV consultant engine.`,
      );
      // Fallback an toàn không bao giờ để crash hoặc trả 500 lỗi cho người dùng
      return this.generateMockResponse(userMessage, dto.vehicleSlug);
    }
  }

  private async callOpenAiChat(
    userMessage: string,
    history?: ChatMessageDto[],
    vehicleSlug?: string,
  ): Promise<ChatResponseDto> {
    const apiKey = process.env.OPENAI_API_KEY?.trim();
    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const rawBaseUrl = (process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1').trim().replace(/\/+$/, '');
    const baseUrl = rawBaseUrl.endsWith('/v1') ? rawBaseUrl : `${rawBaseUrl}/v1`;

    const systemPrompt = `Bạn là VinFast EV Genius - Chuyên viên tư vấn xe điện thông minh cao cấp của VinFast Việt Nam.
Nhiệm vụ của bạn là tư vấn tận tình, súc tích, chuyên nghiệp và chuẩn xác về toàn bộ hệ sinh thái xe điện VinFast:
- Các dòng ô tô điện: VF 3, VF 5 Plus, VF e34, VF 6, VF 7, VF 8, VF 9, Lux EV Sedan, Limo 7 MPV và EC Van Cargo.
- Các dòng xe máy điện: Evo 200 / Evo 200 Lite, Feliz S, Klara S, Vento S, Theon S.
- Chính sách pin & trạm sạc: Lựa chọn mua đứt hoặc thuê pin linh hoạt, bảo hành pin 7-10 năm (đổi pin miễn phí khi dưới 70%), mạng lưới trạm sạc V-GREEN 63 tỉnh thành.
- Ưu đãi & Giá bán: Miễn 100% lệ phí trước bạ ô tô điện theo chính sách Chính phủ, ưu đãi Mãnh liệt Tinh thần Việt Nam, hỗ trợ vay trả góp.
- Khuyến khích khách hàng đăng ký Lái thử miễn phí hoặc Đặt cọc trực tuyến an toàn qua website.
${vehicleSlug ? `Lưu ý ngữ cảnh: Khách hàng hiện đang xem mẫu xe có mã định danh: "${vehicleSlug}". Hãy ưu tiên thông tin liên quan đến mẫu xe này nếu phù hợp.` : ''}
Hãy định dạng câu trả lời rõ ràng, dùng gạch đầu dòng và in đậm các thông số mấu chốt để khách hàng dễ nắm bắt.`;

    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: systemPrompt },
    ];

    if (history && Array.isArray(history)) {
      const recentHistory = history.slice(-10);
      for (const item of recentHistory) {
        if (item.content && (item.role === ChatRole.USER || item.role === ChatRole.ASSISTANT)) {
          messages.push({
            role: item.role === ChatRole.USER ? 'user' : 'assistant',
            content: item.content,
          });
        }
      }
    }

    messages.push({ role: 'user', content: userMessage });

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.7,
          max_tokens: 1000,
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`OpenAI HTTP ${response.status}: ${errorText}`);
      }

      const data = await response.json();
      const reply =
        data.choices?.[0]?.message?.content?.trim() ||
        'Cảm ơn quý khách đã liên hệ. Chuyên viên tư vấn VinFast luôn sẵn sàng hỗ trợ!';

      const suggestedQuestions = this.extractSuggestedQuestions(userMessage, vehicleSlug);

      return {
        reply,
        source: 'openai',
        model,
        suggestedQuestions,
        timestamp: new Date().toISOString(),
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  private matchesKeyword(text: string, keyword: string): boolean {
    const cleanText = text.replace(/[-_]/g, ' ').toLowerCase();
    const cleanKw = keyword.replace(/[-_]/g, ' ').toLowerCase();
    if (cleanKw.length <= 4 && /^[a-z0-9\s]+$/i.test(cleanKw)) {
      const escaped = cleanKw.replace(/\s+/g, '\\s+');
      const regex = new RegExp('(^|[^a-zA-Z0-9_À-ỹ])' + escaped + '([^a-zA-Z0-9_À-ỹ]|$)', 'i');
      return regex.test(cleanText);
    }
    return cleanText.includes(cleanKw);
  }

  generateMockResponse(userMessage: string, vehicleSlug?: string): ChatResponseDto {
    const normalizedInput = `${userMessage} ${vehicleSlug || ''}`;

    // Tìm kiếm trong kho tri thức theo từ khóa
    const matched = this.mockKnowledgeBase.find((item) =>
      item.keywords.some((kw) => this.matchesKeyword(normalizedInput, kw)),
    );

    if (matched) {
      return {
        reply: matched.reply,
        source: 'mock',
        model: 'mock-consultant-v1',
        suggestedQuestions: matched.suggestedQuestions,
        timestamp: new Date().toISOString(),
      };
    }

    // Câu trả lời tổng quan nếu không khớp từ khóa cụ thể
    const defaultReply = `Chào mừng quý khách đến với **VinFast - Hệ sinh thái xe điện thông minh Việt Nam**! 🚗⚡

Tôi là **VinFast EV Genius**, trợ lý tư vấn trực tuyến 24/7. Tôi có thể hỗ trợ quý khách:
• **Tư vấn chọn xe:** So sánh thông số, tầm di chuyển & giá bán các dòng xe VF 3, VF 5, VF 6, VF 7, VF 8, VF 9 và xe máy điện Evo 200.
• **Chính sách Pin:** Giải thích chi tiết sự khác biệt giữa phương án thuê pin và mua kèm pin.
• **Hệ thống trạm sạc:** Hướng dẫn tìm kiếm trạm sạc V-GREEN gần nhất trên toàn quốc.
• **Ưu đãi & Trả góp:** Miễn 100% lệ phí trước bạ, chính sách vay mua xe lãi suất hấp dẫn.
• **Dịch vụ:** Hướng dẫn đăng ký lái thử miễn phí và đặt cọc xe trực tuyến nhanh chóng.

Quý khách đang quan tâm đến dòng xe hoặc dịch vụ nào của VinFast?`;

    const defaultSuggestedQuestions = [
      'Tư vấn mẫu xe VinFast giá dưới 500 triệu',
      'Chính sách thuê pin ô tô VinFast như thế nào?',
      'Làm thế nào để đăng ký lái thử xe miễn phí?',
      'Hệ thống trạm sạc V-GREEN có ở những đâu?',
    ];

    return {
      reply: defaultReply,
      source: 'mock',
      model: 'mock-consultant-v1',
      suggestedQuestions: defaultSuggestedQuestions,
      timestamp: new Date().toISOString(),
    };
  }

  private extractSuggestedQuestions(userMessage: string, vehicleSlug?: string): string[] {
    const text = `${userMessage} ${vehicleSlug || ''}`;
    const matched = this.mockKnowledgeBase.find((item) =>
      item.keywords.some((kw) => this.matchesKeyword(text, kw)),
    );
    if (matched) {
      return matched.suggestedQuestions;
    }
    return [
      'VinFast VF 3 giá lăn bánh bao nhiêu?',
      'Chính sách bảo hành xe điện VinFast?',
      'Đăng ký lái thử xe VinFast tại showroom gần nhất',
    ];
  }
}
