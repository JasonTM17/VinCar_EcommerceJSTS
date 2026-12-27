import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { resolveDealerId } from '../common/dealer-scope';
import { formatVndVi } from '../notifications/notification-copy';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateTradeInRequestDto, PatchTradeInRequestDto } from './dto';
import {
  TRADE_IN_CREDIT_APPLICATION_MODE,
  TRADE_IN_CREDIT_EXCESS_POLICY,
  TRADE_IN_ERRORS,
  TRADE_IN_MAX_OFFER_VND,
  type TradeInRequestStatus,
} from './trade-in.constants';

export interface AuthUser {
  sub: string;
  email: string;
  role: string;
}

const CUSTOMER_CANCELLABLE_STATUSES = ['SUBMITTED', 'REVIEWING'];
const STAFF_ASSIGNABLE_STATUSES = ['SUBMITTED', 'REVIEWING'];
const STAFF_REJECTABLE_STATUSES = ['SUBMITTED', 'REVIEWING'];

const CUSTOMER_INCLUDE = {
  dealer: { select: { id: true, name: true, province: true, city: true } },
} satisfies Prisma.TradeInRequestInclude;

const ADMIN_INCLUDE = {
  user: { select: { id: true, email: true, name: true } },
  dealer: { select: { id: true, name: true, province: true, city: true } },
} satisfies Prisma.TradeInRequestInclude;

const SELLER_INCLUDE = {
  // Seller workstations need the customer display name, not the customer's email.
  user: { select: { id: true, name: true } },
  dealer: { select: { id: true, name: true, province: true, city: true } },
} satisfies Prisma.TradeInRequestInclude;

