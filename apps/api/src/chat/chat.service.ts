import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  CHAT_EXCLUDED_MODEL_SLUGS,
  MAX_LISTED_DEALERS,
  MAX_LISTED_VEHICLES,
  MAX_MESSAGE_LENGTH,
  MAX_SESSION_TITLE_LENGTH,
  MAX_SUGGESTIONS,
  MESSAGE_WINDOW,
  MessageRole,
  SUPPORT,
  formatVnd,
} from './chat.constants';
import { analyzeMessage, stripControlCharacters, type CatalogVehicle, type ChatIntent, type ChatUnderstanding } from './chat-nlu';
import { FeatureFlagService } from '../rag/feature-flag.service';
import { RagAnswerService, type RagAnswer, type RagAnswerContext } from '../rag/rag-answer.service';
import { RAG_CHAT_FLAG, RAG_CHAT_OVERRIDE_SCORE, RAG_MIN_HYBRID_SCORE } from '../rag/rag.constants';

export type ChatAction = { label: string; href: string; type?: 'primary' | 'secondary' | 'external' };
export type CompactVehicle = {
  id: string;
  slug: string;
  name: string;
  category: string;
  seats: number;
  powertrain: string;
  priceFromVnd: string | null;
  rangeUpToKm: number | null;
  href: string;
};

type ReplyPlan = {
  content: string;
  suggestions: string[];
  actions: ChatAction[];
  vehicles: CompactVehicle[];
};

type DealerSummary = { name: string; province: string; city: string; address: string; phone: string };

/**
 * Intents whose rule-based reply is already a complete answer: the catalog
 * answers with vehicle cards, GREETING with an explicit line. RAG text may only
 * replace them at the stricter confidence bar — otherwise a loosely matching
 * chunk would override an answer that is already correct.
 *
 * FALLBACK is deliberately NOT in this set: it is where genuine knowledge
 * questions without a rule cue land ("pin có bị chai không"), so it is exactly
 * where grounded retrieval must engage hardest. Noise control lives in the
 * retrieval layer itself — question-frame words ("thế nào", "bao lâu") are
 * filtered out of scoring, so off-topic text like "thời tiết hôm nay thế nào"
 * measures below the base bar and keeps the deterministic fallback line
 * without needing the strict bar to protect it.
 */
const STRICT_RAG_INTENTS: ReadonlySet<ChatIntent> = new Set<ChatIntent>([
  'PRICE',
  'RANGE',
  'SEATING',
  'COMPARISON',
  'MODEL_INFO',
  'GREETING',
]);

const CHAT_CATALOG_CACHE_TTL_MS = 30 * 1000;

/** Shown only when the catalog read itself failed and no cached rows exist:
 * answering "no models on sale" during a DB fault would be a false claim. */
const CATALOG_UNAVAILABLE_NOTE =
  'Danh mục xe đang tạm thời không tải được, bạn vui lòng thử lại sau ít phút.';

type CatalogLoad = { rows: CatalogVehicle[]; degraded: boolean };

