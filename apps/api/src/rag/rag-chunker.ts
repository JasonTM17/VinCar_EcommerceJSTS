import { formatVnd, SUPPORT } from '../chat/chat.constants';
import type { CatalogVehicle } from '../chat/chat-nlu';
import type { CmsBlock } from '../cms/sanitizer';
import { RAG_CHUNK_MAX_CHARS } from './rag.constants';
import { fnv1a } from './rag-embedding';

const SENTENCE_BOUNDARY = /(?<=[.!?…])\s+/;

/** Indexable plain-text lines from arbitrary strings; empty parts dropped. */
function joinLines(...parts: Array<string | undefined>): string {
  return parts
    .map((part) => (part ?? '').replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
    .join('\n');
}

/**
 * Pulls one paragraph per CMS block, so a published page becomes indexable
 * knowledge the moment it is published (CMS Live). Only sanitized block
 * shapes from cms/sanitizer ever reach here; unknown text never enters.
 */
export function cmsBlockParagraphs(blocks: readonly CmsBlock[]): string[] {
  const paragraphs: string[] = [];
  for (const block of blocks) {
    switch (block.type) {
      case 'hero':
        paragraphs.push(joinLines(block.eyebrow, block.title, block.subtitle, block.description));
        break;
      case 'rich-text':
        paragraphs.push(joinLines(block.heading, block.text));
        break;
      case 'faq':
        for (const item of block.items) {
          paragraphs.push(joinLines(block.heading, item.question, item.answer));
        }
        break;
      case 'image':
        paragraphs.push(joinLines(block.alt, block.caption));
        break;
      case 'cta':
        paragraphs.push(joinLines(block.title, block.text));
        break;
      case 'vehicle-grid':
        paragraphs.push(
          joinLines(block.heading, block.subheading, block.vehicles.map((item) => item.label ?? item.slug).join(', ')),
        );
        break;
    }
  }
  return paragraphs.filter((paragraph) => paragraph.length > 0);
}

/** Deterministic Vietnamese fact sheet; catalog rows are the source of truth. */
const SEGMENT_LABELS: Readonly<Record<string, string>> = {
  'do-thi': 'đô thị',
  'pho-thong': 'phổ thông',
  'gia-dinh': 'gia đình',
  'hieu-nang': 'hiệu năng',
  'doanh-nghiep': 'doanh nghiệp',
};

export function vehicleFactSheet(vehicle: CatalogVehicle): string {
  const trims = vehicle.trims
    .map((trim) => {
      const base = `${trim.name} giá từ ${formatVnd(trim.basePriceVnd)} ₫, tầm di chuyển ${trim.rangeKm} km`;
      const details: string[] = [];
      if (trim.batteryKwh !== undefined && trim.batteryKwh !== null) {
        details.push(`pin ${String(trim.batteryKwh)} kWh`);
      }
      if (trim.powerHp !== undefined && trim.powerHp !== null) details.push(`công suất ${trim.powerHp} HP`);
      if (trim.accelLabel) details.push(`tăng tốc ${trim.accelLabel}`);
      return details.length > 0 ? `${base} (${details.join(', ')})` : base;
    })
    .join('; ');
  // Distinct exterior colors across trims, annotated with the lowest surcharge
  // when one applies — color availability is the most common showroom question.
  const surchargeByColor = new Map<string, bigint>();
  for (const trim of vehicle.trims) {
    for (const color of trim.colors ?? []) {
      const surcharge = BigInt(color.surchargeVnd ?? 0);
      const current = surchargeByColor.get(color.name);
      if (current === undefined || surcharge < current) surchargeByColor.set(color.name, surcharge);
    }
  }
  const colors = [...surchargeByColor.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'vi'))
    .map(([name, surcharge]) => (surcharge > 0n ? `${name} (phụ thu ${formatVnd(surcharge)} ₫)` : name))
    .join(', ');
  const segmentLabel = vehicle.segment ? SEGMENT_LABELS[vehicle.segment] ?? vehicle.segment : null;
  const presentation = [
    vehicle.segment ? `nhóm sử dụng ${vehicle.segment}${segmentLabel && segmentLabel !== vehicle.segment ? ` (${segmentLabel})` : ''}` : '',
    vehicle.bodyStyle ? `kiểu dáng ${vehicle.bodyStyle}` : '',
  ].filter(Boolean).join(', ');
  return [
    `${vehicle.name} — phân khúc ${vehicle.category}, ${vehicle.seats} chỗ, vận hành ${vehicle.powertrain}, thương hiệu ${vehicle.brand.name}.`,
    presentation ? `Định vị: ${presentation}.` : '',
    trims.length > 0 ? `Các phiên bản đang mở bán: ${trims}.` : '',
    colors.length > 0 ? `Màu ngoại thất: ${colors}.` : '',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}

/** Mirrors the storefront SUPPORT facts so RAG answers stay consistent with
 * the public site; these numbers are never fabricated per reply. */
export function builtinSupportFacts(): string {
  return [
    `${SUPPORT.brandName} bảo hành ${SUPPORT.warrantyYears} năm hoặc ${SUPPORT.warrantyKm.toLocaleString('vi-VN')} km, tùy điều kiện nào đến trước.`,
    `Mạng lưới ${SUPPORT.chargingNetwork} hơn ${SUPPORT.chargingPorts} cổng sạc trên toàn quốc; dịch vụ hậu mãi tại ${SUPPORT.serviceProvinces} tỉnh thành.`,
    `Tổng đài hỗ trợ khách hàng: ${SUPPORT.hotlineDisplay}.`,
    'Quy trình đặt xe: chọn mẫu xe và phiên bản, tạo báo giá, chọn showroom rồi thanh toán tiền cọc. Tiền cọc hiện bằng 10% tổng báo giá dự kiến; số tiền chính xác luôn hiển thị trước khi xác nhận.',
    'Đơn chỉ chuyển sang trạng thái đã đặt cọc sau khi thanh toán cọc thành công; khi hủy đơn đã thanh toán cọc, hệ thống tạo yêu cầu hoàn cọc ở trạng thái chờ duyệt.',
  ].join('\n');
}

/**
 * Packs whole sentences into chunks of at most `maxChars`. An oversized
 * sentence splits at word boundaries instead of mid-word so names like
 * "LV-Urban C5" never get cut inside a citation snippet.
 */
export function chunkText(text: string, maxChars: number = RAG_CHUNK_MAX_CHARS): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length === 0) return [];
  const chunks: string[] = [];
  let current = '';
  for (const sentence of normalized.split(SENTENCE_BOUNDARY)) {
    let piece = sentence.trim();
    while (piece.length > maxChars) {
      let cut = piece.lastIndexOf(' ', maxChars);
      if (cut < Math.ceil(maxChars * 0.6)) cut = maxChars;
      chunks.push(piece.slice(0, cut).trim());
      piece = piece.slice(cut).trim();
    }
    if (piece.length === 0) continue;
    if (current.length === 0) {
      current = piece;
    } else if (current.length + 1 + piece.length <= maxChars) {
      current += ` ${piece}`;
    } else {
      chunks.push(current);
      current = piece;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

/** Chunks block paragraphs; each paragraph stays its own chunk unit so a
 * heading never detaches from the text it introduces. */
export function paragraphsToChunks(paragraphs: readonly string[]): string[] {
  const chunks: string[] = [];
  for (const paragraph of paragraphs) {
    for (const chunk of chunkText(paragraph)) {
      if (chunk.length > 0 && !chunks.includes(chunk)) chunks.push(chunk);
    }
  }
  return chunks;
}

/** Stable content fingerprint; unchanged chunks are skipped on re-index. */
export function contentHash(text: string): string {
  return fnv1a(text).toString(36);
}
