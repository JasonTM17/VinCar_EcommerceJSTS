/**
 * Deterministic Vietnamese review corpus for the customer-psychology seed.
 *
 * Reviews are generated from a persona + vehicle profile + star rating, using
 * fixed Vietnamese phrase pools and a seeded PRNG. The same (email, model,
 * rating, trim) input always produces the same text, which is what makes the
 * seeder idempotent: a rerun compares the stored body to the generated body
 * and skips instead of duplicating or churning rows.
 *
 * The aspect vocabulary deliberately covers the same concepts the RAG digest
 * extracts (price, range/charging, family, service, warranty, safety, design,
 * performance, resale) so the seeded corpus produces a meaningful analysis.
 */

const STAR_WEIGHTS = [
  [5, 42],
  [4, 31],
  [3, 14],
  [2, 9],
  [1, 4],
];

/** Personas decide the opening, the concerns and the closing tone. */
export const REVIEW_PERSONAS = [
  'family',
  'commuter',
  'firstEv',
  'business',
  'tech',
  'budget',
  'enthusiast',
  'city',
];

export function hashSeed(text) {
  let h = 1779033703 ^ text.length;
  for (let i = 0; i < text.length; i += 1) {
    h = Math.imul(h ^ text.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

export function createRng(text) {
  let a = hashSeed(text);
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)];
}

function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (_match, key) => String(vars[key] ?? ''));
}

/** Weighted star rating: most demo customers are satisfied, with a real tail. */
export function ratingFor(email, modelSlug) {
  const rng = createRng(`rating|${email}|${modelSlug}`);
  const total = STAR_WEIGHTS.reduce((sum, entry) => sum + entry[1], 0);
  let cursor = rng() * total;
  for (const [rating, weight] of STAR_WEIGHTS) {
    cursor -= weight;
    if (cursor <= 0) return rating;
  }
  return 5;
}

/** Persona chosen from the vehicle's segment so a cargo van review never reads like a coupe review. */
export function personaFor(email, model) {
  const rng = createRng(`persona|${email}|${model.slug}`);
  const segment = String(model.segment ?? '').toLowerCase();
  const category = String(model.category ?? '').toLowerCase();
  let allowed = REVIEW_PERSONAS;
  if (segment === 'doanh-nghiep' || category === 'van' || category === 'pickup') allowed = ['business', 'budget', 'firstEv'];
  else if (segment === 'hieu-nang' || category === 'coupe') allowed = ['enthusiast', 'tech', 'commuter'];
  else if (segment === 'do-thi' || category === 'mini' || category === 'hatchback') allowed = ['city', 'budget', 'firstEv', 'commuter'];
  else if ((model.seats ?? 0) >= 7 || category === 'mpv') allowed = ['family', 'business', 'firstEv'];
  else allowed = ['family', 'commuter', 'firstEv', 'tech', 'budget', 'city'];
  return pick(rng, allowed);
}

/** Plausible urban/highway range from the purchased trim, never a made-up model claim. */
function realRange(trim, rng) {
  const declared = Number(trim?.rangeKm ?? 400);
  const usable = Math.max(120, Math.round((declared * (0.72 + rng() * 0.16)) / 5) * 5);
  return Math.round(usable / 5) * 5;
}

const MODEL_LEADS = [
  'Tôi đang dùng {model} bản {trim} được {months} tháng nay và muốn chia sẻ cảm nhận thật của mình.',
  'Sau {months} tháng sở hữu {model} bản {trim}, tôi ghi lại những gì hài lòng và chưa hài lòng.',
  'Đây là cảm nhận của tôi sau {months} tháng chạy {model} bản {trim} mỗi ngày.',
  'Tôi mua {model} bản {trim} được {months} tháng, dưới đây là trải nghiệm thực tế của tôi.',
];

