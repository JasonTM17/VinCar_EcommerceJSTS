import type { CmsBlock } from '../cms/sanitizer';
import type { CatalogVehicle } from '../chat/chat-nlu';
import {
  builtinSupportFacts,
  chunkText,
  cmsBlockParagraphs,
  contentHash,
  paragraphsToChunks,
  vehicleFactSheet,
} from './rag-chunker';

const hero: CmsBlock = {
  type: 'hero',
  eyebrow: 'Hậu mãi',
  title: 'Chính sách bảo hành',
  subtitle: 'Cam kết dài hạn',
  description: 'Bảo hành 10 năm hoặc 200.000 km.',
  vehicleSlug: 'lv-sport-gt',
  image: '/assets/cars/hero-transparent/lv-sport-gt.webp',
  primaryCta: { label: 'Xem dòng xe', href: '/vehicles' },
};

const richText: CmsBlock = { type: 'rich-text', heading: 'Bảo hành pin', text: 'Pin được bảo hành 10 năm. Suy giảm vượt ngưỡng được thay miễn phí.' };
const faq: CmsBlock = {
  type: 'faq',
  heading: 'Câu hỏi thường gặp',
  items: [
    { question: 'Pin được bảo hành bao lâu?', answer: 'Pin được bảo hành 10 năm.' },
    { question: 'Đặt cọc giữ xe bao lâu?', answer: 'Giữ xe 48 giờ sau khi đặt cọc thành công.' },
  ],
};
const image: CmsBlock = { type: 'image', url: '/img.webp', alt: 'Trạm sạc V-GREEN', caption: 'Cổng sạc 360 kW' };
const cta: CmsBlock = { type: 'cta', title: 'Đặt cọc ngay', text: 'Giữ xe 48 giờ sau khi đặt cọc thành công.', cta: { label: 'Đặt cọc', href: '/configurator' } };
const grid: CmsBlock = { type: 'vehicle-grid', heading: 'Dòng xe nổi bật', subheading: 'Đang mở bán', vehicles: [{ slug: 'lv-sport-gt', label: 'LV-Sport GT' }, { slug: 'lv-7-mpv' }] };

const vehicle: CatalogVehicle = {
  id: 'model-1',
  name: 'LV-Sport GT',
  slug: 'lv-sport-gt',
  category: 'C-SUV',
  seats: 5,
  powertrain: 'ELECTRIC',
  brand: { name: 'Lạc Việt EV' },
  segment: 'hieu-nang',
  bodyStyle: 'Coupe 2 chỗ',
  trims: [
    { name: 'Eco', basePriceVnd: 850_000_000n, rangeKm: 431, batteryKwh: '80.00', powerHp: 450, accelLabel: '3,1 giây' },
    { name: 'Plus', basePriceVnd: 999_000_000n, rangeKm: 431, batteryKwh: '90.00', powerHp: 450, accelLabel: '3,1 giây' },
  ],
};

describe('cmsBlockParagraphs', () => {
  it('extracts text from every supported block type, including each FAQ item', () => {
    const paragraphs = cmsBlockParagraphs([hero, richText, faq, image, cta, grid]);
    expect(paragraphs).toHaveLength(7);
    expect(paragraphs[0]).toContain('Chính sách bảo hành');
    expect(paragraphs[1]).toContain('Pin được bảo hành');
    expect(paragraphs[2]).toContain('Pin được bảo hành bao lâu?');
    expect(paragraphs[2]).toContain('Pin được bảo hành 10 năm.');
    expect(paragraphs[3]).toContain('Giữ xe 48 giờ');
    expect(paragraphs[4]).toContain('Cổng sạc 360 kW');
    expect(paragraphs[5]).toContain('Giữ xe 48 giờ');
    expect(paragraphs[6]).toContain('LV-Sport GT');
  });

  it('drops blocks that carry no indexable text', () => {
    const bare: CmsBlock = { type: 'image', url: '/x.webp', alt: '', caption: undefined };
    expect(cmsBlockParagraphs([bare])).toHaveLength(0);
  });
});

