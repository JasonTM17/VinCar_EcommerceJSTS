#!/usr/bin/env node
/**
 * Set seoTitle and seoDescription for all CMS pages that have null values.
 * Usage: node scripts/set-cms-seo.mjs
 */

const API_BASE = process.env.API_URL ?? "https://lacviet-ev-api.onrender.com/api/v1";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@autonova.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "Admin123!";

// SEO metadata for each CMS page
const SEO_DATA = {
  "faq-tong-hop": {
    seoTitle: "Câu hỏi thường gặp về xe điện Lạc Việt EV | Giải đáp 24/7",
    seoDescription: "Tổng hợp câu trả lời cho các câu hỏi phổ biến về pin, sạc, mua xe, bảo hành và hậu mãi xe điện Lạc Việt EV. Giải đáp nhanh chóng, chính xác.",
  },
  "bao-hiem-xe-dien": {
    seoTitle: "Bảo hiểm xe điện Lạc Việt EV — Những điều cần biết",
    seoDescription: "Tìm hiểu về bảo hiểm bắt buộc và tự nguyện cho xe điện, phí bảo hiểm thân vỏ, điều khoản riêng cho pin và cách chọn gói bảo hiểm phù hợp.",
  },
  "thu-tuc-dang-ky-dang-kiem": {
    seoTitle: "Thủ tục đăng ký biển số & đăng kiểm xe điện Lạc Việt EV",
    seoDescription: "Hướng dẫn chi tiết thủ tục đăng ký biển số, lệ phí trước bạ, đăng kiểm lần đầu và định kỳ cho xe điện. Showroom hỗ trợ trọn gói.",
  },
  "chinh-sach-bao-hanh": {
    seoTitle: "Chính sách bảo hành & hậu mãi xe điện Lạc Việt EV",
    seoDescription: "Pin bảo hành 10 năm/200.000 km, cứu hộ miễn phí 3 năm toàn quốc 24/7, bảo dưỡng định kỳ tại 63 tỉnh thành. Chi tiết điều khoản bảo hành.",
  },
  "dieu-kien-vay-tra-gop": {
    seoTitle: "Điều kiện vay trả góp mua xe điện Lạc Việt EV",
    seoDescription: "Điều kiện vay tới 80% giá trị xe, lãi suất ưu đãi từ 5%/năm, hồ sơ đơn giản, phê duyệt nhanh 3-7 ngày. Tư vấn trả góp miễn phí.",
  },
  "chinh-sach-doi-xe-cu": {
    seoTitle: "Chính sách thu cũ đổi mới xe điện Lạc Việt EV",
    seoDescription: "Thu cũ đổi mới minh bạch: định giá theo năm sản xuất, số km, tình trạng xe. Giá trị xe cũ trừ trực tiếp vào báo giá xe mới. Không mất phí.",
  },
  "huong-dan-dat-coc": {
    seoTitle: "Hướng dẫn đặt cọc mua xe điện Lạc Việt EV trực tuyến",
    seoDescription: "Quy trình đặt cọc 4 bước đơn giản, cọc 10% giá trị xe, hoàn cọc đầy đủ nếu hủy trước khi xe được phân bổ. Đặt cọc trực tuyến an toàn.",
  },
  "thue-pin-va-tra-gop": {
    seoTitle: "Thuê pin & trả góp xe điện Lạc Việt EV — So sánh chi tiết",
    seoDescription: "So sánh mua đứt pin vs thuê pin, 3 gói thuê pin linh hoạt, kết hợp trả góp lãi suất từ 5%/năm. Công cụ mô phỏng khoản trả hàng tháng.",
  },
  "so-sanh-dong-xe": {
    seoTitle: "So sánh các dòng xe điện Lạc Việt EV — Chọn xe phù hợp",
    seoDescription: "So sánh chi tiết 6 dòng xe điện Lạc Việt EV: giá bán, tầm di chuyển, số chỗ, công suất. Tìm mẫu xe phù hợp với nhu cầu và ngân sách.",
  },
  "chi-phi-van-hanh": {
    seoTitle: "Chi phí vận hành xe điện vs xe xăng — So sánh TCO",
    seoDescription: "Phân tích tổng chi phí sở hữu (TCO) xe điện so với xe xăng: nhiên liệu, bảo dưỡng, bảo hiểm, khấu hao. Tính toán tiết kiệm thực tế sau 5 năm.",
  },
  "sac-pin-chung-cu": {
    seoTitle: "Sạc xe điện tại chung cư & nhà phố — Giải pháp thực tế",
    seoDescription: "Hướng dẫn sạc xe điện cho người sống ở chung cư, nhà phố: sạc tại hầm, lắp wallbox tại nhà, chi phí điện và lưu ý an toàn.",
  },
  "chuong-trinh-uu-dai-hien-hanh": {
    seoTitle: "Chương trình ưu đãi & khuyến mãi xe điện Lạc Việt EV",
    seoDescription: "Cập nhật các chương trình ưu đãi hiện hành: hỗ trợ lãi suất, miễn lệ phí trước bạ, coupon giảm giá và quà tặng phụ kiện khi mua xe điện.",
  },
  "gioi-thieu-ban-be-nhan-qua": {
    seoTitle: "Giới thiệu bạn bè — Cùng nhận quà | Lạc Việt EV",
    seoDescription: "Chia sẻ mã giới thiệu Lạc Việt EV cho bạn bè. Khi họ đặt cọc thành công, cả hai bên đều nhận ưu đãi hấp dẫn. Càng giới thiệu càng nhận nhiều.",
  },
  "huong-dan-sac-pin": {
    seoTitle: "Hướng dẫn sạc pin xe điện Lạc Việt EV đúng cách",
    seoDescription: "Hướng dẫn sạc pin xe điện an toàn và hiệu quả: sạc tại nhà, sạc nhanh DC, thời gian sạc, chi phí và các lưu ý để kéo dài tuổi thọ pin.",
  },
  "huong-dan-lai-thu": {
    seoTitle: "Đặt lịch lái thử xe điện Lạc Việt EV miễn phí",
    seoDescription: "Đăng ký lái thử miễn phí các dòng xe điện Lạc Việt EV tại showroom gần nhất. Trải nghiệm thực tế trước khi quyết định mua xe.",
  },
  "cam-ket-dich-vu-showroom": {
    seoTitle: "Cam kết dịch vụ showroom Lạc Việt EV",
    seoDescription: "Cam kết chất lượng dịch vụ tại hệ thống showroom Lạc Việt EV: tư vấn minh bạch, bàn giao đúng hẹn, hỗ trợ trọn gói thủ tục và hậu mãi.",
  },
  "chi-so-kinh-doanh": {
    seoTitle: "Giải thích chỉ số kinh doanh | Lạc Việt EV",
    seoDescription: "Giải thích các chỉ số kinh doanh và tài chính khi mua xe điện: TCO, ROI, điểm hòa vốn, chi phí trên mỗi km và các khái niệm liên quan.",
  },
  "chinh-sach-doi-tra-khieu-nai": {
    seoTitle: "Chính sách đổi trả & khiếu nại | Lạc Việt EV",
    seoDescription: "Quy định về đổi trả xe, khiếu nại sản phẩm và giải quyết tranh chấp tại Lạc Việt EV. Quy trình rõ ràng, minh bạch, bảo vệ quyền lợi khách hàng.",
  },
  "phu-kien-va-tuy-chon": {
    seoTitle: "Phụ kiện & gói tùy chọn cho xe điện Lạc Việt EV",
    seoDescription: "Khám phá các phụ kiện chính hãng và gói tùy chọn cho xe điện Lạc Việt EV: sạc treo tường, thảm sàn, camera hành trình, gói an toàn và hơn thế.",
  },
  "tra-no-truoc-han": {
    seoTitle: "Trả nợ trước hạn & tái cấu trúc khoản vay | Lạc Việt EV",
    seoDescription: "Thông tin về trả nợ trước hạn, phí phạt, tái cấu trúc khoản vay mua xe điện. Giúp khách hàng chủ động quản lý tài chính cá nhân.",
  },
  "goi-vay-ngan-hang-doi-tac": {
    seoTitle: "Gói vay ngân hàng đối tác mua xe điện Lạc Việt EV",
    seoDescription: "Danh sách ngân hàng đối tác và các gói vay ưu đãi khi mua xe điện Lạc Việt EV: lãi suất, hạn mức, kỳ hạn và điều kiện cụ thể từng ngân hàng.",
  },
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

  const listRes = await fetch(`${API_BASE}/admin/cms/pages?limit=100`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const pages = await listRes.json();
  const pageList = Array.isArray(pages) ? pages : pages.data ?? [];

  let updated = 0;
  let skipped = 0;

  for (const page of pageList) {
    const seo = SEO_DATA[page.slug];
    if (!seo) {
      console.log(`⚠️  ${page.slug}: no SEO data, skipping`);
      skipped++;
      continue;
    }

    const res = await fetch(`${API_BASE}/admin/cms/pages/${page.id}`, {
      method: "PATCH",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        seoTitle: seo.seoTitle,
        seoDescription: seo.seoDescription,
      }),
    });

    if (res.ok) {
      // Publish to make SEO fields live
      await fetch(`${API_BASE}/admin/cms/pages/${page.id}/publish`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      console.log(`✅ ${page.slug}`);
      updated++;
    } else {
      console.log(`❌ ${page.slug}: ${res.status} ${await res.text()}`);
    }
  }

  console.log(`\nDone: ${updated} updated, ${skipped} skipped`);
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