const OPENERS = {
  family: [
    'Tôi mua {model} để đưa đón hai con nhỏ mỗi ngày, ưu tiên của tôi là an toàn và không gian chứ không phải tốc độ.',
    'Vợ chồng tôi chuyển từ một chiếc sedan xăng sang {model} vì nhà có thêm em bé thứ hai, cần chỗ ngồi rộng hơn.',
    'Gia đình tôi ba thế hệ, ông bà thỉnh thoảng về quê cùng nên tôi chọn {model} sau khi so sánh rất nhiều mẫu xe.',
    'Nhà tôi ở ngoại thành, mỗi lần đi làm hay đi học đều phải chở theo trẻ nhỏ, nên tôi đặt tiêu chí an toàn lên đầu.',
  ],
  commuter: [
    'Quãng đường đi làm của tôi khoảng 40 km mỗi ngày, nên tôi đặt tiêu chí tầm xa và chi phí sạc lên trước.',
    'Tôi đi làm xuyên nội thành mỗi ngày, kẹt xe nhiều nên tôi cần một chiếc xe điện êm và dễ lái trong phố.',
    'Trước đây tôi chạy xe xăng và tốn gần 2 triệu tiền nhiên liệu mỗi tháng, tôi chuyển sang {model} để giảm chi phí.',
    'Tôi làm việc ở trung tâm, nhà cách công ty gần 20 km, nên tôi cân nhắc {model} vì muốn giảm tiếng ồn và chi phí vận hành.',
  ],
  firstEv: [
    'Đây là chiếc xe điện đầu tiên của tôi sau gần 10 năm chạy xe xăng, nên tôi khá thận trọng trước khi xuống tiền.',
    'Tôi chưa từng sở hữu xe điện, điều khiến tôi chọn {model} là chính sách bảo hành pin và mạng lưới trạm sạc.',
    'Trước khi mua {model}, tôi đọc rất nhiều đánh giá và hỏi kỹ đại lý về pin, sạc và chi phí thay thế.',
    'Tôi chuyển sang xe điện vì muốn đi lại êm hơn, nhưng vẫn mang tâm lý lo lắng về trạm sạc và giá trị bán lại.',
  ],
  business: [
    'Công ty tôi đưa {model} vào đội xe để giao hàng nội thành, ưu tiên là chi phí vận hành và thời gian dừng xe.',
    'Tôi cần một chiếc xe chạy dịch vụ mỗi ngày, nên tôi tính kỹ chi phí sạc, bảo dưỡng và thời gian chờ.',
    'Đội xe của tôi có ba chiếc, {model} là chiếc điện đầu tiên dùng cho tuyến cố định trong thành phố.',
    'Tôi mua {model} để phục vụ công việc vận chuyển, xe phải chịu được cường độ cao và chi phí mỗi km thấp.',
  ],
  tech: [
    'Tôi là người thích thử công nghệ mới nên chọn {model} để trải nghiệm hỗ trợ lái và cập nhật phần mềm.',
    'Tôi quan tâm đến màn hình, trợ lý giọng nói và khả năng cập nhật qua mạng hơn là số liệu quảng cáo.',
    'Tôi dùng thử nhiều tính năng công nghệ trên {model} và ghi lại cảm nhận sau hai tháng sử dụng.',
    'Tôi chọn {model} vì hệ thống hỗ trợ lái và ứng dụng điện thoại, tôi muốn chiếc xe phải thông minh như điện thoại.',
  ],
  budget: [
    'Ngân sách của tôi khá chặt nên tôi cân nhắc rất lâu trước khi chọn {model}, tôi so sánh cả chi phí sạc và bảo dưỡng.',
    'Tôi chọn {model} vì gói thuê pin giúp giảm giá xe ban đầu, khoản trả góp hằng tháng vừa với thu nhập.',
    'Tôi là nhân viên văn phòng, mua xe bằng khoản vay, nên mọi chi phí ẩn đều ảnh hưởng đến quyết định của tôi.',
    'Tôi cần một chiếc xe tiết kiệm để đi làm, và {model} là phương án tôi thấy cân bằng nhất giữa giá và chi phí sạc.',
  ],
  enthusiast: [
    'Tôi mua {model} vì muốn một chiếc xe điện có cảm giác lái thật, không chỉ là phương tiện đi lại.',
    'Tôi đã chạy thử nhiều mẫu xe điện khác, cuối cùng chọn {model} vì độ ổn định và phản hồi chân ga.',
    'Cuối tuần tôi hay chạy đường đèo, nên tôi cần chiếc xe vận hành chắc chắn và không bị bồng bềnh.',
    'Tôi quan tâm đến tăng tốc, độ êm và độ chính xác của vô lăng hơn là không gian chở người.',
  ],
  city: [
    'Nhà tôi trong hẻm nhỏ, tôi cần một chiếc xe gọn để đi lại trong phố và đỗ xe dễ.',
    'Tôi đi làm quãng ngắn trong nội thành, xe nhỏ giúp tôi luồn lách và tìm chỗ đỗ dễ hơn nhiều.',
    'Tôi sống ở khu đô thị đông đúc, mỗi ngày chỉ đi khoảng 25 km nên tôi ưu tiên kích thước và sự tiện dụng.',
    'Gia đình tôi chỉ hai người, nên tôi không cần xe lớn, miễn là gọn, êm và dễ sạc tại nhà.',
  ],
};