describe('vehicleFactSheet', () => {
  it('renders Vietnamese facts with VND grouping from catalog rows', () => {
    const sheet = vehicleFactSheet(vehicle);
    expect(sheet).toContain('LV-Sport GT — phân khúc C-SUV, 5 chỗ');
    expect(sheet).toContain('Eco giá từ 850.000.000 ₫, tầm di chuyển 431 km');
    expect(sheet).toContain('Plus giá từ 999.000.000 ₫');
    expect(sheet).toContain('Định vị: nhóm sử dụng hieu-nang (hiệu năng), kiểu dáng Coupe 2 chỗ.');
    expect(sheet).toContain('pin 80.00 kWh, công suất 450 HP, tăng tốc 3,1 giây');
  });

  it('omits optional presentation and trim details when catalog fields are absent', () => {
    const sheet = vehicleFactSheet({
      ...vehicle,
      segment: null,
      bodyStyle: null,
      trims: [{ name: 'Eco', basePriceVnd: 850_000_000n, rangeKm: 431 }],
    });
    expect(sheet).not.toContain('Định vị:');
    expect(sheet).not.toContain('công suất');
    expect(sheet).not.toContain('tăng tốc');
  });

  it('lists distinct exterior colors across trims with the lowest surcharge', () => {
    const withColors = {
      ...vehicle,
      trims: [
        {
          name: 'Eco',
          basePriceVnd: 850_000_000n,
          rangeKm: 431,
          colors: [
            { name: 'Trắng', surchargeVnd: 0n },
            { name: 'Đỏ', surchargeVnd: 15_000_000n },
          ],
        },
        {
          name: 'Plus',
          basePriceVnd: 999_000_000n,
          rangeKm: 431,
          colors: [
            { name: 'Trắng', surchargeVnd: 0n },
            { name: 'Đỏ', surchargeVnd: 20_000_000n },
            { name: 'Đen', surchargeVnd: 0n },
          ],
        },
      ],
    };
    const sheet = vehicleFactSheet(withColors);
    expect(sheet).toContain('Màu ngoại thất:');
    expect(sheet).toContain('Trắng');
    expect(sheet).toContain('Đen');
    // deduped across trims — appears exactly once, annotated with the lowest surcharge
    expect(sheet.match(/Đỏ/g)).toHaveLength(1);
    expect(sheet).toContain('Đỏ (phụ thu 15.000.000 ₫)');
  });

  it('omits the colors line when no trim carries colors', () => {
    expect(vehicleFactSheet(vehicle)).not.toContain('Màu ngoại thất');
  });
});

describe('builtinSupportFacts', () => {
  it('mirrors the SUPPORT constants instead of fabricated numbers', () => {
    const facts = builtinSupportFacts();
    expect(facts).toContain('bảo hành 10 năm');
    expect(facts).toContain('1900 26 02 88');
    expect(facts).toContain('Lạc Việt EV');
  });

  it('states the documented deposit and refund order flow without inventing per-order data', () => {
    const facts = builtinSupportFacts();
    expect(facts).toContain('10% tổng báo giá dự kiến');
    expect(facts).toContain('yêu cầu hoàn cọc ở trạng thái chờ duyệt');
  });
});

describe('chunkText', () => {
  it('keeps short text as one chunk', () => {
    expect(chunkText('Bảo hành 10 năm. Phủ 63 tỉnh thành.')).toHaveLength(1);
  });

  it('packs sentences up to the cap then starts a new chunk', () => {
    const sentence = 'Câu thứ nhất về bảo hành pin. ';
    const text = sentence.repeat(60).trim();
    const chunks = chunkText(text, 200);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) expect(chunk.length).toBeLessThanOrEqual(200);
  });

  it('splits an oversized single sentence at a word boundary', () => {
    const text = `LV ${'5 '.repeat(120)}Plus`;
    const chunks = chunkText(text, 100);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(100);
      expect(chunk.startsWith('5') || chunk.includes('LV') || chunk.includes('Plus')).toBe(true);
    }
  });

  it('returns nothing for empty input', () => {
    expect(chunkText('   \n  ')).toEqual([]);
  });
});

describe('paragraphsToChunks', () => {
  it('never merges two paragraphs into one chunk', () => {
    const chunks = paragraphsToChunks(['Bảo hành pin 10 năm.', 'Đặt cọc giữ xe 48 giờ.']);
    expect(chunks).toEqual(['Bảo hành pin 10 năm.', 'Đặt cọc giữ xe 48 giờ.']);
  });

  it('deduplicates identical chunks', () => {
    const chunks = paragraphsToChunks(['Giữ xe 48 giờ.', 'Giữ xe 48 giờ.']);
    expect(chunks).toEqual(['Giữ xe 48 giờ.']);
  });
});

describe('contentHash', () => {
  it('is stable and content-sensitive', () => {
    expect(contentHash('Bảo hành pin')).toBe(contentHash('Bảo hành pin'));
    expect(contentHash('Bảo hành pin')).not.toBe(contentHash('Bảo hành pin 10 năm'));
  });
});
