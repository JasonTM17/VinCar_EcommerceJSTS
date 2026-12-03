export type EditorialIconKey =
  | 'cpu'
  | 'zap'
  | 'route'
  | 'sparkles'
  | 'shield'
  | 'package'
  | 'clock'
  | 'users'
  | 'gem'
  | 'award'
  | 'headset'
  | 'compass';

export interface EditorialTechCard {
  title: string;
  desc: string;
  img: string;
  icon: EditorialIconKey;
}

export interface EditorialBenefitItem {
  title: string;
  desc: string;
  icon: EditorialIconKey;
}

export interface VehicleEditorialProfile {
  hairlineLabel: string;
  stripTagLine1: string;
  stripTagLine2: string;
  heroEyebrow: string;
  headlineTop: string;
  headlineBottom: string;
  heroStats: [
    { value: string; label: string },
    { value: string; label: string },
    { value: string; label: string },
  ];
  designEyebrow: string;
  designTitleLine1: string;
  designTitleLine2: string;
  designDesc: string;
  detailImage: string;
  techEyebrow: string;
  techTitleLine1: string;
  techTitleLine2: string;
  techCards: [EditorialTechCard, EditorialTechCard, EditorialTechCard, EditorialTechCard];
  thirdSpecLabel: string;
  thirdSpecFallback?: string;
  benefitsEyebrow: string;
  benefitsTitleLine1: string;
  benefitsTitleLine2: string;
  benefits: [
    EditorialBenefitItem,
    EditorialBenefitItem,
    EditorialBenefitItem,
    EditorialBenefitItem,
  ];
  rearImage: string;
  colorCutouts: Record<string, string>;
  quickQuestions: [string, string, string];
}

