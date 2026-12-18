#!/usr/bin/env node
/**
 * Convert multiple CMS pages from rich-text blocks to structured faq blocks.
 * This enables FAQPage JSON-LD rich snippets on more pages.
 *
 * Usage: node scripts/convert-pages-to-faq.mjs
 */

const API_BASE = process.env.API_URL ?? "https://lacviet-ev-api.onrender.com/api/v1";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@autonova.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "Admin123!";

// Page conversions: slug → array of faq blocks (replacing rich-text blocks)
const CONVERSIONS = {
  "bao-hiem-xe-dien": [
    {
      type: "faq",
      heading: "Bảo hiểm bắt buộc và tự nguyện",
      items: [
        {
          question: "Bảo hiểm nào là bắt buộc khi mua xe điện?",
          answer: "Bảo hiểm trách nhiệm dân sự là bắt buộc với mọi chủ xe khi tham gia giao thông. Ngoài ra, bảo hiểm thân vỏ (vật chất xe) là tự nguyện nhưng được khuyến nghị, đặc biệt với xe điện có giá trị pin cao.",
        },
        {
          question: "Bảo hiểm thân vỏ xe điện khác xe xăng như thế nào?",
          answer: "Bảo hiểm thân vỏ xe điện cần lưu ý riêng về pin — bộ phận giá trị nhất chiếm tới 30 đến 40 phần trăm giá trị xe. Một số gói bảo hiểm có điều khoản riêng cho pin, bao gồm cháy nổ, ngập nước và suy giảm dung lượng bất thường.",
        },
        {
          question: "Phí bảo hiểm xe điện khoảng bao nhiêu?",
          answer: "Phí bảo hiểm thân vỏ thường khoảng 1,5 đến 2 phần trăm giá trị xe mỗi năm. Showroom Lạc Việt EV có thể giới thiệu đối tác bảo hiểm với thủ tục nhanh gọn và mức phí ưu đãi cho khách mua xe.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Chọn gói bảo hiểm phù hợp",
      items: [
        {
          question: "Nên chọn gói bảo hiểm nào cho xe điện?",
          answer: "Nên chọn gói bao gồm bảo hiểm thân vỏ có điều khoản riêng cho pin, bảo hiểm trách nhiệm dân sự bắt buộc, và nếu có thể, thêm bảo hiểm người ngồi trên xe. So sánh kỹ mức miễn thường (deductible) và các điều khoản loại trừ trước khi ký.",
        },
        {
          question: "Mua bảo hiểm ở đâu khi mua xe tại Lạc Việt EV?",
          answer: "Showroom Lạc Việt EV hợp tác với các đối tác bảo hiểm uy tín và có thể hỗ trợ khách hàng hoàn tất thủ tục ngay khi bàn giao xe. Anh/chị cũng có thể tự chọn công ty bảo hiểm riêng nếu đã có mối quan hệ sẵn.",
        },
      ],
    },
  ],
  "thu-tuc-dang-ky-dang-kiem": [
    {
      type: "faq",
      heading: "Đăng ký biển số xe",
      items: [
        {
          question: "Đăng ký biển số xe điện ở đâu và cần giấy tờ gì?",
          answer: "Sau khi nhận xe, chủ xe cần đăng ký biển số tại cơ quan công an nơi cư trú. Hồ sơ gồm căn cước công dân, hợp đồng mua bán, phiếu xuất xưởng và giấy nộp lệ phí trước bạ.",
        },
        {
          question: "Lệ phí trước bạ xe điện là bao nhiêu?",
          answer: "Xe điện được miễn lệ phí trước bạ theo chính sách khuyến khích phương tiện xanh của Nhà nước trong thời gian áp dụng. Anh/chị nên kiểm tra quy định hiện hành tại thời điểm đăng ký vì chính sách có thể thay đổi.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Đăng kiểm và hỗ trợ từ showroom",
      items: [
        {
          question: "Xe điện mới có cần đăng kiểm lần đầu không?",
          answer: "Xe mới được miễn đăng kiểm lần đầu trong thời gian theo quy định. Sau đó, xe cần đăng kiểm định kỳ tại các trung tâm đăng kiểm được cấp phép trên toàn quốc.",
        },
        {
          question: "Showroom có hỗ trợ thủ tục đăng ký không?",
          answer: "Hầu hết showroom Lạc Việt EV hỗ trợ khách hàng hoàn tất thủ tục đăng ký biển số và đăng kiểm trọn gói. Anh/chị hỏi nhân viên tư vấn khi ký hợp đồng để được hỗ trợ chi tiết.",
        },
      ],
    },
  ],
  "chinh-sach-bao-hanh": [
    {
      type: "faq",
      heading: "Bảo hành pin và xe",
      items: [
        {
          question: "Pin xe điện được bảo hành bao lâu?",
          answer: "Pin xe điện được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Nếu dung lượng pin suy giảm vượt ngưỡng cam kết trong thời gian bảo hành, pin được thay thế miễn phí.",
        },
        {
          question: "Bảo hành xe (không gồm pin) như thế nào?",
          answer: "Các bộ phận khác của xe được bảo hành theo chính sách riêng của từng dòng xe, thường từ 3 đến 5 năm hoặc số km nhất định. Điều khoản chi tiết phụ thuộc mẫu xe và thời điểm mua — anh/chị xem trong hợp đồng mua bán.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Dịch vụ cứu hộ và bảo dưỡng",
      items: [
        {
          question: "Dịch vụ cứu hộ 24/7 có miễn phí không?",
          answer: "Khách hàng được cứu hộ miễn phí trong 3 năm đầu trên toàn quốc, 24/7 qua tổng đài 1900 26 02 88. Sau 3 năm, phí cứu hộ được tính theo bảng giá dịch vụ.",
        },
        {
          question: "Bảo dưỡng định kỳ ở đâu và bao lâu một lần?",
          answer: "Bảo dưỡng định kỳ từ 8.000 km hoặc 6 tháng tùy điều kiện nào đến trước, tại hệ thống showroom và trung tâm dịch vụ Lạc Việt EV trên 63 tỉnh thành.",
        },
      ],
    },
  ],
  "dieu-kien-vay-tra-gop": [
    {
      type: "faq",
      heading: "Điều kiện vay",
      items: [
        {
          question: "Ai đủ điều kiện vay trả góp mua xe điện?",
          answer: "Khách hàng cá nhân từ 18 đến 65 tuổi tại thời điểm kết thúc khoản vay, có thu nhập ổn định và lịch sử tín dụng tốt. Điều kiện cụ thể phụ thuộc vào từng ngân hàng đối tác.",
        },
        {
          question: "Có thể vay tối đa bao nhiêu phần trăm giá trị xe?",
          answer: "Lạc Việt EV hỗ trợ vay tới 80% giá trị xe, khách hàng trả trước tối thiểu 20%. Tỷ lệ vay cụ thể phụ thuộc vào hồ sơ tín dụng và chính sách của ngân hàng tại thời điểm phê duyệt.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Hồ sơ và quy trình",
      items: [
        {
          question: "Hồ sơ vay trả góp cần những giấy tờ gì?",
          answer: "Hồ sơ cá nhân gồm căn cước công dân, sổ hộ khẩu hoặc giấy xác nhận cư trú, chứng minh thu nhập (hợp đồng lao động, sao kê lương) và các giấy tờ khác theo yêu cầu của ngân hàng.",
        },
        {
          question: "Quy trình phê duyệt vay mất bao lâu?",
          answer: "Bước 1: nộp hồ sơ tại showroom hoặc trực tiếp với ngân hàng. Bước 2: ngân hàng thẩm định và phê duyệt, thường trong 3 đến 7 ngày làm việc. Bước 3: ký hợp đồng tín dụng và giải ngân khi nhận xe.",
        },
      ],
    },
  ],
  "chinh-sach-doi-xe-cu": [
    {
      type: "faq",
      heading: "Quy trình thu cũ đổi mới",
      items: [
        {
          question: "Quy trình thu cũ đổi mới gồm những bước nào?",
          answer: "Bước 1: gửi yêu cầu trực tuyến với hãng xe, dòng xe, năm sản xuất và số km. Bước 2: showroom thẩm định xe cũ và báo giá bằng văn bản. Bước 3: hai bên thống nhất giá. Bước 4: giá trị xe cũ được trừ trực tiếp vào báo giá xe mới.",
        },
        {
          question: "Giấy tờ cần chuẩn bị khi thu cũ là gì?",
          answer: "Đăng ký xe bản gốc, đăng kiểm còn hạn, căn cước công dân của chủ xe và các giấy tờ liên quan đến lịch sử bảo dưỡng nếu có. Xe cần thuộc sở hữu hợp pháp của người bán.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Định giá xe cũ",
      items: [
        {
          question: "Xe cũ được định giá dựa trên tiêu chí nào?",
          answer: "Báo giá thu mua dựa trên năm sản xuất, số km đã đi, tình trạng thực tế của xe và giá thị trường tại thời điểm thẩm định. Định giá minh bạch và được lập thành văn bản.",
        },
        {
          question: "Thu cũ có mất phí không?",
          answer: "Chương trình thu cũ đổi mới của Lạc Việt EV không thu phí thẩm định. Giá trị xe cũ được trừ trực tiếp vào báo giá xe mới — anh/chị chỉ thanh toán phần chênh lệch.",
        },
      ],
    },
  ],
  "huong-dan-dat-coc": [
    {
      type: "faq",
      heading: "Quy trình đặt cọc",
      items: [
        {
          question: "Quy trình đặt cọc mua xe gồm những bước nào?",
          answer: "Bước 1: cấu hình xe và tạo báo giá tại trang Cấu hình. Bước 2: dự toán lăn bánh và trả góp. Bước 3: chọn showroom bàn giao. Bước 4: thanh toán cọc 10 phần trăm giá trị xe trực tuyến hoặc tại showroom.",
        },
        {
          question: "Đặt cọc bao nhiêu phần trăm giá trị xe?",
          answer: "Tiền cọc thường là 10 phần trăm giá trị xe. Khoản cọc được trừ vào tổng thanh toán khi nhận xe.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Chính sách hoàn cọc",
      items: [
        {
          question: "Có được hoàn cọc nếu hủy đơn không?",
          answer: "Tiền cọc được hoàn lại đầy đủ khi khách hàng hủy đơn trước khi xe được phân bổ về showroom. Sau khi xe đã được phân bổ, chính sách hoàn cọc phụ thuộc vào điều khoản trong hợp đồng đặt cọc.",
        },
        {
          question: "Hoàn cọc mất bao lâu?",
          answer: "Thời gian xử lý hoàn cọc thường từ 5 đến 10 ngày làm việc tùy phương thức thanh toán ban đầu. Khoản tiền được hoàn về đúng tài khoản hoặc phương thức đã thanh toán cọc.",
        },
      ],
    },
  ],
  "thue-pin-va-tra-gop": [
    {
      type: "faq",
      heading: "Thuê pin",
      items: [
        {
          question: "Có những gói thuê pin nào?",
          answer: "Lạc Việt EV cung cấp ba gói thuê pin: Tiêu chuẩn 1.900.000 đồng mỗi tháng cho xe tầm hoạt động cơ bản, Nâng cao và Cao cấp với dung lượng pin lớn hơn cho nhu cầu di chuyển xa. Chi tiết từng gói được tư vấn tại showroom.",
        },
        {
          question: "Nên mua đứt pin hay thuê pin?",
          answer: "Mua đứt pin phù hợp khi bạn muốn sở hữu trọn vẹn và không phát sinh chi phí hàng tháng. Thuê pin phù hợp khi muốn giảm chi phí đầu tư ban đầu và được thay pin miễn phí khi suy giảm vượt ngưỡng. Tùy nhu cầu sử dụng, nhân viên tư vấn sẽ giúp anh/chị so sánh cụ thể.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Trả góp",
      items: [
        {
          question: "Có thể trả góp khi thuê pin không?",
          answer: "Có. Khách hàng có thể kết hợp thuê pin hàng tháng với trả góp phần giá trị xe còn lại. Công cụ trả góp tại trang Cấu hình xe tính khoản trả hàng tháng dựa trên giá xe, tỷ lệ trả trước, lãi suất và kỳ hạn.",
        },
        {
          question: "Lãi suất trả góp hiện tại là bao nhiêu?",
          answer: "Lạc Việt EV có gói lãi suất ưu đãi từ 5,0% mỗi năm cố định trong thời gian khuyến mãi, cùng các gói 7,0% và 8,5% tùy ngân hàng đối tác. Anh/chị dùng công cụ mô phỏng tại trang Tài chính để xem khoản trả hàng tháng cụ thể.",
        },
      ],
    },
  ],
};

async function login() {
  const res = await fetch(`${API_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (!res.ok) throw new Error(`Login failed: ${res.status}`);
  const data = await res.json();
  return data.accessToken ?? data.token ?? data.access_token;
}

async function main() {
  const token = await login();
  console.log("Logged in OK\n");

  // Get all pages (limit=100 to avoid pagination cutoff)
  const listRes = await fetch(`${API_BASE}/admin/cms/pages?limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const pages = await listRes.json();
  const pageList = Array.isArray(pages) ? pages : pages.data ?? [];

  for (const [slug, faqBlocks] of Object.entries(CONVERSIONS)) {
    const page = pageList.find((p) => p.slug === slug);
    if (!page) {
      console.log(`⚠️  ${slug}: not found, skipping`);
      continue;
    }

    // Get full detail to preserve hero block
    const detailRes = await fetch(`${API_BASE}/admin/cms/pages/${page.id}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const detail = await detailRes.json();

    // Keep hero block, replace rich-text with faq blocks
    const heroBlock = detail.blocks?.find((b) => b.type === "hero");
    const newBlocks = [
      ...(heroBlock ? [heroBlock] : []),
      ...faqBlocks,
    ];

    // Update via PATCH
    const updateRes = await fetch(`${API_BASE}/admin/cms/pages/${page.id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ blocks: newBlocks }),
    });

    if (!updateRes.ok) {
      console.log(`❌ ${slug}: PATCH failed ${updateRes.status} ${await updateRes.text()}`);
      continue;
    }

    // Publish
    const publishRes = await fetch(`${API_BASE}/admin/cms/pages/${page.id}/publish`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });

    const itemCount = faqBlocks.reduce((sum, b) => sum + b.items.length, 0);
    console.log(`✅ ${slug}: ${faqBlocks.length} faq blocks, ${itemCount} Q&A pairs ${publishRes.ok ? "(published)" : "(patch ok)"}`);
  }

  console.log("\nDone!");
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
