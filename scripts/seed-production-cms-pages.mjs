#!/usr/bin/env node
/**
 * One-off script: create the 13 new RAG knowledge CMS pages on production
 * via the admin API. Idempotent — skips pages that already exist.
 *
 * Usage: node scripts/seed-production-cms-pages.mjs
 * Requires: ADMIN_EMAIL and ADMIN_PASSWORD env vars (or defaults to demo creds).
 */

const API_BASE = process.env.API_URL ?? "https://lacviet-ev-api.onrender.com/api/v1";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@autonova.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "Admin123!";

const NEW_PAGES = [
  {
    slug: "so-sanh-dong-xe",
    title: "So sánh các dòng xe Lạc Việt EV",
    blocks: [
      {
        type: "hero",
        eyebrow: "Tư vấn chọn xe",
        title: "So sánh các dòng xe Lạc Việt EV",
        subtitle: "Sáu dòng xe điện, một nhu cầu phù hợp cho bạn",
        description: "Từ mini đô thị đến MPV 7 chỗ cao cấp — bảng so sánh tổng quan giúp bạn chọn đúng mẫu xe.",
        vehicleSlug: "lv-5-suv",
        image: "/assets/cars/hero-transparent/lv-5-suv.webp",
        primaryCta: { label: "Xem tất cả dòng xe", href: "/vehicles" },
      },
      {
        type: "rich-text",
        heading: "Tổng quan sáu dòng xe",
        text: "LV-Mini M4 là xe đô thị 4 chỗ nhỏ gọn, giá từ 240 triệu đồng (thuê pin) hoặc 322 triệu đồng (kèm pin), tầm di chuyển 235 km, phù hợp di chuyển nội thành và đỗ xe dễ dàng. LV-Urban C5 là sedan 5 chỗ thanh lịch, giá từ 468 triệu đồng (thuê pin) hoặc 548 triệu đồng (kèm pin), tầm di chuyển 410 km, phù hợp gia đình trẻ và đi làm hàng ngày. LV-5 SUV là SUV 5 chỗ đa dụng, giá từ 675 triệu đồng, tầm di chuyển 420 đến 440 km, phù hợp gia đình cần không gian rộng và đi xa cuối tuần.",
      },
      {
        type: "rich-text",
        heading: "Dòng cao cấp và thương mại",
        text: "LV-Sport GT là coupé thể thao 2 chỗ, giá từ 850 triệu đồng đến 999 triệu đồng, tầm di chuyển 480 đến 540 km, công suất lên đến 450 HP, dành cho khách hàng yêu thích cảm giác lái thể thao. LV-7 MPV là MPV 7 chỗ cao cấp, giá từ 1,566 tỷ đồng đến 2,114 tỷ đồng, tầm di chuyển 602 đến 626 km, phù hợp gia đình đông thành viên hoặc kinh doanh dịch vụ đưa đón. LV-Cargo V9 là van tải 2 chỗ, giá từ 245 triệu đồng (thuê pin) hoặc 295 triệu đồng (kèm pin), tầm di chuyển 300 km, tải trọng đến 900 kg, dành cho kinh doanh vận chuyển hàng hóa nội thành.",
      },
      {
        type: "rich-text",
        heading: "Cách chọn xe phù hợp",
        text: "Nếu bạn di chuyển chủ yếu trong thành phố dưới 50 km mỗi ngày và cần đỗ xe linh hoạt, LV-Mini M4 là lựa chọn kinh tế nhất. Nếu gia đình 4 đến 5 người cần xe đi làm và đi chơi cuối tuần, LV-Urban C5 hoặc LV-5 SUV phù hợp tùy sở thích sedan hay SUV. Nếu bạn cần chở 6 đến 7 người thường xuyên, LV-7 MPV là lựa chọn duy nhất. Nếu bạn kinh doanh vận tải hàng hóa, LV-Cargo V9 tối ưu chi phí đầu tư ban đầu. Đừng ngần ngại đặt lịch lái thử để cảm nhận trực tiếp trước khi quyết định.",
      },
    ],
  },
  {
    slug: "chi-phi-van-hanh",
    title: "Chi phí vận hành xe điện so với xe xăng",
    blocks: [
      {
        type: "hero",
        eyebrow: "Tài chính",
        title: "Chi phí vận hành xe điện so với xe xăng",
        subtitle: "Bài toán tổng chi phí sở hữu (TCO) sau 5 năm",
        description: "Xe điện tiết kiệm đáng kể chi phí nhiên liệu và bảo dưỡng so với xe xăng cùng phân khúc.",
        vehicleSlug: "lv-urban-c5",
        image: "/assets/cars/hero-transparent/lv-urban-c5.webp",
        primaryCta: { label: "Dự toán chi phí", href: "/on-road" },
      },
      {
        type: "rich-text",
        heading: "Chi phí năng lượng",
        text: "Với giá điện sinh hoạt trung bình khoảng 3.000 đồng mỗi kWh, chi phí sạc đầy pin LV-Urban C5 (37,23 kWh) khoảng 112.000 đồng cho 410 km, tương đương khoảng 273 đồng mỗi km. Cùng quãng đường đó, xe xăng tiêu thụ 7 lít mỗi 100 km với giá xăng 25.000 đồng mỗi lít tốn khoảng 1.750 đồng mỗi km. Sau 20.000 km một năm, xe điện tiết kiệm khoảng 29 triệu đồng tiền nhiên liệu so với xe xăng cùng phân khúc. Sạc tại trạm nhanh công cộng có giá cao hơn sạc tại nhà, nhưng vẫn thấp hơn đáng kể so với xăng.",
      },
      {
        type: "rich-text",
        heading: "Chi phí bảo dưỡng",
        text: "Xe điện có ít bộ phận chuyển động hơn xe xăng: không cần thay dầu máy, lọc dầu, bugi, dây curoa hay bảo dưỡng hệ thống xả. Bảo dưỡng định kỳ xe điện chủ yếu kiểm tra phanh, lốp, hệ thống làm mát pin và cập nhật phần mềm, chi phí thấp hơn khoảng 40 đến 60 phần trăm so với xe xăng cùng phân khúc. Phanh tái sinh trên xe điện cũng giúp má phanh mòn chậm hơn đáng kể. Pin được bảo hành 10 năm hoặc 200.000 km nên chi phí thay pin không phát sinh trong thời gian bảo hành.",
      },
      {
        type: "rich-text",
        heading: "Các chi phí khác cần lưu ý",
        text: "Ngoài nhiên liệu và bảo dưỡng, chủ xe cần tính phí thuê pin hàng tháng nếu chọn gói thuê pin (từ 1.900.000 đồng mỗi tháng tùy gói), phí bảo hiểm thân vỏ, phí đường bộ và khấu hao. Xe điện thường có giá mua ban đầu cao hơn xe xăng cùng phân khúc nhưng tổng chi phí sở hữu sau 5 năm thường thấp hơn nhờ tiết kiệm nhiên liệu và bảo dưỡng. Công cụ dự toán lăn bánh trên website giúp bạn so sánh tổng chi phí giữa các phương án trước khi quyết định.",
      },
    ],
  },
  {
    slug: "thu-tuc-dang-ky-dang-kiem",
    title: "Thủ tục đăng ký & đăng kiểm xe điện",
    blocks: [
      {
        type: "hero",
        eyebrow: "Pháp lý",
        title: "Thủ tục đăng ký & đăng kiểm xe điện",
        subtitle: "Hoàn tất giấy tờ xe trong vài ngày làm việc",
        description: "Hướng dẫn chi tiết thủ tục đăng ký biển số và đăng kiểm cho xe điện tại Việt Nam.",
        vehicleSlug: "lv-5-suv",
        image: "/assets/cars/hero-transparent/lv-5-suv.webp",
        primaryCta: { label: "Tìm showroom", href: "/dealers" },
      },
      {
        type: "rich-text",
        heading: "Đăng ký biển số xe",
        text: "Sau khi nhận xe, chủ xe cần đăng ký biển số tại cơ quan công an nơi cư trú. Hồ sơ gồm: căn cước công dân, hợp đồng mua bán xe, phiếu xuất xưởng, giấy nộp lệ phí trước bạ và tờ khai đăng ký xe. Lệ phí trước bạ cho xe điện hiện được ưu đãi theo chính sách hiện hành; showroom hỗ trợ tư vấn mức phí cụ thể theo địa phương. Biển số được cấp trong khoảng 2 đến 7 ngày làm việc tùy địa phương.",
      },
      {
        type: "rich-text",
        heading: "Đăng kiểm lần đầu và định kỳ",
        text: "Xe mới được miễn đăng kiểm lần đầu trong thời gian theo quy định; sau đó đăng kiểm định kỳ tại các trung tâm đăng kiểm trên toàn quốc. Chu kỳ đăng kiểm cho xe cá nhân không kinh doanh vận tải thường là 24 tháng cho xe dưới 7 năm tuổi và 12 tháng cho xe cũ hơn. Khi đi đăng kiểm, mang theo đăng ký xe, căn cước công dân và giấy chứng nhận bảo hiểm trách nhiệm dân sự còn hiệu lực. Xe điện được kiểm tra các hạng mục an toàn tương tự xe xăng, riêng hệ thống pin và điện cao áp được kiểm tra theo quy chuẩn riêng.",
      },
      {
        type: "rich-text",
        heading: "Hỗ trợ từ showroom",
        text: "Hầu hết showroom Lạc Việt EV hỗ trợ khách hàng hoàn tất thủ tục đăng ký biển số trọn gói với một khoản phí dịch vụ minh bạch được báo trước. Nhân viên showroom sẽ hướng dẫn chuẩn bị hồ sơ, đại diện nộp và theo dõi tiến độ, giúp bạn tiết kiệm thời gian đi lại. Hãy hỏi nhân viên tư vấn về gói hỗ trợ thủ tục khi ký hợp đồng mua xe.",
      },
    ],
  },
  {
    slug: "bao-hiem-xe-dien",
    title: "Bảo hiểm xe điện — những điều cần biết",
    blocks: [
      {
        type: "hero",
        eyebrow: "Bảo vệ tài sản",
        title: "Bảo hiểm xe điện — những điều cần biết",
        subtitle: "Bảo vệ toàn diện cho chiếc xe điện của bạn",
        description: "Các loại bảo hiểm cần có và lưu ý riêng khi mua bảo hiểm cho xe điện.",
        vehicleSlug: "lv-sport-gt",
        image: "/assets/cars/hero-transparent/lv-sport-gt.webp",
        primaryCta: { label: "Tư vấn mua xe", href: "/configurator" },
      },
      {
        type: "rich-text",
        heading: "Bảo hiểm bắt buộc và tự nguyện",
        text: "Bảo hiểm trách nhiệm dân sự là bắt buộc với mọi chủ xe khi tham gia giao thông. Ngoài ra, bảo hiểm thân vỏ (vật chất xe) là tự nguyện nhưng được khuyến nghị, đặc biệt với xe điện giá trị cao. Bảo hiểm thân vỏ chi trả chi phí sửa chữa khi xe bị va chạm, ngập nước, cháy nổ hoặc mất cắp theo điều khoản hợp đồng. Một số gói còn bao gồm bảo hiểm thủy kích — rủi ro đặc biệt cần lưu ý với xe điện khi di chuyển qua vùng ngập.",
      },
      {
        type: "rich-text",
        heading: "Lưu ý riêng cho pin xe điện",
        text: "Pin là bộ phận giá trị nhất trên xe điện, chiếm tới 30 đến 40 phần trăm giá trị xe. Khi mua bảo hiểm thân vỏ, hãy kiểm tra kỹ điều khoản về pin: mức khấu trừ, điều kiện bồi thường khi pin suy giảm hoặc hư hỏng do tai nạn, và quy trình giám định pin sau va chạm. Với gói thuê pin, đơn vị cho thuê pin thường đã bao gồm bảo hiểm pin trong phí thuê hàng tháng; khách hàng chỉ cần mua bảo hiểm cho phần thân xe còn lại.",
      },
      {
        type: "rich-text",
        heading: "Chọn gói bảo hiểm phù hợp",
        text: "Phí bảo hiểm thân vỏ thường khoảng 1,5 đến 2 phần trăm giá trị xe mỗi năm, tùy giá trị xe, phạm vi bảo hiểm và mức khấu trừ. Nên so sánh ít nhất ba công ty bảo hiểm, đọc kỹ điều khoản loại trừ (đặc biệt về ngập nước, sửa chữa tại xưởng không ủy quyền) và chọn mức khấu trừ phù hợp với khả năng tài chính. Showroom có thể giới thiệu đối tác bảo hiểm với thủ tục nhanh gọn khi bạn mua xe.",
      },
    ],
  },
  {
    slug: "faq-tong-hop",
    title: "Câu hỏi thường gặp về xe điện Lạc Việt EV",
    blocks: [
      {
        type: "hero",
        eyebrow: "Hỗ trợ",
        title: "Câu hỏi thường gặp về xe điện Lạc Việt EV",
        subtitle: "Giải đáp nhanh các thắc mắc phổ biến nhất",
        description: "Tổng hợp câu trả lời cho những câu hỏi khách hàng hỏi nhiều nhất trước và sau khi mua xe.",
        vehicleSlug: "lv-mini-m4",
        image: "/assets/cars/hero-transparent/lv-mini-m4.webp",
        primaryCta: { label: "Đặt câu hỏi với chatbot", href: "/" },
      },
      {
        type: "rich-text",
        heading: "Về pin và tầm di chuyển",
        text: "Pin xe điện Lạc Việt EV được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Tầm di chuyển công bố được đo theo chu trình chuẩn; thực tế phụ thuộc tốc độ, tải trọng, điều hòa và địa hình, thường đạt 80 đến 90 phần trăm con số công bố trong điều kiện hỗn hợp. Pin suy giảm dung lượng tự nhiên khoảng 2 đến 3 phần trăm mỗi năm; nếu suy giảm vượt ngưỡng cam kết trong thời gian bảo hành, pin được thay thế miễn phí. Bạn có thể theo dõi tình trạng pin qua màn hình xe hoặc ứng dụng di động.",
      },
      {
        type: "rich-text",
        heading: "Về sạc pin và chi phí",
        text: "Xe điện có thể sạc tại nhà bằng bộ sạc treo tường 7,4 kW hoặc 11 kW (6 đến 8 giờ đầy pin), sạc di động qua ổ dân dụng (chậm hơn), hoặc sạc nhanh DC tại trạm công cộng (10 đến 70 phần trăm trong khoảng 30 phút). Chi phí sạc tại nhà khoảng 200 đến 300 đồng mỗi km, rẻ hơn nhiều so với xăng. Lắp đặt sạc treo tường tại nhà được khảo sát và lắp miễn phí với đơn xe mới. Khi đi xa, ứng dụng và màn hình xe hiển thị bản đồ trạm sạc dọc tuyến đường.",
      },
      {
        type: "rich-text",
        heading: "Về mua xe và hậu mãi",
        text: "Quy trình mua xe gồm 4 bước: cấu hình và tạo báo giá, dự toán lăn bánh và trả góp, chọn showroom bàn giao, thanh toán cọc 10 phần trăm. Tiền cọc được hoàn đầy đủ nếu hủy trước khi xe được phân bổ. Sau mua, bạn được cứu hộ miễn phí 3 năm đầu toàn quốc 24 trên 7 qua tổng đài 1900 26 02 88, bảo dưỡng định kỳ từ 8.000 km hoặc 6 tháng tại 63 tỉnh thành. Mọi thắc mắc khác, chatbot trên website hoặc tổng đài luôn sẵn sàng hỗ trợ.",
      },
    ],
  },
  {
    slug: "sac-pin-chung-cu",
    title: "Sạc xe điện tại chung cư & nhà phố",
    blocks: [
      {
        type: "hero",
        eyebrow: "Sử dụng",
        title: "Sạc xe điện tại chung cư & nhà phố",
        subtitle: "Giải pháp sạc cho người sống ở đô thị",
        description: "Hướng dẫn thực tế cho chủ xe điện sống trong chung cư, nhà phố không có gara riêng.",
        vehicleSlug: "lv-mini-m4",
        image: "/assets/cars/hero-transparent/lv-mini-m4.webp",
        primaryCta: { label: "Xem trạm sạc", href: "/charging" },
      },
      {
        type: "rich-text",
        heading: "Sạc tại chung cư",
        text: "Nhiều chung cư mới đã bố trí khu vực sạc xe điện tại tầng hầm với ổ cắm hoặc trạm sạc chuyên dụng; hãy liên hệ ban quản lý tòa nhà để đăng ký vị trí sạc. Nếu tòa nhà chưa có hạ tầng sạc, bạn có thể đề xuất ban quản lý lắp đặt trạm sạc chung — chi phí thường được chia sẻ giữa các chủ xe điện trong tòa nhà. Một số chủ xe sử dụng bộ sạc di động kéo từ căn hộ xuống hầm qua ổ cắm tạm thời, nhưng cần đảm bảo dây dẫn đủ tải và được ban quản lý cho phép để tránh rủi ro cháy nổ.",
      },
      {
        type: "rich-text",
        heading: "Sạc tại nhà phố",
        text: "Nhà phố có gara hoặc sân trước là điều kiện lý tưởng để lắp bộ sạc treo tường 7,4 kW hoặc 11 kW. Đội kỹ thuật Lạc Việt EV khảo sát và lắp đặt miễn phí với đơn xe mới, bao gồm kiểm tra công suất điện tổng, lắp cầu dao riêng và chống rò điện. Nếu hệ thống điện nhà cũ không đủ tải, kỹ thuật viên sẽ tư vấn nâng cấp. Chi phí điện sạc tại nhà tính theo giá điện sinh hoạt bậc thang; sạc qua đêm thường rơi vào bậc giá thấp hơn.",
      },
      {
        type: "rich-text",
        heading: "Kết hợp sạc công cộng",
        text: "Với chủ xe không thể sạc tại nơi ở, mạng lưới trạm sạc nhanh công cộng phủ rộng là giải pháp thay thế. Nên sạc nhanh đến khoảng 80 phần trăm thay vì 100 phần trăm để tiết kiệm thời gian và bảo vệ pin, vì tốc độ sạc tự động giảm mạnh sau 80 phần trăm. Kết hợp sạc nhanh công cộng cuối tuần và sạc chậm tại nơi làm việc (nếu có ổ cắm) giúp tối ưu chi phí và thời gian. Ứng dụng di động hiển thị trạm sạc còn trống theo thời gian thực.",
      },
    ],
  },
  {
    slug: "phu-kien-va-tuy-chon",
    title: "Phụ kiện & gói tùy chọn cho xe điện",
    blocks: [
      {
        type: "hero",
        eyebrow: "Cá nhân hóa",
        title: "Phụ kiện & gói tùy chọn cho xe điện",
        subtitle: "Hoàn thiện chiếc xe theo phong cách của bạn",
        description: "Tổng quan các phụ kiện chính hãng và gói option theo từng dòng xe.",
        vehicleSlug: "lv-5-suv",
        image: "/assets/cars/hero-transparent/lv-5-suv.webp",
        primaryCta: { label: "Xem phụ kiện", href: "/accessories" },
      },
      {
        type: "rich-text",
        heading: "Phụ kiện an toàn và tiện ích",
        text: "Các phụ kiện an toàn phổ biến gồm camera hành trình trước sau, cảm biến lùi, camera 360 độ và film cách nhiệt. Gói hỗ trợ lái ADAS (Advanced Driver Assistance Systems) có trên nhiều dòng xe với các cấp độ khác nhau: ADAS cơ bản trên LV-Urban C5, ADAS cấp độ 2 trên LV-5 SUV, và ADAS toàn diện trên LV-7 MPV, bao gồm ga tự động thích ứng, giữ làn đường, phanh khẩn cấp tự động và cảnh báo điểm mù. Hãy chọn gói ADAS phù hợp với nhu cầu di chuyển thực tế thay vì chọn gói cao nhất.",
      },
      {
        type: "rich-text",
        heading: "Phụ kiện nội thất và ngoại thất",
        text: "Nội thất có các option như bọc vô lăng da cao cấp, thảm lót sàn chính hãng, nội thất da phối hai màu, ghế chỉnh điện có sưởi và làm mát, màn hình giải trí hàng ghế sau. Ngoại thất gồm mâm đúc thể thao 20 inch, cửa sổ trời toàn cảnh Panorama, cửa cốp đóng mở điện thông minh và hiển thị kính lái HUD. Mỗi option có giá niêm yết riêng và được cộng vào báo giá lăn bánh; bạn có thể thêm hoặc bớt option khi cấu hình xe trên website trước khi chốt báo giá.",
      },
      {
        type: "rich-text",
        heading: "Lưu ý khi chọn option",
        text: "Một số option chỉ có trên phiên bản (trim) nhất định — ví dụ ghế cơ trưởng massage chỉ có trên LV-7 MPV Plus. Option lắp đặt sau khi nhận xe thường đắt hơn và có thể ảnh hưởng bảo hành nếu không chính hãng, nên cân nhắc chọn ngay khi cấu hình. Phụ kiện sạc gồm bộ sạc di động 2,2 kW đến 3,5 kW cho nhu cầu cơ bản và bộ sạc treo tường 7,4 kW đến 11 kW cho sạc tại nhà hàng ngày. Trang Phụ kiện trên website liệt kê đầy đủ theo từng dòng xe với giá minh bạch.",
      },
    ],
  },
  {
    slug: "chinh-sach-doi-tra-khieu-nai",
    title: "Chính sách đổi trả & khiếu nại",
    blocks: [
      {
        type: "hero",
        eyebrow: "Quyền lợi khách hàng",
        title: "Chính sách đổi trả & khiếu nại",
        subtitle: "Minh bạch và bảo vệ quyền lợi khách hàng",
        description: "Quy trình đổi trả, hoàn cọc và giải quyết khiếu nại rõ ràng, công bằng.",
        vehicleSlug: "lv-urban-c5",
        image: "/assets/cars/hero-transparent/lv-urban-c5.webp",
        primaryCta: { label: "Liên hệ hỗ trợ", href: "/dealers" },
      },
      {
        type: "rich-text",
        heading: "Hủy đơn và hoàn cọc",
        text: "Khách hàng có thể hủy đơn và nhận lại đầy đủ tiền cọc nếu hủy trước khi xe được phân bổ (trạng thái ALLOCATED). Sau khi xe đã được phân bổ, việc hủy đơn được xem xét theo chính sách của showroom bàn giao; yêu cầu hoàn cọc được quản trị viên duyệt trong mục Vận hành và tiền được hoàn về phương thức thanh toán ban đầu. Thời gian xử lý hoàn cọc thường từ 5 đến 10 ngày làm việc tùy ngân hàng. Trạng thái đơn và yêu cầu hoàn tiền luôn hiển thị minh bạch trong tài khoản trực tuyến của bạn.",
      },
      {
        type: "rich-text",
        heading: "Khiếu nại về chất lượng xe",
        text: "Nếu phát hiện lỗi kỹ thuật sau khi nhận xe, liên hệ ngay showroom bàn giao hoặc tổng đài 1900 26 02 88 để được hỗ trợ. Các lỗi thuộc phạm vi bảo hành được sửa chữa miễn phí tại xưởng dịch vụ ủy quyền. Trường hợp lỗi nghiêm trọng không khắc phục được sau nhiều lần sửa, khách hàng có quyền yêu cầu đổi xe mới hoặc hoàn tiền theo quy định pháp luật về bảo vệ quyền lợi người tiêu dùng. Mọi khiếu nại được ghi nhận có mã số theo dõi và phản hồi trong thời gian cam kết.",
      },
      {
        type: "rich-text",
        heading: "Kênh tiếp nhận và giải quyết",
        text: "Ba kênh tiếp nhận khiếu nại: tổng đài 1900 26 02 88 (24 trên 7), chatbot trên website, và trực tiếp tại showroom. Khiếu nại được phân loại theo mức độ: thông tin tư vấn (phản hồi trong 24 giờ), sự cố dịch vụ (xử lý trong 48 giờ), và tranh chấp hợp đồng (chuyển bộ phận pháp chế, giải quyết trong 7 ngày làm việc). Lạc Việt EV cam kết không thu bất kỳ khoản phí nào ngoài báo giá đã xác nhận; mọi phát sinh đều cần báo giá mới có xác nhận của khách hàng.",
      },
    ],
  },
  {
    slug: "goi-vay-ngan-hang-doi-tac",
    title: "Gói vay ngân hàng đối tác",
    blocks: [
      {
        type: "hero",
        eyebrow: "Tài chính",
        title: "Gói vay ngân hàng đối tác",
        subtitle: "Lãi suất ưu đãi từ các ngân hàng liên kết",
        description: "So sánh các gói vay mua xe điện từ ngân hàng đối tác của Lạc Việt EV.",
        vehicleSlug: "lv-5-suv",
        image: "/assets/cars/hero-transparent/lv-5-suv.webp",
        primaryCta: { label: "Mô phỏng trả góp", href: "/finance" },
      },
      {
        type: "rich-text",
        heading: "Gói lãi suất ưu đãi",
        text: "Lạc Việt EV liên kết với nhiều ngân hàng thương mại cung cấp gói vay mua xe điện với lãi suất ưu đãi. Gói Lạc Việt 5,0% mỗi năm cố định trong suốt thời gian vay dành cho khách hàng đủ điều kiện theo chương trình khuyến mãi. Gói cố định 7,0% mỗi năm phù hợp khách hàng muốn ổn định khoản trả hàng tháng. Gói tiêu chuẩn 8,5% mỗi năm áp dụng cho hồ sơ thông thường. Lãi suất thực tế do ngân hàng phê duyệt dựa trên hồ sơ tín dụng của từng khách hàng.",
      },
      {
        type: "rich-text",
        heading: "Hạn mức và thời hạn vay",
        text: "Hạn mức vay tối đa 80% giá trị xe, thời hạn vay từ 12 đến 96 tháng tùy gói. Khoản trả trước tối thiểu 20% giá trị xe. Với gói thuê pin, hạn mức vay tính trên giá xe đã trừ giá trị pin. Tiền cọc 10% đã thanh toán được trừ vào khoản thanh toán cuối cùng khi nhận xe. Công cụ mô phỏng trả góp trên website giúp bạn ước tính khoản trả hàng tháng theo phương thức trả đều (annuity) hoặc gốc đều (dư nợ giảm dần).",
      },
      {
        type: "rich-text",
        heading: "So sánh phương thức trả nợ",
        text: "Phương thức trả đều hàng tháng (EQUAL_PAYMENT) giữ khoản thanh toán cố định suốt thời gian vay, phù hợp khách hàng muốn dự toán chi phí hàng tháng ổn định; tổng lãi phải trả cao hơn. Phương thức gốc đều hàng tháng (EQUAL_PRINCIPAL) chia đều tiền gốc mỗi tháng, lãi tính trên dư nợ giảm dần nên khoản trả giảm dần theo thời gian; tổng lãi thấp hơn nhưng áp lực tài chính cao hơn trong những tháng đầu. Hãy dùng công cụ mô phỏng để so sánh hai phương thức trước khi chọn.",
      },
    ],
  },
  {
    slug: "dieu-kien-vay-tra-gop",
    title: "Điều kiện vay trả góp mua xe điện",
    blocks: [
      {
        type: "hero",
        eyebrow: "Tài chính",
        title: "Điều kiện vay trả góp mua xe điện",
        subtitle: "Chuẩn bị hồ sơ để được phê duyệt nhanh",
        description: "Các điều kiện và hồ sơ cần thiết khi vay mua xe điện trả góp.",
        vehicleSlug: "lv-urban-c5",
        image: "/assets/cars/hero-transparent/lv-urban-c5.webp",
        primaryCta: { label: "Mô phỏng khoản vay", href: "/finance" },
      },
      {
        type: "rich-text",
        heading: "Điều kiện cơ bản",
        text: "Khách hàng cá nhân từ 18 đến 65 tuổi tại thời điểm kết thúc khoản vay, có quốc tịch Việt Nam hoặc người nước ngoài cư trú hợp pháp. Có thu nhập ổn định tối thiểu theo quy định từng ngân hàng, thường từ 8 đến 10 triệu đồng mỗi tháng với khoản vay phổ thông. Không có nợ xấu nhóm 3 trở lên tại thời điểm xét duyệt. Có tài sản đảm bảo là chính chiếc xe mua hoặc tài sản khác theo yêu cầu ngân hàng.",
      },
      {
        type: "rich-text",
        heading: "Hồ sơ cần chuẩn bị",
        text: "Hồ sơ cá nhân gồm căn cước công dân, sổ hộ khẩu hoặc giấy xác nhận cư trú, giấy đăng ký kết hôn hoặc xác nhận độc thân. Hồ sơ thu nhập gồm hợp đồng lao động, sao kê lương 3 đến 6 tháng gần nhất, hoặc giấy phép kinh doanh và báo cáo thuế với chủ doanh nghiệp. Hồ sơ tài sản đảm bảo gồm giấy tờ xe (nếu dùng xe khác thế chấp) hoặc bất động sản. Showroom hỗ trợ tư vấn và kết nối với ngân hàng đối tác để hoàn thiện hồ sơ.",
      },
      {
        type: "rich-text",
        heading: "Quy trình phê duyệt",
        text: "Bước 1: nộp hồ sơ tại showroom hoặc trực tiếp với ngân hàng. Bước 2: ngân hàng thẩm định hồ sơ và định giá tài sản đảm bảo, thường mất 3 đến 7 ngày làm việc. Bước 3: nhận thông báo phê duyệt kèm hạn mức, lãi suất và thời hạn cụ thể. Bước 4: ký hợp đồng tín dụng và hợp đồng mua xe, ngân hàng giải ngân trực tiếp cho showroom. Toàn bộ quy trình thường hoàn tất trong 7 đến 14 ngày làm việc. Kết quả mô phỏng trên website chỉ mang tính tham khảo, không phải cam kết tín dụng.",
      },
    ],
  },
  {
    slug: "tra-no-truoc-han",
    title: "Trả nợ trước hạn & tái cấu trúc khoản vay",
    blocks: [
      {
        type: "hero",
        eyebrow: "Tài chính",
        title: "Trả nợ trước hạn & tái cấu trúc khoản vay",
        subtitle: "Linh hoạt quản lý khoản vay của bạn",
        description: "Quy định về trả nợ trước hạn, phí phạt và các phương án tái cấu trúc.",
        vehicleSlug: "lv-5-suv",
        image: "/assets/cars/hero-transparent/lv-5-suv.webp",
        primaryCta: { label: "Tính toán khoản vay", href: "/finance" },
      },
      {
        type: "rich-text",
        heading: "Trả nợ trước hạn một phần hoặc toàn bộ",
        text: "Khách hàng có thể trả nợ trước hạn một phần hoặc toàn bộ dư nợ còn lại bất kỳ lúc nào. Phí trả trước hạn thường từ 1 đến 3% trên số tiền trả trước, tùy thời điểm và ngân hàng; một số gói ưu đãi miễn phí trả trước sau 12 đến 24 tháng đầu. Khi trả trước một phần, khách hàng có thể chọn giảm khoản trả hàng tháng (giữ nguyên thời hạn) hoặc rút ngắn thời hạn vay (giữ nguyên khoản trả). Trả trước hạn giúp tiết kiệm đáng kể tổng lãi phải trả.",
      },
      {
        type: "rich-text",
        heading: "Tái cấu trúc khi gặp khó khăn",
        text: "Nếu gặp khó khăn tài chính tạm thời, hãy liên hệ ngân hàng sớm để được xem xét tái cấu trúc: giãn thời hạn vay để giảm khoản trả hàng tháng, tạm hoãn trả gốc trong thời gian nhất định, hoặc chuyển đổi phương thức trả nợ. Ngân hàng xem xét từng trường hợp dựa trên lịch sử thanh toán và tình hình thực tế. Chủ động liên hệ trước khi quá hạn giúp tránh phí phạt và ảnh hưởng điểm tín dụng.",
      },
      {
        type: "rich-text",
        heading: "Lưu ý khi tất toán khoản vay",
        text: "Khi tất toán toàn bộ khoản vay, yêu cầu ngân hàng cấp giấy xác nhận đã hoàn thành nghĩa vụ trả nợ và thực hiện thủ tục giải chấp tài sản đảm bảo (rút giấy tờ xe gốc). Kiểm tra kỹ sao kê cuối cùng để đảm bảo không còn dư nợ hoặc phí phát sinh. Giữ lại toàn bộ chứng từ thanh toán để đối chiếu khi cần. Thời gian giải chấp thường từ 5 đến 15 ngày làm việc tùy ngân hàng.",
      },
    ],
  },
  {
    slug: "chuong-trinh-uu-dai-hien-hanh",
    title: "Chương trình ưu đãi & khuyến mãi hiện hành",
    blocks: [
      {
        type: "hero",
        eyebrow: "Khuyến mãi",
        title: "Chương trình ưu đãi & khuyến mãi hiện hành",
        subtitle: "Cập nhật các ưu đãi mới nhất khi mua xe điện",
        description: "Tổng hợp coupon, quà tặng và ưu đãi tài chính đang áp dụng.",
        vehicleSlug: "lv-sport-gt",
        image: "/assets/cars/hero-transparent/lv-sport-gt.webp",
        primaryCta: { label: "Xem dòng xe", href: "/vehicles" },
      },
      {
        type: "rich-text",
        heading: "Ưu đãi tài chính",
        text: "Chương trình hỗ trợ lãi suất 5,0% mỗi năm cố định cho khách hàng vay qua ngân hàng đối tác, áp dụng theo thời gian khuyến mãi. Miễn 100% lệ phí trước bạ cho xe điện theo chính sách hiện hành của Nhà nước, giúp tiết kiệm từ 10 đến 12% giá trị xe tùy địa phương. Gói thuê pin 0 đồng tháng đầu tiên cho khách hàng đặt cọc trong thời gian khuyến mãi. Quà tặng bộ sạc treo tường 7,4 kW trị giá 9,5 triệu đồng cho đơn xe kèm pin.",
      },
      {
        type: "rich-text",
        heading: "Coupon và mã giảm giá",
        text: "Các mã coupon được phát hành theo chiến dịch marketing và có điều kiện áp dụng riêng: giá trị giảm cố định hoặc theo phần trăm, giới hạn số lượt sử dụng mỗi khách hàng và tổng số lượt toàn hệ thống, thời gian hiệu lực cụ thể. Coupon được nhập tại bước tạo báo giá hoặc đặt cọc; hệ thống tự động kiểm tra điều kiện và áp dụng mức giảm hợp lệ. Mỗi đơn hàng chỉ sử dụng một coupon; coupon không có giá trị quy đổi thành tiền mặt.",
      },
      {
        type: "rich-text",
        heading: "Cách nhận ưu đãi mới nhất",
        text: "Đăng ký nhận bản tin qua form trên website để nhận thông báo khuyến mãi qua email. Theo dõi banner ưu đãi trên trang chủ và các kênh mạng xã hội chính thức của Lạc Việt EV. Liên hệ tổng đài 1900 26 02 88 hoặc chatbot trên website để được tư vấn chương trình phù hợp tại thời điểm mua. Nhân viên showroom cũng cập nhật các gói ưu đãi đang chạy khi bạn đến trải nghiệm xe.",
      },
    ],
  },
  {
    slug: "gioi-thieu-ban-be-nhan-qua",
    title: "Giới thiệu bạn bè — Cùng nhận quà",
    blocks: [
      {
        type: "hero",
        eyebrow: "Ưu đãi",
        title: "Giới thiệu bạn bè — Cùng nhận quà",
        subtitle: "Chia sẻ trải nghiệm xe điện, cả hai cùng có lợi",
        description: "Chương trình referral: bạn và người được giới thiệu đều nhận ưu đãi khi đặt cọc.",
        vehicleSlug: "lv-mini-m4",
        image: "/assets/cars/hero-transparent/lv-mini-m4.webp",
        primaryCta: { label: "Tạo tài khoản", href: "/register" },
      },
      {
        type: "rich-text",
        heading: "Cách tham gia",
        text: "Mỗi khách hàng có tài khoản Lạc Việt EV đều nhận một mã giới thiệu riêng. Chia sẻ mã này cho bạn bè, người thân; khi họ đăng ký tài khoản và nhập mã của bạn lúc đặt cọc, cả hai bên đều được ghi nhận ưu đãi. Mã giới thiệu được lưu trong đơn hàng để đảm bảo ghi nhận chính xác. Một mã giới thiệu có thể dùng cho nhiều người được giới thiệu, không giới hạn số lượt.",
      },
      {
        type: "rich-text",
        heading: "Quyền lợi hai bên",
        text: "Người giới thiệu và người được giới thiệu đều nhận khoản ưu đãi bằng tiền theo giá trị công bố tại thời điểm chương trình, được ghi nhận khi đơn hàng của người được giới thiệu thanh toán cọc thành công. Khoản ưu đãi được ghi vào hồ sơ khách hàng và có thể dùng cho đơn hàng tiếp theo hoặc nhận theo thỏa thuận với showroom. Chương trình không áp dụng cho đơn hàng bị hủy sau khi đã ghi nhận ưu đãi.",
      },
      {
        type: "rich-text",
        heading: "Lưu ý khi sử dụng mã giới thiệu",
        text: "Mã giới thiệu chỉ được nhập một lần khi tạo đơn hàng đầu tiên, không thể thêm vào đơn đã tạo. Không được tự giới thiệu chính mình hoặc dùng nhiều tài khoản để trục lợi; các trường hợp vi phạm sẽ bị thu hồi ưu đãi. Giá trị ưu đãi và điều kiện cụ thể có thể thay đổi theo từng thời kỳ; liên hệ tổng đài hoặc chatbot để biết chương trình hiện hành.",
      },
    ],
  },
];