export const VEHICLE_EDITORIAL_PROFILES: Record<string, VehicleEditorialProfile> = {
  'lv-sport-gt': {
    hairlineLabel: 'COUPÉ THỂ THAO THUẦN ĐIỆN',
    stripTagLine1: 'Hiệu năng thuần điện',
    stripTagLine2: 'Chuẩn mực tương lai',
    heroEyebrow: 'THUẦN ĐIỆN. HIỆU NĂNG. ĐẲNG CẤP.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-SPORT GT',
    heroStats: [
      { value: '3,1 giây', label: '0–100 km/h' },
      { value: '540 km', label: 'quãng đường' },
      { value: '22 phút', label: 'sạc 10–80%' },
    ],
    designEyebrow: 'NGÔN NGỮ THIẾT KẾ',
    designTitleLine1: 'THIẾT KẾ KHÔNG CHỈ ĐỂ NHÌN,',
    designTitleLine2: 'MÀ ĐỂ CẢM NHẬN',
    designDesc:
      'Mỗi đường gân dập nổi trên thân xe LV-Sport GT được điêu khắc nhằm triệt tiêu lực cản gió xuống còn 0,21 Cd. Cụm đèn LED ma trận sắc nét hòa quyện cùng cánh chia gió sợi carbon mang lại diện mạo vừa uy lực vừa thanh thoát.',
    detailImage: '/assets/cars/editorial/lv-sport-gt-detail.webp',
    techEyebrow: 'CÔNG NGHỆ & HIỆU NĂNG',
    techTitleLine1: 'TRẢI NGHIỆM LÁI ',
    techTitleLine2: 'ĐỈNH CAO',
    techCards: [
      {
        title: 'TRUYỀN ĐỘNG HAI CẦU',
        desc: 'Hệ dẫn động mô-tơ kép phân bổ mô-men xoắn tức thì, đưa bản Track tăng tốc 0–100 km/h trong 3,1 giây.',
        img: '/assets/cars/campaign/story-detail.webp',
        icon: 'cpu',
      },
      {
        title: 'SẠC NHANH 22 PHÚT',
        desc: 'Kiến trúc điện áp cao 800V cùng sạc DC 250 kW cho phép nạp từ 10% lên 80% pin chỉ trong 22 phút.',
        img: '/assets/cars/campaign/story-charging.webp',
        icon: 'zap',
      },
      {
        title: 'QUÃNG ĐƯỜNG 540 KM',
        desc: 'Bộ pin LFP thế hệ mới 82 kWh tối ưu khí động học, di chuyển liên tục tới 540 km mỗi lần sạc đầy.',
        img: '/assets/cars/campaign/story-motion.webp',
        icon: 'route',
      },
      {
        title: 'TRỢ LÝ AI TRÊN XE',
        desc: 'Buồng lái kỹ thuật số tích hợp AI tiếng Việt điều khiển giọng nói, dự báo năng lượng & đề xuất trạm sạc.',
        img: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
        icon: 'sparkles',
      },
    ],
    thirdSpecLabel: '0–100 KM/H',
    benefitsEyebrow: 'GIÁ TRỊ ĐỘC QUYỀN',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LẠC VIỆT ELECTRIC',
    benefits: [
      {
        title: 'THIẾT KẾ SANG TRỌNG',
        desc: 'Ngôn ngữ coupé hai cửa thu hút mọi ánh nhìn với khoang nội thất tối giản phủ da cao cấp.',
        icon: 'gem',
      },
      {
        title: 'HIỆU NĂNG VƯỢT TRỘI',
        desc: 'Khung gầm nhôm nguyên khối trọng tâm thấp cho độ bám đường sắc bén ở dải tốc độ cao.',
        icon: 'award',
      },
      {
        title: 'BẢO HÀNH TIN CẬY',
        desc: 'Cam kết bảo hành chính hãng 10 năm cho xe và bộ pin LFP hiệu suất cao không giới hạn km.',
        icon: 'shield',
      },
      {
        title: 'DỊCH VỤ TẬN TÂM',
        desc: 'Cứu hộ pin lưu động 24/7 và giao nhận xe bảo dưỡng tận nhà qua hệ sinh thái Lạc Việt Care.',
        icon: 'headset',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-sport-gt-rear34.webp',
    colorCutouts: {
      'sport-red': '/assets/cars/editorial/lv-sport-gt-front34.webp',
      'sport-black': '/assets/cars/editorial/lv-sport-gt-front34-black.webp',
      'sport-silver': '/assets/cars/editorial/lv-sport-gt-front34-silver.webp',
      'sport-cobalt': '/assets/cars/editorial/lv-sport-gt-front34-cobalt.webp',
    },
    quickQuestions: ['So sánh Base & Track?', 'Tính trả góp 60 tháng?', 'Thời gian sạc nhanh?'],
  },

  'lv-urban-c5': {
    hairlineLabel: 'CUV ĐÔ THỊ GẦM CAO 5 CHỖ',
    stripTagLine1: 'Gầm cao 180 mm',
    stripTagLine2: 'Linh hoạt mọi tuyến phố',
    heroEyebrow: 'LINH HOẠT. HIỆN ĐẠI. CHUẨN ĐÔ THỊ.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-URBAN C5',
    heroStats: [
      { value: '174 HP', label: 'công suất' },
      { value: '410 km', label: 'quãng đường' },
      { value: '26 phút', label: 'sạc 10–70%' },
    ],
    designEyebrow: 'KẾT CẤU CROSSOVER 5 CỬA',
    designTitleLine1: 'GẦM CAO LINH HOẠT,',
    designTitleLine2: 'CHINH PHỤC PHỐ ĐÔNG',
    designDesc:
      'Khoảng sáng gầm 180 mm kết hợp tỷ lệ thân xe 4.320 x 1.820 mm giúp LV-Urban C5 dễ dàng leo lề, vượt đường ngập nhẹ mà vẫn luồn lách gọn gàng qua giao thông nội đô đông đúc.',
    detailImage: '/assets/cars/editorial/lv-urban-c5-detail.webp',
    techEyebrow: 'TIỆN NGHI & VẬN HÀNH ĐÔ THỊ',
    techTitleLine1: 'KẾT CẤU ĐA DỤNG ',
    techTitleLine2: 'CHO NHỊP SỐNG MỚI',
    techCards: [
      {
        title: 'KHOANG LÁI 5 CHỖ RỘNG RÃI',
        desc: 'Cabin 5 chỗ thoáng đãng cùng cốp sau 425 lít và hàng ghế gập 60:40 cho mọi chuyến dã ngoại cuối tuần.',
        img: '/assets/cars/spin/lv-urban-c5-left.jpg',
        icon: 'users',
      },
      {
        title: 'SẠC NHANH DC 26 PHÚT',
        desc: 'Nạp pin từ 10% lên 70% chỉ trong 26 phút tại hệ thống VIETCHARGE, di chuyển tới 410 km mỗi lần sạc.',
        img: '/assets/cars/spin/lv-urban-c5-34left.jpg',
        icon: 'zap',
      },
      {
        title: 'GẦM CAO 180 MM ÊM ÁI',
        desc: 'Hệ thống treo độc lập tối ưu hấp thụ dao động, tự tin qua gờ giảm tốc và mưa ngập nhẹ đô thị.',
        img: '/assets/cars/spin/lv-urban-c5-34right.jpg',
        icon: 'compass',
      },
      {
        title: 'ADAS LV.2 & CAMERA 360°',
        desc: 'Giữ làn đường chủ động, cảnh báo điểm mù và camera toàn cảnh 360° giúp lùi đỗ phố hẹp an toàn.',
        img: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
        icon: 'sparkles',
      },
    ],
    thirdSpecLabel: '0–100 KM/H',
    benefitsEyebrow: 'ƯU THẾ SỞ HỮU',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LV-URBAN C5',
    benefits: [
      {
        title: 'GẦM CAO THOÁNG TẦM NHÌN',
        desc: 'Vị trí ngồi cao hơn sedan truyền thống giúp quan sát giao thông từ xa rõ ràng và nhàn nhã.',
        icon: 'compass',
      },
      {
        title: 'CHI PHÍ VẬN HÀNH SIÊU NHẸ',
        desc: 'Chi phí sạc điện chỉ khoảng 450 đ/km, tiết kiệm hơn 70% so với SUV/CUV xăng cùng phân khúc.',
        icon: 'zap',
      },
      {
        title: 'AN TOÀN ADAS CẤP ĐỘ 2',
        desc: 'Trang bị cảnh báo va chạm sớm, phanh tự động khẩn cấp và kiểm soát hành trình thích ứng.',
        icon: 'shield',
      },
      {
        title: 'BẢO HÀNH & CỨU HỘ 24/7',
        desc: 'Bảo hành pin và xe dài hạn cùng mạng lưới trạm sạc phủ khắp trung tâm thương mại.',
        icon: 'headset',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-urban-c5-rear34.webp',
    colorCutouts: {
      'c5-red': '/assets/cars/editorial/lv-urban-c5-front34.webp',
      'c5-white': '/assets/cars/editorial/lv-urban-c5-front34-white.webp',
      'c5-slate': '/assets/cars/editorial/lv-urban-c5-front34-slate.webp',
      'c5-emerald': '/assets/cars/editorial/lv-urban-c5-front34-emerald.webp',
    },
    quickQuestions: ['Gầm 180mm vượt ngập tốt không?', 'Giá lăn bánh bản Plus?', 'So sánh thuê & mua pin?'],
  },

  'lv-mini-m4': {
    hairlineLabel: 'XE ĐIỆN MINI 4 CHỖ NỘI ĐÔ',
    stripTagLine1: 'Chiều dài 3.190 mm',
    stripTagLine2: 'Đỗ gọn mọi góc phố',
    heroEyebrow: 'NHỎ GỌN. THÔNG MINH. SIÊU TIẾT KIỆM.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-MINI M4',
    heroStats: [
      { value: '215 km', label: 'quãng đường' },
      { value: '4 chỗ', label: 'thực tải 300 kg' },
      { value: '36 phút', label: 'sạc 10–70%' },
    ],
    designEyebrow: 'KẾT CẤU MICRO EV ĐÔ THỊ',
    designTitleLine1: 'BÁN KÍNH QUAY ĐẦU NHỎ,',
    designTitleLine2: 'ĐỖ GỌN MỌI GÓC PHỐ',
    designDesc:
      'Thiết kế hai tông màu mui nổi cá tính với chiều dài tổng thể chỉ 3.190 mm nhưng tối ưu trần cao thoáng đãng, chở đủ 4 người lớn cùng 300 kg thực tải cho sinh hoạt hàng ngày.',
    detailImage: '/assets/cars/editorial/lv-mini-m4-detail.webp',
    techEyebrow: 'CÔNG NGHỆ ĐÔ THỊ THỰC DỤNG',
    techTitleLine1: 'CHUYÊN GIA DI CHUYỂN ',
    techTitleLine2: 'TRONG NGÕ PHỐ',
    techCards: [
      {
        title: 'THÂN XE SIÊU GỌN 3,19 M',
        desc: 'Dễ dàng xoay xở trong ngõ nhỏ 2,5m và đỗ vừa những khoảng trống hẹp nhất tại khu trung tâm.',
        img: '/assets/cars/lv-mini-m4.jpg',
        icon: 'compass',
      },
      {
        title: 'SẠC DÂN DỤNG & DC 36 PHÚT',
        desc: 'Cắm sạc qua đêm tại nhà bằng ổ 220V hoặc sạc nhanh DC 10–70% trong 36 phút cho cả tuần đi làm.',
        img: '/assets/cars/spin/lv-mini-m4-34right.jpg',
        icon: 'zap',
      },
      {
        title: 'CABIN 4 CHỖ TẢI 300 KG',
        desc: 'Kết cấu khung thép cường lực với 4 ghế ngồi thực thụ, lý tưởng đưa đón gia đình bất kể nắng mưa.',
        img: '/assets/cars/vf3.jpg',
        icon: 'users',
      },
      {
        title: 'MÀN HÌNH SỐ & CAM LÙI',
        desc: 'Cụm đồng hồ kỹ thuật số trực quan kết hợp cảm biến lùi & phanh ABS hỗ trợ người mới cầm lái.',
        img: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
        icon: 'sparkles',
      },
    ],
    thirdSpecLabel: '0–50 KM/H',
    benefitsEyebrow: 'LỢI ÍCH THỰC TẾ',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LV-MINI M4',
    benefits: [
      {
        title: 'GIÁ SỞ HỮU DỄ TIẾP CẬN',
        desc: 'Mức giá khởi điểm từ 189 triệu đồng giúp mọi gia đình trẻ dễ dàng lên đời ô tô điện che nắng mưa.',
        icon: 'gem',
      },
      {
        title: 'ĐẬU ĐỖ LINH HOẠT MỌI NƠI',
        desc: 'Kích thước bằng một nửa SUV cỡ trung giúp giảm tối đa thời gian tìm chỗ đỗ trong nội đô.',
        icon: 'compass',
      },
      {
        title: 'PIN LFP CHỐNG CHÁY NỔ',
        desc: 'Đạt chuẩn chống nước IP67 an toàn qua vùng ngập, bảo hành chính hãng dài hạn lên tới 10 năm.',
        icon: 'shield',
      },
      {
        title: 'BẢO DƯỠNG ĐƠN GIẢN',
        desc: 'Không thay dầu nhớt, ít chi tiết hao mòn, chi phí bảo dưỡng định kỳ chỉ bằng xe tay ga cao cấp.',
        icon: 'headset',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-mini-m4-rear34.webp',
    colorCutouts: {
      'm4-champagne': '/assets/cars/editorial/lv-mini-m4-cutout.webp',
      'm4-white': '/assets/cars/editorial/lv-mini-m4-cutout-white.webp',
      'm4-sage': '/assets/cars/editorial/lv-mini-m4-cutout-sage.webp',
    },
    quickQuestions: ['Sạc điện gia đình 220V được không?', 'Bản Eco & Plus khác gì?', 'Hàng ghế sau ngồi 2 người lớn ổn không?'],
  },

  'lv-5-suv': {
    hairlineLabel: 'SUV ĐIỆN HẠNG C • 5 CHỖ AWD',
    stripTagLine1: 'Dẫn động 2 cầu 349 HP',
    stripTagLine2: 'An toàn ADAS cấp độ 2',
    heroEyebrow: 'RỘNG RÃI. BỀN BỈ. AN TOÀN VƯỢT TRỘI.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-5 SUV',
    heroStats: [
      { value: '349 HP', label: 'bản AWD' },
      { value: '431 km', label: 'chuẩn WLTP' },
      { value: '5,8 giây', label: '0–100 km/h' },
    ],
    designEyebrow: 'KIẾN TRÚC SUV GIA ĐÌNH HẠNG C',
    designTitleLine1: 'KHÔNG GIAN CHUẨN MỰC,',
    designTitleLine2: 'VỮNG VÀNG MỌI HÀNH TRÌNH',
    designDesc:
      'Kết cấu SUV 5 chỗ với trục cơ sở dài, sàn pin phẳng và trần kính toàn cảnh tối ưu sự thoáng đãng cho 5 hành khách cùng thực tải 450 kg trên những cung đường xuyên tỉnh.',
    detailImage: '/assets/cars/editorial/lv-5-suv-detail.webp',
    techEyebrow: 'SỨC MẠNH & AN TOÀN CHỦ ĐỘNG',
    techTitleLine1: 'CÔNG NGHỆ ĐỈNH CAO ',
    techTitleLine2: 'TRÊN MỌI CUNG ĐƯỜNG',
    techCards: [
      {
        title: 'DẪN ĐỘNG AWD 349 HP',
        desc: 'Hai mô-tơ độc lập trước & sau phân bổ lực kéo thông minh, tăng tốc 0–100 km/h chỉ trong 5,8 giây.',
        img: '/assets/cars/spin/lv-5-suv-34right.jpg',
        icon: 'cpu',
      },
      {
        title: 'PIN 75,3 KWH ĐẠT 431 KM',
        desc: 'Dung lượng pin khả dụng lớn chuẩn WLTP giúp gia đình thoải mái di chuyển liên tỉnh không lo ngắt quãng.',
        img: '/assets/cars/vf7.jpg',
        icon: 'route',
      },
      {
        title: 'KHOANG 5 CHỖ & TẢI 450 KG',
        desc: 'Không gian để chân hàng ghế sau rộng rãi hàng đầu phân khúc cùng khoang hành lý rộng chứa đồ cắm trại.',
        img: '/assets/cars/spin/lv-5-suv-left.jpg',
        icon: 'users',
      },
      {
        title: 'GÓI AN TOÀN ADAS LV.2',
        desc: 'Trang bị hỗ trợ giữ làn, ga tự động thích ứng ACC, phanh khẩn cấp AEB và 8 túi khí bảo vệ.',
        img: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
        icon: 'shield',
      },
    ],
    thirdSpecLabel: '0–100 KM/H',
    benefitsEyebrow: 'CHUẨN MỰC SUV ĐIỆN',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LV-5 SUV',
    benefits: [
      {
        title: 'KHÔNG GIAN GIA ĐÌNH 5 CHỖ',
        desc: 'Bệ tỳ tay rộng rãi, điều hòa 2 vùng lọc bụi mịn PM2.5 bảo vệ sức khỏe cả nhà.',
        icon: 'users',
      },
      {
        title: 'HIỆU SUẤT AWD MẠNH MẼ',
        desc: 'Vượt đèo dốc và đường trơn trượt tự tin nhờ lực kéo mô-men xoắn tức thì ở 4 bánh.',
        icon: 'award',
      },
      {
        title: 'CHỨNG NHẬN AN TOÀN 5 SAO',
        desc: 'Khung thép cường độ cao gia cố khoang pin dưới gầm chống va đập đa hướng.',
        icon: 'shield',
      },
      {
        title: 'MẠNG LƯỚI SẠC LIÊN TỈNH',
        desc: 'Tương thích trọn vẹn trạm sạc siêu nhanh VIETCHARGE dọc các tuyến cao tốc trọng điểm.',
        icon: 'headset',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-5-suv-rear34.webp',
    colorCutouts: {
      'lv5-sapphire': '/assets/cars/editorial/lv-5-suv-front34.webp',
      'lv5-silver': '/assets/cars/editorial/lv-5-suv-front34-silver.webp',
      'lv5-black': '/assets/cars/editorial/lv-5-suv-front34-black.webp',
    },
    quickQuestions: ['Eco FWD & Plus AWD khác gì?', 'Pin 75,3 kWh chạy thực tế bao xa?', 'Có gói hỗ trợ ADAS không?'],
  },

  'lv-7-mpv': {
    hairlineLabel: 'MPV ĐIỆN 7 CHỖ • 3 HÀNG GHẾ',
    stripTagLine1: '3 hàng ghế 7 chỗ',
    stripTagLine2: 'Thực tải 650 kg thương gia',
    heroEyebrow: 'RỘNG RÃI 7 CHỖ. ÊM ÁI THƯƠNG GIA.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-7 MPV',
    heroStats: [
      { value: '7 chỗ', label: '3 hàng ghế' },
      { value: '470 km', label: 'quãng đường' },
      { value: '650 kg', label: 'thực tải' },
    ],
    designEyebrow: 'KIẾN TRÚC MPV ĐA TẦNG KHÔNG GIAN',
    designTitleLine1: 'TRỌN VẸN 7 HÀNH KHÁCH,',
    designTitleLine2: 'THƯ THÁI TỪNG CHẶNG ĐƯỜNG',
    designDesc:
      'Chiều dài 4.740 mm cùng mặt sàn pin phẳng hoàn toàn tạo nên 3 hàng ghế thực thụ cho 7 người lớn kèm cửa trượt tiện lợi, tối ưu cả nhu cầu gia đình đa thế hệ lẫn xe đưa đón VIP.',
    detailImage: '/assets/cars/editorial/lv-7-mpv-detail.webp',
    techEyebrow: 'TIỆN NGHI THƯƠNG GIA 3 HÀNG GHẾ',
    techTitleLine1: 'CHUẨN MỰC MPV ',
    techTitleLine2: 'THẾ HỆ MỚI',
    techCards: [
      {
        title: '3 HÀNG GHẾ 7 CHỖ THỰC THỤ',
        desc: 'Hàng ghế thứ 2 trượt ngả độc lập chuẩn thương gia, hàng ghế 3 gập phẳng mở rộng tối đa khoang hành lý.',
        img: '/assets/cars/spin/lv-7-mpv-left.jpg',
        icon: 'users',
      },
      {
        title: 'QUÃNG ĐƯỜNG 470 KM ÊM ÁI',
        desc: 'Cabin cách âm đa lớp không tiếng ồn động cơ, đáp ứng hành trình đưa đón đường dài và du lịch.',
        img: '/assets/cars/mpv7.jpg',
        icon: 'route',
      },
      {
        title: 'KHUNG GẦM TẢI TỚI 650 KG',
        desc: 'Hệ thống treo sau đa liên kết chịu tải cao giữ xe cân bằng vững vàng ngay cả khi chở đủ 7 người và vali.',
        img: '/assets/cars/spin/lv-7-mpv-34right.jpg',
        icon: 'award',
      },
      {
        title: 'TIỆN ÍCH ĐA VÙNG THÔNG MINH',
        desc: 'Cửa gió điều hòa tới cả 3 hàng ghế, cổng sạc USB-C công suất lớn ở mọi vị trí và màn hình AI trung tâm.',
        img: '/assets/cars/editorial/lv-sport-gt-cockpit.webp',
        icon: 'sparkles',
      },
    ],
    thirdSpecLabel: '0–100 KM/H',
    benefitsEyebrow: 'LỢI THẾ MPV ĐIỆN',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LV-7 MPV',
    benefits: [
      {
        title: 'KHOANG 3 HÀNG GHẾ RỘNG NHẤT',
        desc: 'Cửa mở góc rộng 90 độ, sàn phẳng giúp người lớn tuổi và trẻ em lên xuống nhẹ nhàng.',
        icon: 'users',
      },
      {
        title: 'TĨNH LẶNG NHƯ PHÒNG CHỜ VIP',
        desc: 'Động cơ điện không rung giật giúp hành khách nghỉ ngơi, họp trực tuyến thoải mái suốt chặng.',
        icon: 'gem',
      },
      {
        title: 'TỐI ƯU VẬN HÀNH DỊCH VỤ',
        desc: 'Tiết kiệm tới 150 triệu đồng tiền nhiên liệu mỗi 100.000 km cho đơn vị lữ hành & khách sạn.',
        icon: 'clock',
      },
      {
        title: 'BẢO HÀNH PIN LFP 10 NĂM',
        desc: 'Hỗ trợ gói bảo hành đặc quyền cho khách hàng doanh nghiệp và đội xe cao cấp.',
        icon: 'shield',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-7-mpv-rear34.webp',
    colorCutouts: {
      'mpv7-ocean': '/assets/cars/editorial/lv-7-mpv-cutout.webp',
      'mpv7-black': '/assets/cars/editorial/lv-7-mpv-cutout-black.webp',
    },
    quickQuestions: ['Hàng ghế 3 người cao 1m75 ngồi ổn không?', 'Chi phí vận hành dịch vụ mỗi km?', 'So sánh Eco & Thương gia?'],
  },

  'lv-cargo-v9': {
    hairlineLabel: 'XE VAN ĐIỆN CHỞ HÀNG 900 KG',
    stripTagLine1: 'Thực tải 900 kg • 2.600L',
    stripTagLine2: 'Chạy nội thành 24/24',
    heroEyebrow: 'VẬN TẢI XANH. KHÔNG CẤM GIỜ. SIÊU TIẾT KIỆM.',
    headlineTop: 'LẠC VIỆT',
    headlineBottom: 'LV-CARGO V9',
    heroStats: [
      { value: '900 kg', label: 'thực tải hàng' },
      { value: '2.600 lít', label: 'khoang chứa' },
      { value: '240 km', label: 'quãng đường' },
    ],
    designEyebrow: 'KẾT CẤU THÙNG KÍN TỐI ƯU VẬN TẢI',
    designTitleLine1: 'CHUYÊN CHỞ BỀN BỈ 24/7,',
    designTitleLine2: 'TỐI ĐA HÓA LỢI NHUẬN',
    designDesc:
      'Khoang hàng 2.600 lít sàn thép chống trượt kết hợp cửa trượt hông và cửa hậu mở rộng giúp xếp dỡ pallet thuận tiện, đồng thời được phép lưu thông nội thành 24/24 không lo cấm tải.',
    detailImage: '/assets/cars/editorial/lv-cargo-v9-detail.webp',
    techEyebrow: 'HIỆU QUẢ VẬN TẢI THƯƠNG MẠI',
    techTitleLine1: 'GIẢI PHÁP LOGISTICS ',
    techTitleLine2: 'KHÔNG KHÍ THẢI',
    techCards: [
      {
        title: 'THÙNG HÀNG RỘNG 2.600 LÍT',
        desc: 'Chiều dài sàn chứa phẳng kết hợp tải trọng cho phép 900 kg, chở trọn hàng TMĐT, thực phẩm và vật tư.',
        img: '/assets/cars/spin/lv-cargo-v9-left.jpg',
        icon: 'package',
      },
      {
        title: 'LƯU THÔNG NỘI ĐÔ 24/24',
        desc: 'Kết cấu xe tải van nhẹ đạt chuẩn giúp xe tự do giao hàng trong giờ cao điểm không vướng lệnh cấm tải.',
        img: '/assets/cars/ec-van.jpg',
        icon: 'clock',
      },
      {
        title: 'CHẠY 240 KM & SẠC 42 PHÚT',
        desc: 'Đáp ứng trọn một ca vận tải đô thị liên tục và nạp nhanh 10–70% pin chỉ trong 42 phút nghỉ trưa.',
        img: '/assets/cars/spin/lv-cargo-v9-34right.jpg',
        icon: 'zap',
      },
      {
        title: 'CỬA TRƯỢT & CỬA ĐÔI TIỆN LỢI',
        desc: 'Bậc bốc xếp hạ thấp tối ưu sức người, hai cửa hậu tách đôi dễ mở sát vỉa hè hoặc kho bãi hẹp.',
        img: '/assets/cars/editorial/lv-cargo-v9-rear34.webp',
        icon: 'shield',
      },
    ],
    thirdSpecLabel: 'THỰC TẢI / KHOANG',
    thirdSpecFallback: '900 kg • 2.600L',
    benefitsEyebrow: 'LỢI THẾ KINH DOANH',
    benefitsTitleLine1: 'VÌ SAO CHỌN',
    benefitsTitleLine2: 'LV-CARGO V9',
    benefits: [
      {
        title: 'HOẠT ĐỘNG KHÔNG CẤM GIỜ',
        desc: 'Giao hàng xuyên suốt từ 06:00–22:00 trong nội đô Hà Nội & TP.HCM, tăng gấp đôi số chuyến/ngày.',
        icon: 'clock',
      },
      {
        title: 'CHI PHÍ ĐIỆN CHỈ BẰNG 1/5 DẦU',
        desc: 'Tiết kiệm tới 80% chi phí nhiên liệu & thay dầu định kỳ, rút ngắn thời gian hoàn vốn xuống dưới 2 năm.',
        icon: 'zap',
      },
      {
        title: 'KHUNG GẦM CHỊU TẢI 900 KG',
        desc: 'Nhíp lá chịu lực cầu sau kết hợp phanh tái sinh giúp xe xuống dốc chở nặng ổn định và bền phanh.',
        icon: 'package',
      },
      {
        title: 'HỖ TRỢ ĐỘI XE DOANH NGHIỆP',
        desc: 'Quản lý lộ trình GPS/trạng thái pin từ xa và ưu đãi trả góp lãi suất thấp cho hộ kinh doanh.',
        icon: 'headset',
      },
    ],
    rearImage: '/assets/cars/editorial/lv-cargo-v9-rear34.webp',
    colorCutouts: {
      'v9-silver': '/assets/cars/editorial/lv-cargo-v9-cutout.webp',
      'v9-white': '/assets/cars/editorial/lv-cargo-v9-cutout-white.webp',
    },
    quickQuestions: ['Xe có bị cấm giờ nội thành không?', 'Kích thước lọt lòng thùng hàng?', 'Mua lô nhiều xe có ưu đãi không?'],
  },
};