@Injectable()
export class TradeInService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Customer submission. Photos stay as supplied http(s) URLs; binary upload/storage is outside this slice. */
  async create(userId: string, input: CreateTradeInRequestDto) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      if (input.dealerId) await this.requireActiveDealer(tx, input.dealerId);

      const request = await tx.tradeInRequest.create({
        data: {
          userId,
          dealerId: input.dealerId ?? null,
          brand: input.brand,
          model: input.model,
          year: input.year,
          mileageKm: input.mileageKm,
          plate: input.plate ?? null,
          conditionNotes: input.conditionNotes ?? null,
          photos: input.photos ?? [],
          status: 'SUBMITTED',
        },
        include: CUSTOMER_INCLUDE,
      });
      await this.audit.record(tx, {
        actorId: userId,
        action: 'TRADE_IN_SUBMITTED',
        resource: 'TradeInRequest',
        resourceId: request.id,
        meta: {
          dealerId: request.dealerId,
          brand: request.brand,
          model: request.model,
          year: request.year,
          mileageKm: request.mileageKm,
          photoCount: Array.isArray(request.photos) ? request.photos.length : 0,
        },
      });
      return request;
    });
  }

  listForUser(userId: string) {
    return this.prisma.tradeInRequest.findMany({
      where: { userId },
      include: CUSTOMER_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async cancel(userId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const request = await tx.tradeInRequest.findUnique({ where: { id }, select: { id: true, userId: true, status: true } });
      if (!request) throw new NotFoundException(TRADE_IN_ERRORS.notFound);
      if (request.userId !== userId) throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);
      if (!CUSTOMER_CANCELLABLE_STATUSES.includes(request.status)) throw new ConflictException(TRADE_IN_ERRORS.invalidState);

      // Ownership and the legal source state ride in the conditional UPDATE, so
      // a concurrent staff/customer transition can never be cancelled twice.
      const claimed = await tx.tradeInRequest.updateMany({
        where: { id, userId, status: { in: CUSTOMER_CANCELLABLE_STATUSES } },
        data: { status: 'CANCELLED' },
      });
      if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);

      await this.audit.record(tx, {
        actorId: userId,
        action: 'TRADE_IN_CANCELLED',
        resource: 'TradeInRequest',
        resourceId: id,
        meta: { from: request.status, to: 'CANCELLED' },
      });
      return tx.tradeInRequest.findUniqueOrThrow({ where: { id }, include: CUSTOMER_INCLUDE });
    });
  }

  /**
   * Customer acceptance of the staff offer. Acceptance does not consume the
   * credit by itself: a later checkout transaction claims it atomically through
   * appliedOrderId/appliedAt, and cancellation of that order releases it.
   */
  async accept(userId: string, id: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const request = await tx.tradeInRequest.findUnique({
        where: { id },
        select: { id: true, userId: true, status: true, offerVnd: true },
      });
      if (!request) throw new NotFoundException(TRADE_IN_ERRORS.notFound);
      if (request.userId !== userId) throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);
      if (request.status !== 'OFFERED' || request.offerVnd === null || request.offerVnd <= 0n) {
        throw new ConflictException(TRADE_IN_ERRORS.invalidState);
      }

      const claimed = await tx.tradeInRequest.updateMany({
        where: { id, userId, status: 'OFFERED' },
        data: { status: 'ACCEPTED' },
      });
      if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);

      await this.audit.record(tx, {
        actorId: userId,
        action: 'TRADE_IN_ACCEPTED',
        resource: 'TradeInRequest',
        resourceId: id,
        meta: {
          from: 'OFFERED',
          to: 'ACCEPTED',
          offerVnd: request.offerVnd.toString(),
          creditApplicationMode: TRADE_IN_CREDIT_APPLICATION_MODE,
          creditExcessPolicy: TRADE_IN_CREDIT_EXCESS_POLICY,
        },
      });
      return tx.tradeInRequest.findUniqueOrThrow({ where: { id }, include: CUSTOMER_INCLUDE });
    });
  }

  listForAdmin(user: AuthUser, status?: TradeInRequestStatus, dealerId?: string, page = 1, limit = 20) {
    // Giữ kiểm tra quyền đồng bộ: role sai phải ném ngay, trước khi tạo promise.
    this.requireAdmin(user);
    const pageNumber = Number.isInteger(page) && page > 0 ? page : 1;
    const pageSize = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 100) : 20;
    const where = {
      ...(status ? { status } : {}),
      ...(dealerId ? { dealerId } : {}),
    };
    // Server-side paging: a client-side page over the newest 100 made an older
    // SUBMITTED request invisible to every admin, forever.
    return Promise.all([
      this.prisma.tradeInRequest.findMany({
        where,
        include: ADMIN_INCLUDE,
        orderBy: { createdAt: 'desc' },
        skip: (pageNumber - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.tradeInRequest.count({ where }),
    ]).then(([data, total]) => ({ data, meta: { page: pageNumber, limit: pageSize, total, pages: Math.ceil(total / pageSize) } }));
  }

  async patchForAdmin(user: AuthUser, id: string, dto: PatchTradeInRequestDto) {
    this.requireAdmin(user);
    this.validatePatchPayload(dto);
    return this.applyStaffPatch(user.sub, id, dto);
  }

  async listForDealer(user: AuthUser, dealerIdQuery?: string, status?: TradeInRequestStatus) {
    const dealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    return this.prisma.tradeInRequest.findMany({
      where: {
        dealerId,
        ...(status ? { status } : {}),
      },
      include: SELLER_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async patchForDealer(user: AuthUser, id: string, dto: PatchTradeInRequestDto, dealerIdQuery?: string) {
    const scopedDealerId = await resolveDealerId(this.prisma, user, dealerIdQuery);
    this.validatePatchPayload(dto);
    // Dealer assignment is platform administration, not a dealer-local transition.
    if (dto.action === 'ASSIGN_DEALER') throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);
    return this.applyStaffPatch(user.sub, id, dto, scopedDealerId);
  }

  private requireAdmin(user: Pick<AuthUser, 'role'>) {
    // Admin surfaces in this API are fail-closed on exactly ADMIN; dealer staff use /selling.
    if (user.role !== 'ADMIN') throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);
  }

  private async requireActiveDealer(tx: Prisma.TransactionClient, dealerId: string) {
    const dealer = await tx.dealer.findUnique({ where: { id: dealerId }, select: { id: true, status: true } });
    if (!dealer || dealer.status !== 'ACTIVE') throw new BadRequestException(TRADE_IN_ERRORS.dealerInvalid);
  }

  private validatePatchPayload(dto: PatchTradeInRequestDto) {
    if (!dto || typeof dto !== 'object') throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
    const present = (value: unknown) => value !== undefined;
    if (dto.action === 'ASSIGN_DEALER') {
      if (!dto.dealerId?.trim() || present(dto.offerVnd) || present(dto.offerNote) || present(dto.reason)) {
        throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
      }
      return;
    }
    if (dto.action === 'START_REVIEW') {
      if (present(dto.dealerId) || present(dto.offerVnd) || present(dto.offerNote) || present(dto.reason)) {
        throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
      }
      return;
    }
    if (dto.action === 'MAKE_OFFER') {
      if (present(dto.dealerId) || present(dto.reason)) throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
      this.parseOfferVnd(dto.offerVnd);
      return;
    }
    if (dto.action === 'REJECT') {
      if (present(dto.dealerId) || present(dto.offerVnd) || present(dto.offerNote)) {
        throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
      }
      if (!dto.reason?.trim()) throw new BadRequestException(TRADE_IN_ERRORS.reasonRequired);
      return;
    }
    throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
  }

  private parseOfferVnd(value: string | undefined): bigint {
    if (typeof value !== 'string' || value.length > 19 || !/^\d+$/.test(value)) throw new BadRequestException(TRADE_IN_ERRORS.offerInvalid);
    const offer = BigInt(value);
    if (offer < 1n || offer > TRADE_IN_MAX_OFFER_VND) throw new BadRequestException(TRADE_IN_ERRORS.offerInvalid);
    return offer;
  }

  /**
   * Applies one dealer-local or platform-admin lifecycle mutation. Every legal
   * edge is claimed with a conditional updateMany carrying both the source
   * state and the dealer snapshot read inside the transaction, so concurrent
   * staff transitions cannot both commit the same request.
   */
  private async applyStaffPatch(actorId: string, id: string, dto: PatchTradeInRequestDto, scopedDealerId?: string) {
    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const request = await tx.tradeInRequest.findUnique({
        where: { id },
        select: { id: true, dealerId: true, status: true, userId: true, brand: true, model: true, year: true },
      });
      if (!request) throw new NotFoundException(TRADE_IN_ERRORS.notFound);
      if (scopedDealerId !== undefined && request.dealerId !== scopedDealerId) {
        throw new ForbiddenException(TRADE_IN_ERRORS.forbidden);
      }

      let auditAction: string;
      let auditMeta: Prisma.InputJsonValue;
      let customerNotification: { type: string; title: string; body: string } | null = null;
      if (dto.action === 'ASSIGN_DEALER') {
        if (!STAFF_ASSIGNABLE_STATUSES.includes(request.status)) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        const dealerId = dto.dealerId!.trim();
        await this.requireActiveDealer(tx, dealerId);
        const claimed = await tx.tradeInRequest.updateMany({
          where: { id, status: { in: STAFF_ASSIGNABLE_STATUSES }, dealerId: request.dealerId },
          data: { dealerId },
        });
        if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        auditAction = 'TRADE_IN_DEALER_ASSIGNED';
        auditMeta = {
          dealerId,
          previousDealerId: request.dealerId,
          from: request.status,
          to: request.status,
        };
      } else if (dto.action === 'START_REVIEW') {
        if (request.status !== 'SUBMITTED' || !request.dealerId) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        const claimed = await tx.tradeInRequest.updateMany({
          where: { id, status: 'SUBMITTED', dealerId: request.dealerId },
          data: { status: 'REVIEWING' },
        });
        if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        auditAction = 'TRADE_IN_REVIEW_STARTED';
        auditMeta = { dealerId: request.dealerId, from: 'SUBMITTED', to: 'REVIEWING' };
      } else if (dto.action === 'MAKE_OFFER') {
        if (request.status !== 'REVIEWING' || !request.dealerId) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        const offerVnd = this.parseOfferVnd(dto.offerVnd);
        const trimmedOfferNote = dto.offerNote?.trim();
        const offerNote = trimmedOfferNote ? trimmedOfferNote : null;
        const claimed = await tx.tradeInRequest.updateMany({
          where: { id, status: 'REVIEWING', dealerId: request.dealerId },
          data: { status: 'OFFERED', offerVnd, offerNote, rejectionReason: null },
        });
        if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        auditAction = 'TRADE_IN_OFFERED';
        auditMeta = {
          dealerId: request.dealerId,
          from: 'REVIEWING',
          to: 'OFFERED',
          offerVnd: offerVnd.toString(),
          creditApplicationMode: TRADE_IN_CREDIT_APPLICATION_MODE,
          creditExcessPolicy: TRADE_IN_CREDIT_EXCESS_POLICY,
        };
        customerNotification = {
          type: 'TRADE_IN_OFFERED',
          title: 'Đã có báo giá xe cũ',
          body: `Báo giá thu mua xe ${request.brand} ${request.model} ${request.year} là ${formatVndVi(offerVnd)}.`,
        };
      } else if (dto.action === 'REJECT') {
        if (!STAFF_REJECTABLE_STATUSES.includes(request.status)) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        const reason = dto.reason!.trim();
        const claimed = await tx.tradeInRequest.updateMany({
          where: { id, status: { in: STAFF_REJECTABLE_STATUSES }, dealerId: request.dealerId },
          data: { status: 'REJECTED', rejectionReason: reason, offerVnd: null, offerNote: null },
        });
        if (claimed.count === 0) throw new ConflictException(TRADE_IN_ERRORS.invalidState);
        auditAction = 'TRADE_IN_REJECTED';
        auditMeta = { dealerId: request.dealerId, from: request.status, to: 'REJECTED', reason };
        customerNotification = {
          type: 'TRADE_IN_REJECTED',
          title: 'Yêu cầu thu cũ bị từ chối',
          body: `Yêu cầu thu cũ xe ${request.brand} ${request.model} ${request.year} đã bị từ chối.`,
        };
      } else {
        throw new BadRequestException(TRADE_IN_ERRORS.actionInvalid);
      }

      await this.audit.record(tx, {
        actorId,
        action: auditAction,
        resource: 'TradeInRequest',
        resourceId: id,
        meta: auditMeta,
      });
      if (customerNotification) {
        await this.notifications.notify(
          request.userId,
          customerNotification.type,
          customerNotification.title,
          customerNotification.body,
          '/me?tab=tradein',
          tx,
        );
      }
      return tx.tradeInRequest.findUniqueOrThrow({
        where: { id },
        include: scopedDealerId === undefined ? ADMIN_INCLUDE : SELLER_INCLUDE,
      });
    });
  }
}