const RANGE_PRO = [
  'Pin bản {trim} đi thực tế được khoảng {range} km trong phố, đủ cho cả tuần làm việc của tôi.',
  'Tôi sạc tại nhà vào ban đêm, sáng ra đủ dùng cả ngày, gần như không cần ghé trạm sạc nhanh.',
  'Một lần chạy đường dài hơn 200 km, tôi dừng sạc nhanh 25 phút và đi tiếp rất thoải mái.',
  'Mức tiêu thụ thực tế quanh 15 kWh/100 km, chi phí sạc rẻ hơn nhiều so với tiền xăng trước đây.',
  'Sau vài tuần tôi đã quen lịch sạc, cảm giác lo hết pin không còn như hồi mới nhận xe.',
];

const RANGE_CON = [
  'Trạm sạc nhanh ngoài tỉnh vẫn thưa, tôi phải tính trước lộ trình mỗi lần về quê.',
  'Khi trời lạnh hoặc bật điều hòa mạnh, quãng đường thực tế giảm rõ so với con số hãng công bố.',
  'Sạc tại nhà cần lắp thêm bộ sạc và kiểm tra đường điện, chi phí ban đầu tôi chưa tính trước.',
  'Có lần trạm sạc bị chiếm chỗ, tôi phải chờ gần một tiếng, khá bất tiện khi có việc gấp.',
];

const PRICE_PRO = [
  'Giá {model} cao hơn xe xăng cùng phân khúc, nhưng chi phí sạc mỗi tháng chỉ khoảng 500 nghìn, sau hai năm là hoà vốn.',
  'Tôi chọn thuê pin để giảm giá xe ban đầu, khoản trả góp hằng tháng vẫn nằm trong ngân sách.',
  'Chính sách trả góp linh hoạt, thủ tục vay nhanh, tôi chỉ cần chuẩn bị trước 30%.',
  'So với chi phí xăng và bảo dưỡng xe cũ, tổng chi phí sở hữu của {model} thấp hơn đáng kể.',
  'Giá lăn bánh được báo rõ từ đầu, tôi không gặp khoản phí ẩn nào khi nhận xe.',
];

const PRICE_CON = [
  'Giá lăn bánh vượt ngân sách ban đầu của tôi gần 80 triệu, tôi phải vay thêm.',
  'Phí đặt cọc và các khoản phụ tôi thấy hơi cao so với kỳ vọng.',
  'Giá bán cao hơn xe xăng cùng cỡ, nếu không có ưu đãi thì tôi đã chọn phương án khác.',
  'Chi phí thay pin về lâu dài vẫn là điều tôi còn do dự.',
];

const FAMILY_PRO = [
  'Không gian rộng, hai ghế sau lắp được hai ghế trẻ em mà vẫn ngồi được người lớn.',
  'Cốp để được xe đẩy gấp gọn và vài túi đồ đi siêu thị, cuối tuần đi chơi không phải chật vật.',
  'Sàn phẳng, trẻ nhỏ lên xuống dễ, ông bà cũng không phải cúi người nhiều.',
  'Hàng ghế thứ ba đủ cho người cao 1m65 ngồi một chặng 100 km, gia đình tôi rất hài lòng.',
  'Điều hòa làm lạnh nhanh cả khoang sau, các con ngồi sau không phàn nàn.',
];