@Injectable()
export class ChatService {
  private readonly logger = new Logger(ChatService.name);
  private catalogCache: { rows: CatalogVehicle[]; loadedAt: number } | null = null;
  private catalogLoad: Promise<CatalogLoad> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly flags: FeatureFlagService,
    private readonly rag: RagAnswerService,
  ) {}

  async postMessage(input: { sessionId?: string; message: string; pageContext?: string }, userId?: string) {
    const message = stripControlCharacters(input.message).trim().slice(0, MAX_MESSAGE_LENGTH);
    const pageContext = input.pageContext ? stripControlCharacters(input.pageContext).trim() : undefined;
    const catalogResult = await this.loadCatalog();
    const catalog = catalogResult.rows;
    let understanding: ChatUnderstanding;
    try {
      understanding = analyzeMessage(message, catalog);
    } catch (error) {
      // The deterministic parser must never 500 the chat: any parser bug
      // degrades to the fallback reply instead of escaping postMessage.
      this.logger.warn('analyzeMessage failed; using the fallback understanding', error instanceof Error ? error.stack : String(error));
      understanding = {
        intent: 'FALLBACK',
        maxBudgetVnd: undefined,
        minBudgetVnd: undefined,
        minSeats: undefined,
        minRangeKm: undefined,
        maxRangeKm: undefined,
        referencedModels: [],
      };
    }
    const pageVehicle = this.applyPageContext(pageContext, understanding, catalog);

    const dealerSummaries = understanding.intent === 'DEALERS' ? await this.loadDealers() : [];
    const reply = buildReply(understanding, catalog, dealerSummaries);
    const catalogUnavailable = catalogResult.degraded && catalog.length === 0;

    // Feature-flagged RAG path: when enabled and retrieval is confident, the
    // reply text comes from grounded knowledge (CMS Live + catalog + support
    // facts) with citations; suggestions/actions/vehicle cards from the rule
    // plan stay untouched, so turning the flag off restores the exact legacy
    // reply byte for byte.
    let ragEnabled = false;
    try {
      ragEnabled = await this.flags.isEnabled(RAG_CHAT_FLAG, process.env.RAG_CHAT_ENABLED === 'true');
    } catch {
      // The gate itself must fail closed to the deterministic reply: a
      // missing FeatureFlag table or a transient DB error never 500s chat.
      ragEnabled = false;
    }
    let ragAnswer: RagAnswer | null = null;
    // A page-focused range question already has an exact answer from the
    // server-owned catalog. Keep that answer instead of letting an unrelated
    // retrieved CMS chunk replace it; every other intent keeps the hybrid path.
    const hasExactPageRangeAnswer = pageVehicle !== null && understanding.intent === 'RANGE';
    if (ragEnabled && !hasExactPageRangeAnswer) {
      // Catalog and greeting answers are served by the rule plan, so RAG text
      // must be clearly confident to override them; support/policy questions —
      // including cue-less ones routed to FALLBACK — ground at the base bar so
      // they still get cited answers.
      const ragMinScore = STRICT_RAG_INTENTS.has(understanding.intent) ? RAG_CHAT_OVERRIDE_SCORE : RAG_MIN_HYBRID_SCORE;
      try {
        const prior = await this.loadPriorTurns(input.sessionId, userId);
        const ragContext: RagAnswerContext | undefined =
          pageVehicle || prior.length > 0
            ? {
                ...(pageVehicle ? { focusVehicle: { name: pageVehicle.name, slug: pageVehicle.slug } } : {}),
                ...(prior.length > 0 ? { prior } : {}),
              }
            : undefined;
        ragAnswer = ragContext
          ? await this.rag.answer(message, ragMinScore, ragContext)
          : await this.rag.answer(message, ragMinScore);
      } catch {
        // The answer service already never throws; this guard keeps chat
        // alive even if that contract regresses.
        ragAnswer = null;
      }
    }
    const content = ragAnswer?.content ?? (catalogUnavailable ? `${reply.content}\n\n${CATALOG_UNAVAILABLE_NOTE}` : reply.content);

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      let session = input.sessionId ? await this.findAccessibleSession(tx, input.sessionId, userId) : null;
      if (!session) {
        session = await tx.chatSession.create({
          data: {
            userId: userId ?? null,
            title: deriveTitle(message),
          },
        });
      } else if (!session.userId && userId) {
        session = await tx.chatSession.update({ where: { id: session.id }, data: { userId } });
      }

      await tx.chatMessage.create({
        data: {
          sessionId: session.id,
          role: MessageRole.USER,
          content: message,
          ...(pageContext ? { metadata: { pageContext } as Prisma.InputJsonValue } : {}),
        },
      });

      const metadata: Record<string, unknown> = {
        intent: understanding.intent,
        actions: reply.actions,
        // Full cards (not just slugs) so the storefront can re-render the
        // vehicle cards when a session history is reloaded.
        vehicles: reply.vehicles,
      };
      if (ragAnswer) {
        metadata.mode = 'rag';
        metadata.ragMode = ragAnswer.mode;
        metadata.citations = ragAnswer.citations;
      }
      const assistantMessage = await tx.chatMessage.create({
        data: {
          sessionId: session.id,
          role: MessageRole.ASSISTANT,
          content,
          metadata: metadata as unknown as Prisma.InputJsonValue,
        },
      });
      await tx.chatSession.update({ where: { id: session.id }, data: { updatedAt: new Date() } });

      return {
        sessionId: session.id,
        message: {
          id: assistantMessage.id,
          role: assistantMessage.role,
          content: assistantMessage.content,
          createdAt: assistantMessage.createdAt,
        },
        suggestions: reply.suggestions,
        actions: reply.actions,
        ...(reply.vehicles.length > 0 ? { vehicles: reply.vehicles } : {}),
        ...(ragAnswer ? { citations: ragAnswer.citations } : {}),
      };
    });
  }

  async listMessages(sessionId: string, userId?: string) {
    const session = await this.findAccessibleSession(this.prisma, sessionId, userId);
    if (!session) return { sessionId, messages: [] };
    const newestFirst = await this.prisma.chatMessage.findMany({
      where: { sessionId: session.id },
      // A message pair is written in one transaction; id breaks the millisecond
      // tie so history never flips the assistant above the question it answers.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: MESSAGE_WINDOW,
      select: { id: true, role: true, content: true, metadata: true, createdAt: true },
    });
    return { sessionId: session.id, messages: newestFirst.reverse() };
  }

  async deleteSession(sessionId: string, userId?: string) {
    const session = await this.findAccessibleSession(this.prisma, sessionId, userId);
    if (!session) return { ok: true, deleted: false };
    await this.prisma.chatSession.delete({ where: { id: session.id } });
    return { ok: true, deleted: true };
  }

  private async findAccessibleSession(client: Prisma.TransactionClient | PrismaService, sessionId: string, userId?: string) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) return null;
    const session = await client.chatSession.findUnique({ where: { id: sessionId } });
    if (!session) return null;
    if (session.userId && session.userId !== userId) return null;
    return session;
  }

  private async loadCatalog(): Promise<CatalogLoad> {
    const cached = this.catalogCache;
    if (cached && Date.now() - cached.loadedAt < CHAT_CATALOG_CACHE_TTL_MS) return { rows: cached.rows, degraded: false };
    if (!this.catalogLoad) {
      this.catalogLoad = (async () => {
        try {
          const rows = await this.prisma.vehicleModel.findMany({
            where: { status: 'PUBLISHED', slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] } },
            select: {
              id: true,
              name: true,
              slug: true,
              category: true,
              seats: true,
              powertrain: true,
              brand: { select: { name: true } },
              trims: {
                orderBy: [{ basePriceVnd: 'asc' }, { rangeKm: 'desc' }],
                select: { name: true, basePriceVnd: true, rangeKm: true },
              },
            },
            orderBy: { slug: 'asc' },
          });
          this.catalogCache = { rows, loadedAt: Date.now() };
          return { rows, degraded: false };
        } catch (error) {
          // A catalog read failure must degrade the reply, never 500 the chat
          // (the fail-closed contract). Serve the last known catalog when one
          // exists; otherwise answer with an explicit "catalog unavailable"
          // line instead of falsely claiming nothing is on sale. The TTL is
          // not refreshed, so the next request retries the read.
          this.logger.warn(
            'catalog read failed; serving the last known catalog',
            error instanceof Error ? error.stack : String(error),
          );
          return { rows: cached?.rows ?? [], degraded: true };
        } finally {
          this.catalogLoad = null;
        }
      })();
    }
    return this.catalogLoad;
  }

  private async loadDealers(): Promise<DealerSummary[]> {
    try {
      return await this.prisma.dealer.findMany({
        where: { status: 'ACTIVE' },
        select: { name: true, province: true, city: true, address: true, phone: true },
        orderBy: [{ province: 'asc' }, { city: 'asc' }, { name: 'asc' }],
        take: MAX_LISTED_DEALERS,
      });
    } catch (error) {
      // Same fail-closed rule as the catalog: a dealer read outage leaves the
      // reply without dealer cards instead of erroring the chat request.
      this.logger.warn('dealer read failed; replying without dealer cards', error instanceof Error ? error.stack : String(error));
      return [];
    }
  }

  private applyPageContext(
    pageContext: string | undefined,
    understanding: ChatUnderstanding,
    catalog: CatalogVehicle[],
  ): CatalogVehicle | null {
    if (!pageContext || understanding.referencedModels.length > 0) return null;
    const match = /\/vehicles\/([a-z0-9-]+)/i.exec(pageContext);
    if (!match) return null;
    const vehicle = catalog.find((entry) => entry.slug === match[1].toLowerCase());
    if (!vehicle) return null;
    understanding.referencedModels.push(vehicle);
    if (understanding.intent === 'FALLBACK') understanding.intent = 'MODEL_INFO';
    return vehicle;
  }

  /** Last few stored turns. A read failure leaves RAG without history instead of failing the chat. */
  private async loadPriorTurns(
    sessionId: string | undefined,
    userId?: string,
  ): Promise<Array<{ role: 'USER' | 'ASSISTANT'; content: string }>> {
    if (!sessionId) return [];
    try {
      const session = await this.findAccessibleSession(this.prisma, sessionId, userId);
      if (!session) return [];
      const rows = await this.prisma.chatMessage.findMany({
        where: { sessionId: session.id, role: { in: [MessageRole.USER, MessageRole.ASSISTANT] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 4,
        select: { role: true, content: true },
      });
      return rows
        .reverse()
        .filter((row) => row.role === MessageRole.USER || row.role === MessageRole.ASSISTANT)
        .map((row) => ({
          role: row.role === MessageRole.USER ? 'USER' as const : 'ASSISTANT' as const,
          content: stripControlCharacters(row.content).trim().slice(0, 240),
        }))
        .filter((row) => row.content.length > 0);
    } catch {
      return [];
    }
  }
}

function buildReply(understanding: ChatUnderstanding, catalog: CatalogVehicle[], dealers: DealerSummary[]): ReplyPlan {
  const compactCatalog = catalog.map(compactVehicle);
  const referenced = understanding.referencedModels.map(compactVehicle);
  const matching = selectMatchingVehicles(catalog, understanding).map(compactVehicle);
  const primaryVehicles = referenced.length > 0 ? referenced : matching;
  const fallbackVehicles = primaryVehicles.length > 0 ? primaryVehicles : compactCatalog.slice(0, MAX_LISTED_VEHICLES);

  switch (understanding.intent) {
    case 'GREETING':
      return {
        content: 'Xin chào! Tôi có thể giúp anh/chị so sánh giá, tầm di chuyển, số chỗ ngồi, đặt cọc, trả góp, trạm sạc và lịch lái thử của các mẫu xe điện đang mở bán.',
        suggestions: boundedSuggestions(['Tư vấn xe dưới 700 triệu', 'So sánh LV-Sport GT và LV-7 MPV', 'Xe nào có 7 chỗ?', 'Đặt lịch lái thử']),
        actions: [{ label: 'Xem toàn bộ dòng xe', href: '/vehicles', type: 'primary' }],
        vehicles: [],
      };
    case 'PRICE': {
      const vehicles = primaryVehicles.slice(0, MAX_LISTED_VEHICLES);
      if (vehicles.length === 0) return noMatchReply(understanding);
      return {
        content: [
          budgetPhrase(understanding),
          ...vehicles.map((vehicle) => `• ${vehicle.name}: từ ${formatOptionalVnd(vehicle.priceFromVnd)}, tầm di chuyển tối đa ${formatRange(vehicle.rangeUpToKm)}.`),
          'Giá trên là giá niêm yết cơ bản, chưa gồm ưu đãi theo thời điểm và chi phí lăn bánh.',
        ].join('\n'),
        suggestions: boundedSuggestions(['Dự toán giá lăn bánh', 'Tư vấn trả góp', 'So sánh các mẫu vừa nêu', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Dự toán lăn bánh', href: '/on-road', type: 'primary' },
          { label: 'Xem chi tiết xe', href: vehicles[0].href, type: 'secondary' },
        ],
        vehicles,
      };
    }
    case 'RANGE': {
      const vehicles = primaryVehicles.slice(0, MAX_LISTED_VEHICLES);
      if (vehicles.length === 0) return noMatchReply(understanding);
      return {
        content: [
          'Tầm di chuyển tối đa theo phiên bản đang công bố:',
          ...vehicles.map((vehicle) => `• ${vehicle.name}: ${formatRange(vehicle.rangeUpToKm)} cho một lần sạc, giá từ ${formatOptionalVnd(vehicle.priceFromVnd)}.`),
          'Tầm di chuyển thực tế phụ thuộc tốc độ, tải trọng, điều hòa và điều kiện đường.',
        ].join('\n'),
        suggestions: boundedSuggestions(['Xe nào chạy xa nhất?', 'So sánh tầm di chuyển và giá', 'Tìm trạm sạc gần tôi', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Pin & trạm sạc', href: '/charging', type: 'secondary' },
          { label: 'Xem chi tiết xe', href: vehicles[0].href, type: 'primary' },
        ],
        vehicles,
      };
    }
    case 'SEATING': {
      const vehicles = primaryVehicles.slice(0, MAX_LISTED_VEHICLES);
      if (vehicles.length === 0) return noMatchReply(understanding);
      return {
        content: [
          understanding.minSeats ? `Các mẫu đáp ứng nhu cầu từ ${understanding.minSeats} chỗ:` : 'Số chỗ ngồi theo từng mẫu:',
          ...vehicles.map((vehicle) => `• ${vehicle.name}: ${vehicle.seats} chỗ, giá từ ${formatOptionalVnd(vehicle.priceFromVnd)}.`),
        ].join('\n'),
        suggestions: boundedSuggestions(['Xe 7 chỗ giá bao nhiêu?', 'So sánh xe gia đình', 'Tư vấn xe dưới 1 tỷ', 'Đặt lịch lái thử']),
        actions: [{ label: 'So sánh dòng xe', href: '/compare', type: 'primary' }],
        vehicles,
      };
    }
    case 'COMPARISON': {
      const vehicles = (referenced.length >= 2 ? referenced : fallbackVehicles).slice(0, MAX_LISTED_VEHICLES);
      return {
        content: [
          vehicles.length >= 2 ? 'Điểm khác biệt chính:' : 'Mẫu xe phù hợp để bắt đầu so sánh:',
          ...vehicles.map((vehicle) => `• ${vehicle.name}: ${vehicle.seats} chỗ, tầm di chuyển tối đa ${formatRange(vehicle.rangeUpToKm)}, giá từ ${formatOptionalVnd(vehicle.priceFromVnd)}.`),
          'Bảng so sánh chi tiết sẽ hiển thị đầy đủ theo phiên bản và trang bị.',
        ].join('\n'),
        suggestions: boundedSuggestions(['So sánh LV-Sport GT và LV-7 MPV', 'Xe nào phù hợp gia đình?', 'Tư vấn theo ngân sách', 'Đặt lịch lái thử']),
        actions: [{ label: 'Mở bảng so sánh', href: '/compare', type: 'primary' }],
        vehicles,
      };
    }
    case 'MODEL_INFO': {
      const vehicles = primaryVehicles.slice(0, MAX_LISTED_VEHICLES);
      if (vehicles.length === 0) return noMatchReply(understanding);
      return {
        content: [
          'Thông tin nổi bật:',
          ...vehicles.map((vehicle) => `• ${vehicle.name}: phân khúc ${vehicle.category}, ${vehicle.seats} chỗ, tầm di chuyển tối đa ${formatRange(vehicle.rangeUpToKm)}, giá từ ${formatOptionalVnd(vehicle.priceFromVnd)}.`),
        ].join('\n'),
        suggestions: boundedSuggestions(['Giá lăn bánh bao nhiêu?', 'So sánh với mẫu khác', 'Đặt cọc mẫu xe này', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Xem chi tiết xe', href: vehicles[0].href, type: 'primary' },
          { label: 'Cấu hình & đặt cọc', href: `/configurator?model=${vehicles[0].slug}`, type: 'secondary' },
        ],
        vehicles,
      };
    }
    case 'TEST_DRIVE':
      return {
        content: 'Anh/chị có thể đặt lịch lái thử trực tuyến theo showroom, ngày và khung giờ còn trống. Sau khi đặt, lịch có thể xem hoặc hủy trong mục tài khoản.',
        suggestions: boundedSuggestions(['Showroom gần tôi ở đâu?', 'Tôi nên lái thử mẫu nào?', 'Xe 7 chỗ nào phù hợp?', 'Đặt cọc sau lái thử']),
        actions: [
          { label: 'Đặt lịch lái thử', href: '/test-drive', type: 'primary' },
          { label: 'Xem showroom', href: '/dealers', type: 'secondary' },
        ],
        vehicles: referenced.slice(0, MAX_LISTED_VEHICLES),
      };
    case 'ORDER_DEPOSIT':
      return {
        content: 'Quy trình đặt xe gồm chọn mẫu xe và phiên bản, tạo báo giá, chọn showroom rồi thanh toán tiền cọc. Hệ thống hiện tính tiền cọc bằng 10% tổng báo giá dự kiến; số tiền chính xác luôn hiển thị trước khi xác nhận.',
        suggestions: boundedSuggestions(['Dự toán giá lăn bánh', 'Tư vấn trả góp', 'Chọn xe phù hợp', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Cấu hình & đặt cọc', href: '/configurator', type: 'primary' },
          { label: 'Dự toán lăn bánh', href: '/on-road', type: 'secondary' },
        ],
        vehicles: referenced.slice(0, MAX_LISTED_VEHICLES),
      };
    case 'FINANCING':
      return {
        content: 'Công cụ trả góp cho phép mô phỏng khoản trả trước, thời hạn và số tiền hằng tháng trước khi đặt xe. Kết quả là tham khảo; phương án cuối cùng phụ thuộc hồ sơ và đơn vị tài chính.',
        suggestions: boundedSuggestions(['Mô phỏng trả góp LV-Sport GT', 'Cần trả trước bao nhiêu?', 'Tư vấn xe dưới 1 tỷ', 'Đặt cọc xe']),
        actions: [{ label: 'Mô phỏng trả góp', href: '/finance', type: 'primary' }],
        vehicles: referenced.slice(0, MAX_LISTED_VEHICLES),
      };
    case 'CHARGING':
      return {
        content: `${SUPPORT.brandName} công bố mạng lưới ${SUPPORT.chargingNetwork} hơn ${SUPPORT.chargingPorts} cổng sạc trên toàn quốc. Trang Pin & Trạm sạc có thông tin về sạc nhanh, sạc tại nhà và bản đồ mạng lưới.`,
        suggestions: boundedSuggestions(['Thời gian sạc bao lâu?', 'Xe nào tầm xa nhất?', 'Tìm showroom gần tôi', 'Đặt lịch lái thử']),
        actions: [{ label: 'Pin & trạm sạc', href: '/charging', type: 'primary' }],
        vehicles: referenced.slice(0, MAX_LISTED_VEHICLES),
      };
    case 'WARRANTY':
      return {
        content: `${SUPPORT.brandName} đang công bố bảo hành ${SUPPORT.warrantyYears} năm hoặc ${SUPPORT.warrantyKm.toLocaleString('vi-VN')} km tùy điều kiện nào đến trước, cùng dịch vụ hậu mãi tại ${SUPPORT.serviceProvinces} tỉnh thành. Điều khoản chi tiết phụ thuộc mẫu xe và thời điểm mua.`,
        suggestions: boundedSuggestions(['Dịch vụ hậu mãi gồm gì?', 'Bảo hiểm xe điện thế nào?', 'Tìm showroom gần tôi', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Dịch vụ hậu mãi', href: '/services', type: 'primary' },
          { label: `Gọi ${SUPPORT.hotlineDisplay}`, href: SUPPORT.hotlineHref, type: 'external' },
        ],
        vehicles: [],
      };
    case 'PROMOTIONS':
      return {
        content: 'Lạc Việt EV thường xuyên có các chương trình ưu đãi: hỗ trợ lãi suất vay, miễn lệ phí trước bạ cho xe điện, coupon giảm giá và quà tặng phụ kiện. Ưu đãi cụ thể thay đổi theo từng thời kỳ — anh/chị xem banner trên trang chủ hoặc hỏi tôi để biết chương trình hiện hành.',
        suggestions: boundedSuggestions(['Coupon giảm giá hiện tại?', 'Ưu đãi lãi suất vay?', 'Quà tặng khi mua xe?', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Xem dòng xe', href: '/vehicles', type: 'primary' },
          { label: 'Dự toán lăn bánh', href: '/on-road', type: 'secondary' },
        ],
        vehicles: [],
      };
    case 'REGISTRATION':
      return {
        content: 'Sau khi nhận xe, anh/chị cần đăng ký biển số tại cơ quan công an nơi cư trú và đăng kiểm định kỳ. Hồ sơ gồm căn cước công dân, hợp đồng mua bán, phiếu xuất xưởng và giấy nộp lệ phí trước bạ. Hầu hết showroom Lạc Việt EV hỗ trợ thủ tục trọn gói — anh/chị hỏi nhân viên tư vấn khi ký hợp đồng.',
        suggestions: boundedSuggestions(['Lệ phí trước bạ bao nhiêu?', 'Đăng kiểm xe điện thế nào?', 'Showroom hỗ trợ thủ tục?', 'Đặt lịch lái thử']),
        actions: [
          { label: 'Tìm showroom', href: '/dealers', type: 'primary' },
          { label: 'Xem dòng xe', href: '/vehicles', type: 'secondary' },
        ],
        vehicles: [],
      };
    case 'TRADE_IN':
      return {
        content: 'Lạc Việt EV có chương trình thu cũ đổi mới: anh/chị gửi thông tin xe cũ trực tuyến, showroom thẩm định và báo giá bằng văn bản. Giá trị xe cũ được trừ trực tiếp vào báo giá xe mới — anh/chị chỉ thanh toán phần chênh lệch. Định giá minh bạch theo năm sản xuất, số km và tình trạng xe.',
        suggestions: boundedSuggestions(['Định giá xe cũ thế nào?', 'Giấy tờ cần chuẩn bị?', 'Thu cũ có mất phí không?', 'Xem dòng xe mới']),
        actions: [
          { label: 'Định giá xe cũ', href: '/trade-in', type: 'primary' },
          { label: 'Xem dòng xe', href: '/vehicles', type: 'secondary' },
        ],
        vehicles: [],
      };
    case 'REFERRAL':
      return {
        content: 'Chương trình giới thiệu bạn bè của Lạc Việt EV: anh/chị chia sẻ mã giới thiệu cho bạn bè, khi họ đặt cọc thành công cả hai bên đều nhận ưu đãi. Mã giới thiệu được nhập khi tạo đơn hàng đầu tiên. Anh/chị đăng nhập vào tài khoản để lấy mã giới thiệu riêng của mình.',
        suggestions: boundedSuggestions(['Làm sao lấy mã giới thiệu?', 'Ưu đãi giới thiệu bao nhiêu?', 'Giới thiệu nhiều người được không?', 'Tạo tài khoản']),
        actions: [
          { label: 'Đăng nhập tài khoản', href: '/login', type: 'primary' },
          { label: 'Tạo tài khoản', href: '/register', type: 'secondary' },
        ],
        vehicles: [],
      };
    case 'DEALERS': {
      const lines = dealers.length > 0
        ? dealers.map((dealer) => `• ${dealer.name} — ${dealer.address}, ${dealer.city}, ${dealer.province}. Điện thoại: ${dealer.phone}.`)
        : ['Hiện chưa có showroom hoạt động trong dữ liệu hệ thống.'];
      return {
        content: [
          'Một số showroom đang hoạt động:',
          ...lines,
          `Tổng đài hỗ trợ: ${SUPPORT.hotlineDisplay}.`,
        ].join('\n'),
        suggestions: boundedSuggestions(['Đặt lịch lái thử', 'Showroom ở Hà Nội', 'Showroom ở TP.HCM', 'Tư vấn chọn xe']),
        actions: [{ label: 'Xem tất cả showroom', href: '/dealers', type: 'primary' }],
        vehicles: [],
      };
    }
    case 'FALLBACK':
    default:
      return {
        content: 'Tôi chưa hiểu đủ ý anh/chị. Anh/chị có thể hỏi theo ngân sách, số chỗ, tầm di chuyển, tên mẫu xe, đặt cọc, trả góp, trạm sạc hoặc lịch lái thử.',
        suggestions: boundedSuggestions(['Tư vấn xe dưới 700 triệu', 'Xe 7 chỗ nào phù hợp?', 'So sánh LV-Sport GT và LV-7 MPV', 'Đặt lịch lái thử']),
        actions: [{ label: 'Nhận tư vấn chọn xe', href: '/recommend', type: 'primary' }],
        vehicles: [],
      };
  }
}

function compactVehicle(vehicle: CatalogVehicle): CompactVehicle {
  const minPrice = vehicle.trims.reduce<bigint | null>((lowest, trim) => (lowest === null || trim.basePriceVnd < lowest ? trim.basePriceVnd : lowest), null);
  const maxRange = vehicle.trims.reduce<number | null>((highest, trim) => Math.max(highest ?? 0, trim.rangeKm), null);
  return {
    id: vehicle.id,
    slug: vehicle.slug,
    name: vehicle.name,
    category: vehicle.category,
    seats: vehicle.seats,
    powertrain: vehicle.powertrain,
    priceFromVnd: minPrice?.toString() ?? null,
    rangeUpToKm: maxRange,
    href: `/vehicles/${vehicle.slug}`,
  };
}

function selectMatchingVehicles(catalog: CatalogVehicle[], understanding: ChatUnderstanding): CatalogVehicle[] {
  return catalog
    .filter((vehicle) => {
      if (understanding.minSeats !== undefined && vehicle.seats < understanding.minSeats) return false;
      const minPrice = vehicle.trims.reduce<bigint | null>((lowest, trim) => (lowest === null || trim.basePriceVnd < lowest ? trim.basePriceVnd : lowest), null);
      if (understanding.maxBudgetVnd !== undefined && (minPrice === null || minPrice > understanding.maxBudgetVnd)) return false;
      if (understanding.minBudgetVnd !== undefined && (minPrice === null || minPrice < understanding.minBudgetVnd)) return false;
      const maxRange = vehicle.trims.reduce((highest, trim) => Math.max(highest, trim.rangeKm), 0);
      if (understanding.minRangeKm !== undefined && maxRange < understanding.minRangeKm) return false;
      if (understanding.maxRangeKm !== undefined && maxRange > understanding.maxRangeKm) return false;
      return true;
    })
    .sort((a, b) => {
      const priceA = a.trims[0]?.basePriceVnd ?? 0n;
      const priceB = b.trims[0]?.basePriceVnd ?? 0n;
      if (priceA !== priceB) return priceA < priceB ? -1 : 1;
      return a.slug.localeCompare(b.slug);
    })
    .slice(0, MAX_LISTED_VEHICLES);
}

function noMatchReply(understanding: ChatUnderstanding): ReplyPlan {
  const criteria: string[] = [];
  if (understanding.maxBudgetVnd !== undefined) criteria.push(`ngân sách tối đa ${formatVnd(understanding.maxBudgetVnd)} ₫`);
  if (understanding.minBudgetVnd !== undefined) criteria.push(`ngân sách tối thiểu ${formatVnd(understanding.minBudgetVnd)} ₫`);
  if (understanding.minSeats !== undefined) criteria.push(`từ ${understanding.minSeats} chỗ`);
  if (understanding.minRangeKm !== undefined) criteria.push(`tầm di chuyển từ ${understanding.minRangeKm} km`);
  if (understanding.maxRangeKm !== undefined) criteria.push(`tầm di chuyển tối đa ${understanding.maxRangeKm} km`);
  return {
    content: `Hiện chưa có mẫu xe đang mở bán đáp ứng đủ ${criteria.join(', ') || 'tiêu chí này'}. Anh/chị có thể nới ngân sách, giảm yêu cầu tầm di chuyển hoặc để tôi gợi ý mẫu gần nhất.`,
    suggestions: boundedSuggestions(['Tư vấn xe dưới 1 tỷ', 'Xe nào chạy xa nhất?', 'Xe 7 chỗ giá bao nhiêu?', 'Đặt lịch lái thử']),
    actions: [{ label: 'Nhận tư vấn chọn xe', href: '/recommend', type: 'primary' }],
    vehicles: [],
  };
}

function budgetPhrase(understanding: ChatUnderstanding): string {
  if (understanding.maxBudgetVnd !== undefined) return `Các lựa chọn phù hợp ngân sách khoảng ${formatVnd(understanding.maxBudgetVnd)} ₫:`;
  if (understanding.minBudgetVnd !== undefined) return `Các lựa chọn từ khoảng ${formatVnd(understanding.minBudgetVnd)} ₫:`;
  return 'Giá khởi điểm của các mẫu xe phù hợp:';
}

function formatOptionalVnd(value: string | null): string {
  return value ? `${formatVnd(BigInt(value))} ₫` : 'đang cập nhật';
}

function formatRange(value: number | null): string {
  return value ? `${value.toLocaleString('vi-VN')} km` : 'đang cập nhật';
}

function boundedSuggestions(suggestions: string[]): string[] {
  return suggestions.slice(0, MAX_SUGGESTIONS);
}

function deriveTitle(message: string): string {
  const compact = message.replace(/\s+/g, ' ').trim();
  return compact.length <= MAX_SESSION_TITLE_LENGTH
    ? compact
    : `${compact.slice(0, MAX_SESSION_TITLE_LENGTH - 3)}…`;
}