async function login() {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed: ${res.status} ${await res.text()}`);
  const data = await res.json();
  return data.accessToken ?? data.token ?? data.access_token;
}

async function listExistingSlugs(token) {
  const res = await fetch(`${API_BASE}/admin/cms/pages?limit=200`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`List pages failed: ${res.status}`);
  const data = await res.json();
  const pages = Array.isArray(data) ? data : data.data ?? data.items ?? [];
  return new Set(pages.map((p) => p.slug));
}

async function createPage(token, page) {
  const res = await fetch(`${API_BASE}/admin/cms/pages`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ slug: page.slug, title: page.title, blocks: page.blocks }),
  });
  if (!res.ok) throw new Error(`Create ${page.slug} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function publishPage(token, id) {
  const res = await fetch(`${API_BASE}/admin/cms/pages/${id}/publish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`Publish ${id} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function main() {
  console.log(`API: ${API_BASE}`);
  console.log("Logging in as admin...");
  const token = await login();
  console.log("Logged in.");

  const existing = await listExistingSlugs(token);
  console.log(`Existing pages: ${existing.size}`);

  let created = 0;
  let skipped = 0;
  for (const page of NEW_PAGES) {
    if (existing.has(page.slug)) {
      console.log(`  SKIP  ${page.slug} (already exists)`);
      skipped++;
      continue;
    }
    try {
      const created_page = await createPage(token, page);
      const id = created_page.id ?? created_page.data?.id;
      await publishPage(token, id);
      console.log(`  OK    ${page.slug} (created + published)`);
      created++;
    } catch (err) {
      console.log(`  FAIL  ${page.slug}: ${err.message}`);
    }
  }

  console.log(`\nDone: ${created} created, ${skipped} skipped, ${NEW_PAGES.length - created - skipped} failed.`);
}

main().catch((err) => {
  console.error("Fatal:", err.message);
  process.exit(1);
});