const FAMILY_CON = [
  'Hàng ghế thứ ba hơi chật với người lớn, chỉ phù hợp trẻ em hoặc chặng ngắn.',
  'Cốp khi mở cả ba hàng ghế khá nhỏ, đi xa phải để đồ gọn lại.',
  'Trẻ nhỏ lên xuống hơi cao, tôi phải bế con mỗi lần.',
  'Khoang sau thiếu cửa gió riêng, mùa hè các con hơi nóng.',
];

const SERVICE_PRO = [
  'Đại lý giao xe đúng hẹn, nhân viên giải thích kỹ về sạc và bảo hành pin.',
  'Tư vấn viên theo tôi từ lúc xem xe đến khi bàn giao, không hối thúc, tôi thấy thoải mái.',
  'Khi xe gặp lỗi cảm biến, đại lý nhận sửa trong ngày và cập nhật tiến độ rõ ràng.',
  'Thủ tục đặt cọc và vay diễn ra nhanh, giấy tờ được kiểm tra trước nên tôi không phải đi lại nhiều.',
  'Bộ phận chăm sóc khách hàng gọi lại đúng hẹn, tôi không phải chờ đợi.',
];

const SERVICE_CON = [
  'Thủ tục giao xe ở đại lý chậm, tôi phải chờ gần hai tuần mới nhận được xe.',
  'Nhân viên ít cập nhật tiến độ, tôi phải chủ động gọi hỏi nhiều lần.',
  'Khi bảo dưỡng, đại lý báo thêm hạng mục không rõ lý do, tôi phải yêu cầu giải thích.',
  'Đường dây hỗ trợ cuối tuần phản hồi chậm, tôi chờ hơn một tiếng mới được kết nối.',
];

const WARRANTY_PRO = [
  'Bảo hành pin 10 năm khiến tôi yên tâm hơn hẳn khi chuyển sang xe điện.',
  'Lịch bảo dưỡng định kỳ được nhắc qua ứng dụng, tôi không bỏ lỡ lần nào.',
  'Cứu hộ 24/7 đã hỗ trợ tôi một lần hết ắc quy phụ, phản hồi trong 30 phút.',
  'Đại lý giải thích rõ điều kiện bảo hành pin trước khi tôi ký hợp đồng.',
];

const WARRANTY_CON = [
  'Điều kiện bảo hành pin còn nhiều điều khoản tôi chưa hiểu rõ, cần tư vấn thêm.',
  'Phụ tùng thay thế phải chờ đặt hàng, thời gian sửa chữa kéo dài.',
  'Tôi lo chi phí thay pin sau khi hết bảo hành vẫn còn cao.',
];

const SAFETY_PRO = [
  'Phanh tự động và cảnh báo điểm mù hoạt động ổn định, tôi thấy an toàn hơn khi đi phố đông.',
  'Xe có camera 360, đỗ xe trong hẻm hẹp dễ hơn nhiều so với xe cũ.',
  'Cảnh báo giữ làn giúp tôi tỉnh táo hơn trên đường cao tốc dài.',
  'Thân xe chắc, túi khí đủ, tôi yên tâm cho con ngồi sau.',
];

const SAFETY_CON = [
  'Cảnh báo điểm mù đôi khi báo nhầm khi trời mưa, tôi phải tắt bớt.',
  'Camera 360 ban đêm hơi nhiễu, tôi vẫn phải quan sát trực tiếp.',
  'Hệ thống phanh khẩn cấp can thiệp hơi sớm, có lần làm tôi giật mình.',
];

const DESIGN_PRO = [
  'Thiết kế ngoại thất gọn gàng, nhiều người trong cơ quan khen, tôi thấy tự tin khi đi gặp khách.',
  'Nội thất sạch sẽ, màn hình lớn dễ dùng, các nút điều khiển quen tay.',
  'Chất liệu ghế da và chi tiết trang trí tạo cảm giác cao cấp hơn giá tiền.',
  'Công nghệ hỗ trợ lái và cập nhật phần mềm qua mạng giúp xe luôn mới.',
];

const DESIGN_CON = [
  'Màn hình thỉnh thoảng khựng khi khởi động, phải chờ vài giây.',
  'Nội thất dùng nhiều nhựa cứng, chưa xứng với mức giá.',
  'Một số tính năng công nghệ phải mua gói thêm, tôi thấy hơi tiếc.',
];

