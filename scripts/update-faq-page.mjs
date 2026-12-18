#!/usr/bin/env node
/**
 * One-off: update the faq-tong-hop CMS page on production to use structured
 * 'faq' blocks instead of rich-text, enabling FAQPage JSON-LD rich snippets.
 *
 * Usage: node scripts/update-faq-page.mjs
 */

const API_BASE = process.env.API_URL ?? "https://lacviet-ev-api.onrender.com/api/v1";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL ?? "admin@autonova.local";
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD ?? "Admin123!";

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

async function main() {
  const token = await login();
  console.log("Logged in OK");

  // Find the FAQ page
  const listRes = await fetch(`${API_BASE}/admin/cms/pages`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!listRes.ok) throw new Error(`List failed: ${listRes.status}`);
  const pages = await listRes.json();
  const faqPage = (Array.isArray(pages) ? pages : pages.data ?? []).find((p) => p.slug === "faq-tong-hop");
  if (!faqPage) throw new Error("FAQ page not found");
  console.log(`Found FAQ page: id=${faqPage.id}`);

  // Get full page detail
  const detailRes = await fetch(`${API_BASE}/admin/cms/pages/${faqPage.id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!detailRes.ok) throw new Error(`Detail failed: ${detailRes.status}`);
  const detail = await detailRes.json();
  console.log(`Current blocks: ${detail.blocks?.length ?? 0}`);

  // Build new blocks: keep hero, replace rich-text with faq blocks
  const newBlocks = [
    // Keep the existing hero block
    detail.blocks.find((b) => b.type === "hero") ?? {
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
      type: "faq",
      heading: "Về pin và tầm di chuyển",
      items: [
        {
          question: "Pin xe điện Lạc Việt EV được bảo hành bao lâu?",
          answer: "Pin xe điện Lạc Việt EV được bảo hành 10 năm hoặc 200.000 km tùy điều kiện nào đến trước. Nếu pin suy giảm dung lượng vượt ngưỡng cam kết trong thời gian bảo hành, pin được thay thế miễn phí.",
        },
        {
          question: "Tầm di chuyển thực tế so với công bố chênh lệch bao nhiêu?",
          answer: "Tầm di chuyển công bố được đo theo chu trình chuẩn. Thực tế phụ thuộc tốc độ, tải trọng, điều hòa và địa hình, thường đạt 80 đến 90 phần trăm con số công bố trong điều kiện hỗn hợp.",
        },
        {
          question: "Pin suy giảm dung lượng theo thời gian như thế nào?",
          answer: "Pin suy giảm dung lượng tự nhiên khoảng 2 đến 3 phần trăm mỗi năm. Bạn có thể theo dõi tình trạng pin qua màn hình xe hoặc ứng dụng di động.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Về sạc pin và chi phí",
      items: [
        {
          question: "Có những cách nào để sạc xe điện?",
          answer: "Xe điện có thể sạc tại nhà bằng bộ sạc treo tường 7,4 kW hoặc 11 kW (6 đến 8 giờ đầy pin), sạc di động qua ổ dân dụng (chậm hơn), hoặc sạc nhanh DC tại trạm công cộng (10 đến 70 phần trăm trong khoảng 30 phút).",
        },
        {
          question: "Chi phí sạc xe điện so với xe xăng như thế nào?",
          answer: "Chi phí sạc tại nhà khoảng 200 đến 300 đồng mỗi km, rẻ hơn nhiều so với xăng. Chi phí điện sạc tại nhà tính theo giá điện sinh hoạt bậc thang; sạc qua đêm thường rơi vào bậc giá thấp hơn.",
        },
        {
          question: "Lắp đặt sạc tại nhà có mất phí không?",
          answer: "Lắp đặt sạc treo tường tại nhà được khảo sát và lắp miễn phí với đơn xe mới, bao gồm kiểm tra công suất điện tổng, lắp cầu dao riêng và chống rò điện.",
        },
      ],
    },
    {
      type: "faq",
      heading: "Về mua xe và hậu mãi",
      items: [
        {
          question: "Quy trình mua xe điện Lạc Việt EV gồm những bước nào?",
          answer: "Quy trình mua xe gồm 4 bước: cấu hình và tạo báo giá, dự toán lăn bánh và trả góp, chọn showroom bàn giao, thanh toán cọc 10 phần trăm. Tiền cọc được hoàn đầy đủ nếu hủy trước khi xe được phân bổ.",
        },
        {
          question: "Dịch vụ hậu mãi sau khi mua xe gồm những gì?",
          answer: "Sau mua, bạn được cứu hộ miễn phí 3 năm đầu toàn quốc 24/7 qua tổng đài 1900 26 02 88, bảo dưỡng định kỳ từ 8.000 km hoặc 6 tháng tại 63 tỉnh thành.",
        },
        {
          question: "Tôi có thể hỏi thêm thông tin ở đâu?",
          answer: "Mọi thắc mắc khác, chatbot trên website hoặc tổng đài 1900 26 02 88 luôn sẵn sàng hỗ trợ bạn.",
        },
      ],
    },
  ];

  // Update the page via admin API (PATCH)
  const updateRes = await fetch(`${API_BASE}/admin/cms/pages/${faqPage.id}`, {
    method: "PATCH",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ blocks: newBlocks }),
  });

  if (!updateRes.ok) {
    throw new Error(`PATCH failed: ${updateRes.status} ${await updateRes.text()}`);
  }
  console.log("PATCH succeeded");

  // Publish if there's a publish endpoint
  const publishRes = await fetch(`${API_BASE}/admin/cms/pages/${faqPage.id}/publish`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (publishRes.ok) {
    console.log("Published OK");
  } else {
    console.log(`Publish returned ${publishRes.status} (may already be published or auto-published)`);
  }

  console.log("Done! FAQ page updated with structured faq blocks.");
}

main().catch((e) => {
  console.error("ERROR:", e.message);
  process.exit(1);
});