const PERFORMANCE_PRO = [
  'Cảm giác lái êm, cách âm tốt, qua gờ giảm tốc không bồng bềnh.',
  'Tăng tốc tức thì, vượt xe trên cao tốc rất tự tin.',
  'Vô lăng chắc, vào cua ổn định nhờ trọng tâm thấp.',
  'Chạy đường đèo vẫn đầm, gia đình tôi không ai bị say xe.',
];

const PERFORMANCE_CON = [
  'Treo hơi cứng, đi đường xấu trong phố hơi xóc.',
  'Tiếng ồn lốp rõ khi chạy cao tốc, tôi phải tăng âm lượng nhạc.',
  'Xe nặng nên phản hồi phanh đầu hơi mềm, cần quen.',
];

const RESALE_PRO = [
  'Chính sách thu cũ đổi mới minh bạch, tôi biết trước giá trị còn lại nên yên tâm xuống tiền.',
  'Giá xe giữ khá tốt sau một năm, đại lý định giá lại cao hơn tôi nghĩ.',
];

const RESALE_CON = [
  'Tôi vẫn lo xe điện mất giá nhanh, chưa có nhiều dữ liệu bán lại.',
  'Đại lý định giá xe cũ thấp hơn kỳ vọng, tôi chưa quyết đổi.',
];

const ASPECT_POOLS = {
  range: { pro: RANGE_PRO, con: RANGE_CON },
  price: { pro: PRICE_PRO, con: PRICE_CON },
  family: { pro: FAMILY_PRO, con: FAMILY_CON },
  service: { pro: SERVICE_PRO, con: SERVICE_CON },
  warranty: { pro: WARRANTY_PRO, con: WARRANTY_CON },
  safety: { pro: SAFETY_PRO, con: SAFETY_CON },
  design: { pro: DESIGN_PRO, con: DESIGN_CON },
  performance: { pro: PERFORMANCE_PRO, con: PERFORMANCE_CON },
  resale: { pro: RESALE_PRO, con: RESALE_CON },
};

/** Which aspects a persona notices first. Service/warranty stay common to all. */
const PERSONA_ASPECTS = {
  family: ['family', 'safety', 'range', 'design', 'price', 'performance'],
  commuter: ['range', 'price', 'performance', 'design', 'safety', 'resale'],
  firstEv: ['range', 'price', 'resale', 'safety', 'design', 'performance'],
  business: ['price', 'range', 'performance', 'design', 'resale', 'safety'],
  tech: ['design', 'safety', 'performance', 'range', 'price', 'resale'],
  budget: ['price', 'range', 'resale', 'safety', 'design', 'performance'],
  enthusiast: ['performance', 'design', 'range', 'price', 'safety', 'resale'],
  city: ['design', 'range', 'price', 'safety', 'resale', 'performance'],
};

/** One personal reflection per persona: the decision-making psychology. */
const REFLECTIONS = {
  family: [
    'Điều tôi cân nhắc nhất trước khi mua là không gian đủ cho cả nhà và an toàn cho trẻ nhỏ; giờ tôi thấy lo lắng ban đầu là hợp lý nhưng đã được giải tỏa.',
    'Tôi hỏi rất kỹ về bảo hành pin và túi khí, vì với gia đình tôi chiếc xe phải bảo vệ được con trước khi nói đến tốc độ.',
    'Tôi sợ nhất là trẻ nhỏ bị say xe, nhưng độ êm và cách âm của xe khiến các con ngủ được trên đường dài.',
  ],
  commuter: [
    'Trước khi mua tôi tính chi phí sạc, phí đỗ xe và thời gian sạc, vì với tôi xe phải tiết kiệm thật chứ không chỉ đẹp.',
    'Tôi đã cân nhắc giữa xe điện và xe xăng rất lâu, cuối cùng chọn điện vì chi phí mỗi tháng thấp hơn rõ rệt.',
    'Điều tôi vẫn theo dõi là quãng đường thực tế qua từng mùa, vì tôi không muốn phải thay đổi thói quen đi làm.',
    'Nếu chỉ nhìn thông số tôi đã không chọn xe này; tôi quyết định sau khi tự tính chi phí và chạy thử hai lần.',
  ],
  firstEv: [
    'Tôi đọc nhiều bài về pin và trạm sạc trước khi xuống tiền, cảm giác hồi hộp chỉ giảm khi tôi đã sạc tại nhà vài lần.',
    'Điều làm tôi yên tâm nhất là bảo hành pin dài hạn, vì rủi ro lớn nhất trong đầu tôi là chi phí thay pin.',
    'Tôi vẫn giữ thói quen đổ xăng cũ trong vài tuần đầu, sau đó mới tin rằng lịch sạc tại nhà là đủ.',
  ],
  business: [
    'Tôi quyết định dựa trên chi phí mỗi km và thời gian xe dừng chờ sạc, không phải cảm giác lái.',
    'Với đội xe, điều quan trọng là ổn định và minh bạch chi phí; tôi theo dõi từng chuyến để biết xe có thật sự tiết kiệm.',
    'Tôi cần nhân viên vận hành không phải lo pin, nên lịch sạc được quy định rõ ngay từ đầu.',
  ],
  tech: [
    'Tôi thích thử tính năng mới, nhưng điều giữ tôi lại là phần mềm cập nhật đều và ít lỗi hơn tôi tưởng.',
    'Tôi so sánh màn hình, trợ lý giọng nói và khả năng cập nhật qua mạng với xe cũ, đây là điểm tôi quan tâm nhất.',
    'Tôi không mua vì quảng cáo, tôi mua vì các tính năng thật sự dùng được mỗi ngày.',
  ],
  budget: [
    'Tôi cân nhắc rất lâu vì sợ chi phí ẩn, sau cùng chọn thuê pin để số tiền ban đầu vừa với khả năng.',
    'Điều tôi quan tâm nhất là tổng chi phí sở hữu ba năm, không phải giá niêm yết.',
    'Tôi so sánh cả tiền điện, bảo dưỡng và bảo hiểm, vì ngân sách của tôi không cho phép phát sinh lớn.',
  ],
  enthusiast: [
    'Tôi chấp nhận đổi vài tiện nghi để lấy cảm giác lái, miễn là xe ổn định và phản hồi đúng ý.',
    'Tôi đã chạy thử ba mẫu trước khi chọn, điều tôi tìm là sự cân bằng giữa êm và chắc.',
    'Tôi quan tâm đến cách xe xử lý ở tốc độ cao hơn là màn hình hay ghế da.',
  ],
  city: [
    'Tôi cần xe nhỏ để đỗ trong hẻm, nhưng vẫn muốn đủ an toàn và tiện nghi cho hai người.',
    'Điều tôi sợ nhất là xe quá khổ, khó xoay trở; sau khi dùng tôi thấy kích thước này đúng nhu cầu.',
    'Tôi chọn xe theo cách tôi sống hằng ngày, không theo cấu hình cao nhất.',
  ],
};

/** Usage context: makes each review concrete and gives the analysis real conditions. */
const CONTEXTS = {
  family: [
    'Mỗi ngày chúng tôi đi khoảng 40-60 km, cuối tuần về quê hoặc đi siêu thị, nên tôi cần xe đủ rộng và an toàn cho trẻ nhỏ.',
    'Nhà tôi có hai người lớn và hai em bé, thỉnh thoảng chở thêm ông bà, nên tôi ưu tiên sự thoải mái hơn là cấu hình cao.',
  ],
  commuter: [
    'Cung đường của tôi gồm 60% nội thành kẹt xe và 40% cao tốc, tôi ghi lại mức tiêu thụ thực tế mỗi tuần.',
    'Tôi đi làm hai chiều mỗi ngày, tối về sạc tại nhà, nên chi phí và thời gian sạc ảnh hưởng trực tiếp đến sinh hoạt.',
  ],
  firstEv: [
    'Trước khi chuyển sang xe điện tôi đã chạy xe xăng hơn 10 năm, nên tôi so sánh từng thói quen sử dụng.',
    'Tôi sống ở chung cư, ban đầu lo nhất là chỗ sạc, sau đó mới quan tâm đến màn hình và trang bị.',
  ],
  business: [
    'Xe chạy tuyến cố định khoảng 120 km mỗi ngày, tôi cần biết chi phí mỗi km và thời gian dừng sạc thực tế.',
    'Đội xe của tôi có tài xế thay nhau, nên tôi cần quy trình sạc và bảo dưỡng rõ ràng, không phụ thuộc một người.',
  ],
  tech: [
    'Tôi dùng xe như một thiết bị công nghệ, theo dõi bản cập nhật và thử các tính năng mới mỗi tháng.',
    'Tôi thường đi phố và cao tốc, nên tôi đánh giá hệ thống hỗ trợ lái trong cả hai điều kiện.',
  ],
  budget: [
    'Tôi mua xe bằng khoản vay ba năm, nên tôi theo dõi sát từng khoản chi phí hằng tháng.',
    'Tôi đi khoảng 30 km mỗi ngày, chủ yếu trong phố, nên tôi cần xe tiết kiệm và ít phát sinh.',
  ],
  enthusiast: [
    'Tôi chạy xe mỗi cuối tuần trên đường đèo và cao tốc, nên cảm giác lái là tiêu chí đầu tiên.',
    'Tôi từng chạy xe hiệu năng, nên tôi so sánh độ chắc của khung gầm và phản hồi vô lăng.',
  ],
  city: [
    'Tôi đi khoảng 25 km mỗi ngày trong nội thành, chỗ đỗ xe nhỏ nên kích thước xe rất quan trọng.',
    'Nhà tôi trong hẻm rộng khoảng 4 m, tôi phải thử xoay trở và đỗ xe trước khi quyết định.',
  ],
};

const CLOSINGS = {
  5: [
    'Tôi đã giới thiệu {model} cho đồng nghiệp và sẽ cân nhắc mua thêm cho gia đình nếu cần.',
    'Sau vài tháng dùng, tôi thấy đây là khoản đầu tư xứng đáng cho gia đình.',
    'Tôi không hối tiếc khi chọn {model}, mức độ hài lòng vượt kỳ vọng ban đầu.',
    'Nếu ai hỏi tôi có nên mua không, tôi sẽ nói có, miễn là nhu cầu của họ giống tôi.',
  ],
  4: [
    'Tổng thể tôi hài lòng, chỉ cần vài điểm nhỏ được cải thiện là hoàn hảo.',
    'Tôi thấy {model} đáng tiền, dù vẫn còn vài chi tiết chưa thật sự ưng ý.',
    'Sau hai tháng, tôi vẫn chọn {model} nếu phải quyết định lại, nhưng sẽ cân nhắc thêm trang bị.',
    'Đây là chiếc xe tốt trong tầm giá, tôi sẽ giới thiệu nếu đại lý cải thiện khâu giao xe.',
  ],
  3: [
    'Tôi thấy xe ổn nhưng chưa thuyết phục hoàn toàn, cần thêm thời gian trải nghiệm.',
    'Có điểm tôi thích và có điểm tôi chưa hài lòng, tổng thể ở mức chấp nhận được.',
    'Với mức giá này tôi kỳ vọng nhiều hơn, nên tôi sẽ chờ bản cập nhật tiếp theo.',
  ],
  2: [
    'Tôi hơi thất vọng so với kỳ vọng ban đầu, sẽ cân nhắc kỹ nếu giới thiệu cho người khác.',
    'Vấn đề lớn nhất của tôi là trải nghiệm sau bán, chiếc xe vẫn đi được nhưng niềm tin chưa cao.',
    'Nếu được chọn lại, tôi sẽ so sánh thêm vài mẫu khác trước khi xuống tiền.',
  ],
  1: [
    'Tôi không hài lòng với trải nghiệm này và đang cân nhắc các phương án khác.',
    'Tôi chia sẻ để hãng biết và cải thiện, vì với tôi trải nghiệm hiện tại chưa xứng với số tiền bỏ ra.',
  ],
};

const TITLES = {
  5: ['Rất đáng tiền cho nhu cầu của tôi', 'Hài lòng hơn mong đợi sau vài tháng', 'Chọn {model} là quyết định đúng', 'Gia đình tôi dùng hằng ngày và rất ưng'],
  4: ['Đáng tiền, còn vài điểm nhỏ cần cải thiện', 'Ổn trong tầm giá, sẽ giới thiệu cho bạn bè', '{model} đáp ứng đúng nhu cầu', 'Tốt, chỉ cần cải thiện trải nghiệm đại lý'],
  3: ['Ổn nhưng chưa thuyết phục hoàn toàn', 'Có điểm mạnh, có điểm chưa hài lòng', 'Trải nghiệm ở mức chấp nhận được'],
  2: ['Chưa xứng với kỳ vọng của tôi', 'Xe đi được nhưng dịch vụ sau bán cần cải thiện', 'Hơi thất vọng sau tháng đầu sử dụng'],
  1: ['Trải nghiệm chưa xứng với số tiền', 'Tôi sẽ cân nhắc lại lựa chọn của mình'],
};

/** Chooses which aspects are praised and which are criticized for a rating. */
function aspectPlan(rng, persona, rating) {
  const pool = PERSONA_ASPECTS[persona] ?? PERSONA_ASPECTS.commuter;
  const proCount = rating === 5 ? 4 : rating === 4 ? 3 : rating === 3 ? 2 : rating === 2 ? 1 : 0;
  const conCount = rating === 5 ? 0 : rating === 4 ? 1 : rating === 3 ? 2 : rating === 2 ? 3 : 4;
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const pros = shuffled.slice(0, proCount);
  const cons = shuffled.slice(proCount, proCount + conCount);
  return { pros, cons };
}

/**
 * Builds one review. `vars` needs model name, trim name, declared range and a
 * purchase context; `email` + `model.slug` seed the deterministic choices.
 */
export function generateReview(input) {
  const { email, model, trim, rating } = input;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error(`invalid rating ${rating}`);
  if (!email || !model?.slug || !model?.name) throw new Error('email and model are required');
  const seedKey = `review|${email}|${model.slug}|${rating}|${trim?.id ?? trim?.name ?? ''}`;
  const rng = createRng(seedKey);
  const persona = personaFor(email, model);
  const vars = {
    model: model.name,
    trim: trim?.name ?? 'Tiêu chuẩn',
    range: realRange(trim, rng),
    seats: model.seats ?? 5,
  };

  const { pros, cons } = aspectPlan(rng, persona, rating);
  const months = 2 + Math.floor(rng() * 9);
  const sentence = (aspect, kind) => {
    const base = ASPECT_POOLS[aspect][kind];
    // Seven-seat talk only applies to seven-seat models, never to a 5-seat SUV.
    const eligible = aspect === 'family' && (model.seats ?? 5) < 7
      ? base.filter((template) => !/ghế thứ ba|ba hàng ghế/.test(template))
      : base;
    return fill(pick(rng, eligible.length > 0 ? eligible : base), vars);
  };
  const opener = fill(pick(rng, OPENERS[persona]), vars);
  const lead = opener.includes(model.name) ? opener : `${fill(pick(rng, MODEL_LEADS), { ...vars, months })} ${opener}`;
  const parts = [lead];
  parts.push(fill(pick(rng, CONTEXTS[persona]), vars));
  const used = new Set();
  const add = (aspect, kind) => {
    if (used.has(aspect)) return;
    used.add(aspect);
    parts.push(sentence(aspect, kind));
  };

  if (pros[0]) add(pros[0], 'pro');
  for (let index = 1; index < pros.length; index += 1) add(pros[index], 'pro');

  if (rating <= 2) add('service', 'con');
  else if (rng() < 0.6) add('service', 'pro');
  if (rating <= 3 && cons[0]) add(cons[0], 'con');
  if (rating === 4 && cons[0]) add(cons[0], 'con');
  if (rng() < 0.45) add('warranty', rating <= 2 ? 'con' : 'pro');
  if (rating <= 2 && cons[1]) add(cons[1], 'con');
  if (rating === 3 && cons[1]) add(cons[1], 'con');
  if (rating <= 2) add('price', 'con');
  parts.push(fill(pick(rng, REFLECTIONS[persona]), vars));
  parts.push(fill(pick(rng, CLOSINGS[rating]), vars));

  const body = parts
    .filter((part) => part && part.trim().length > 0)
    .map((part) => part.trim())
    .join(' ')
    .replace(/\s+/g, ' ')
    .slice(0, 1990);

  const title = fill(pick(rng, TITLES[rating]), vars).slice(0, 120);
  return { rating, title, body };
}
