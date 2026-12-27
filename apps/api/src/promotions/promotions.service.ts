import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreatePromotionDto, UpdatePromotionDto } from './dto';
import { PROMOTION_EDITABLE_FIELDS, PROMOTION_ERRORS } from './promotions.constants';

interface Candidate {
  promotion: { id: string; code: string; name: string; discountType: string; stacking: string };
  discountVnd: bigint;
}

export interface ResolvedPromotionSet {
  promotions: Array<{ id: string; code: string; name: string; discountType: string; stacking: string; discountVnd: string }>;
  discountVnd: bigint;
}

@Injectable()
export class PromotionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreatePromotionDto, actorId?: string) {
    const startsAt = new Date(dto.startsAt);
    const endsAt = new Date(dto.endsAt);
    if (endsAt <= startsAt) throw new BadRequestException('endsAt must be after startsAt');
    const discountValue = BigInt(dto.discountValue);
    if (dto.discountType === 'PERCENTAGE' && discountValue > 10_000n) {
      throw new BadRequestException('Percentage discount must not exceed 10000 basis points (100%)');
    }
    try {
      return await this.prisma.$transaction(async (tx) => {
        const promotion = await tx.promotion.create({
          data: {
            code: dto.code,
            name: dto.name,
            description: dto.description,
            discountType: dto.discountType,
            discountValue,
            maxDiscountVnd: dto.maxDiscountVnd === undefined ? null : BigInt(dto.maxDiscountVnd),
            minVehiclePriceVnd: BigInt(dto.minVehiclePriceVnd),
            startsAt,
            endsAt,
            stacking: dto.stacking,
            models: { create: dto.modelIds.map((modelId) => ({ modelId })) },
            excludedTrims: { create: dto.excludedTrimIds.map((trimId) => ({ trimId })) },
          },
          include: { models: true, excludedTrims: true },
        });
        await this.audit.record(tx, {
          actorId: actorId ?? null,
          action: 'PROMOTION_CREATED',
          resource: 'Promotion',
          resourceId: promotion.id,
          meta: {
            code: promotion.code,
            discountType: promotion.discountType,
            discountValue: promotion.discountValue.toString(),
            maxDiscountVnd: promotion.maxDiscountVnd?.toString() ?? null,
            minVehiclePriceVnd: promotion.minVehiclePriceVnd.toString(),
          },
        });
        return promotion;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('A promotion with this code already exists');
      }
      throw error;
    }
  }

  /**
   * Full admin edit. Backward compatible with the legacy status-only PATCH:
   * a patch carrying exactly `{ status }` keeps writing the historical
   * PROMOTION_STATUS_UPDATED audit; any richer patch writes PROMOTION_UPDATED
   * with the honest before/after diff. Validation the DTO cannot express is
   * enforced here against the row read inside the transaction:
   * - the date window is validated on the MERGED values, so patching only
   *   endsAt can never silently invert a window the client did not send;
   * - relation ids must exist in the catalog, otherwise the nested writes
   *   would surface as an opaque foreign-key 500;
   * - explicit null clears only the two nullable columns (description,
   *   maxDiscountVnd) — the DTO rejects null everywhere else.
   */
  async update(id: string, dto: UpdatePromotionDto, actorId?: string) {
    const provided = PROMOTION_EDITABLE_FIELDS.filter((field) => dto[field] !== undefined);
    if (provided.length === 0) throw new BadRequestException(PROMOTION_ERRORS.nothingToUpdate);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.promotion.findUnique({
          where: { id },
          include: { models: true, excludedTrims: true },
        });
        if (!existing) throw new NotFoundException(PROMOTION_ERRORS.notFound);

        const startsAt = dto.startsAt !== undefined ? new Date(dto.startsAt) : existing.startsAt;
        const endsAt = dto.endsAt !== undefined ? new Date(dto.endsAt) : existing.endsAt;
        if (endsAt <= startsAt) throw new BadRequestException(PROMOTION_ERRORS.windowInvalid);
        const effectiveType = dto.discountType ?? existing.discountType;
        const effectiveValue = dto.discountValue !== undefined ? BigInt(dto.discountValue) : existing.discountValue;
        if (effectiveType === 'PERCENTAGE' && effectiveValue > 10_000n) {
          throw new BadRequestException('Percentage discount must not exceed 10000 basis points (100%)');
        }

        if (dto.modelIds !== undefined && dto.modelIds.length > 0) {
          const knownModels = await tx.vehicleModel.count({ where: { id: { in: dto.modelIds } } });
          if (knownModels !== dto.modelIds.length) throw new BadRequestException(PROMOTION_ERRORS.modelsInvalid);
        }
        if (dto.excludedTrimIds !== undefined && dto.excludedTrimIds.length > 0) {
          const knownTrims = await tx.vehicleTrim.count({ where: { id: { in: dto.excludedTrimIds } } });
          if (knownTrims !== dto.excludedTrimIds.length) throw new BadRequestException(PROMOTION_ERRORS.trimsInvalid);
        }

        const data: Prisma.PromotionUpdateInput = {};
        if (dto.code !== undefined) data.code = dto.code;
        if (dto.name !== undefined) data.name = dto.name;
        if (dto.description !== undefined) data.description = dto.description;
        if (dto.discountType !== undefined) data.discountType = dto.discountType;
        if (dto.discountValue !== undefined) data.discountValue = BigInt(dto.discountValue);
        if (dto.maxDiscountVnd !== undefined) data.maxDiscountVnd = dto.maxDiscountVnd === null ? null : BigInt(dto.maxDiscountVnd);
        if (dto.minVehiclePriceVnd !== undefined) data.minVehiclePriceVnd = BigInt(dto.minVehiclePriceVnd);
        if (dto.startsAt !== undefined) data.startsAt = startsAt;
        if (dto.endsAt !== undefined) data.endsAt = endsAt;
        if (dto.stacking !== undefined) data.stacking = dto.stacking;
        if (dto.status !== undefined) data.status = dto.status;

        if (Object.keys(data).length > 0) {
          await tx.promotion.update({ where: { id }, data });
        }

        if (dto.modelIds !== undefined) {
          await tx.promotionModel.deleteMany({ where: { promotionId: id } });
          if (dto.modelIds.length > 0) {
            await tx.promotionModel.createMany({ data: dto.modelIds.map((modelId) => ({ promotionId: id, modelId })) });
          }
        }
        if (dto.excludedTrimIds !== undefined) {
          await tx.promotionExcludedTrim.deleteMany({ where: { promotionId: id } });
          if (dto.excludedTrimIds.length > 0) {
            await tx.promotionExcludedTrim.createMany({ data: dto.excludedTrimIds.map((trimId) => ({ promotionId: id, trimId })) });
          }
        }

        const updated = await tx.promotion.findUniqueOrThrow({
          where: { id },
          include: { models: true, excludedTrims: true },
        });

        const statusOnly = provided.length === 1 && provided[0] === 'status';
        if (statusOnly) {
          await this.audit.record(tx, {
            actorId: actorId ?? null,
            action: 'PROMOTION_STATUS_UPDATED',
            resource: 'Promotion',
            resourceId: updated.id,
            meta: { code: updated.code, status: updated.status },
          });
        } else {
          const changes = this.diffPromotionChanges(existing, dto, { startsAt, endsAt });
          await this.audit.record(tx, {
            actorId: actorId ?? null,
            action: 'PROMOTION_UPDATED',
            resource: 'Promotion',
            resourceId: updated.id,
            meta: { code: updated.code, fields: Object.keys(changes), changes },
          });
        }
        return updated;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw new ConflictException(PROMOTION_ERRORS.codeConflict);
        if (error.code === 'P2025') throw new NotFoundException(PROMOTION_ERRORS.notFound);
      }
      throw error;
    }
  }

  /**
   * Honest before/after diff of one patch against the row read inside the
   * transaction. Money stays exact (bigint comparison, string output), dates
   * compare by epoch millis, relation sets compare order-insensitively.
   * Fields the patch omits never appear — a no-op edit yields an empty diff.
   */
  private diffPromotionChanges(
    existing: {
      code: string;
      name: string;
      description: string | null;
      discountType: string;
      discountValue: bigint;
      maxDiscountVnd: bigint | null;
      minVehiclePriceVnd: bigint;
      startsAt: Date;
      endsAt: Date;
      stacking: string;
      status: string;
      models: Array<{ modelId: string }>;
      excludedTrims: Array<{ trimId: string }>;
    },
    dto: UpdatePromotionDto,
    window: { startsAt: Date; endsAt: Date },
  ) {
    // Every recorded value is a string, null or a string array, so the diff is
    // plain JSON — the audit column never carries bigint or Date objects.
    type AuditScalar = string | null | string[];
    const changes: Record<string, { from: AuditScalar; to: AuditScalar }> = {};
    const record = (field: string, from: AuditScalar, to: AuditScalar) => {
      changes[field] = { from, to };
    };

    if (dto.code !== undefined && dto.code !== existing.code) record('code', existing.code, dto.code);
    if (dto.name !== undefined && dto.name !== existing.name) record('name', existing.name, dto.name);
    if (dto.description !== undefined && (dto.description ?? null) !== existing.description) {
      record('description', existing.description, dto.description ?? null);
    }
    if (dto.discountType !== undefined && dto.discountType !== existing.discountType) {
      record('discountType', existing.discountType, dto.discountType);
    }
    if (dto.discountValue !== undefined && BigInt(dto.discountValue) !== existing.discountValue) {
      record('discountValue', existing.discountValue.toString(), BigInt(dto.discountValue).toString());
    }
    if (dto.maxDiscountVnd !== undefined) {
      const nextMax = dto.maxDiscountVnd === null ? null : BigInt(dto.maxDiscountVnd);
      if (nextMax !== existing.maxDiscountVnd) {
        record('maxDiscountVnd', existing.maxDiscountVnd?.toString() ?? null, nextMax?.toString() ?? null);
      }
    }
    if (dto.minVehiclePriceVnd !== undefined && BigInt(dto.minVehiclePriceVnd) !== existing.minVehiclePriceVnd) {
      record('minVehiclePriceVnd', existing.minVehiclePriceVnd.toString(), BigInt(dto.minVehiclePriceVnd).toString());
    }
    if (dto.startsAt !== undefined && window.startsAt.getTime() !== existing.startsAt.getTime()) {
      record('startsAt', existing.startsAt.toISOString(), window.startsAt.toISOString());
    }
    if (dto.endsAt !== undefined && window.endsAt.getTime() !== existing.endsAt.getTime()) {
      record('endsAt', existing.endsAt.toISOString(), window.endsAt.toISOString());
    }
    if (dto.stacking !== undefined && dto.stacking !== existing.stacking) record('stacking', existing.stacking, dto.stacking);
    if (dto.status !== undefined && dto.status !== existing.status) record('status', existing.status, dto.status);
    if (dto.modelIds !== undefined) {
      const before = existing.models.map((link) => link.modelId).sort();
      const after = [...dto.modelIds].sort();
      if (JSON.stringify(before) !== JSON.stringify(after)) record('modelIds', before, after);
    }
    if (dto.excludedTrimIds !== undefined) {
      const before = existing.excludedTrims.map((link) => link.trimId).sort();
      const after = [...dto.excludedTrimIds].sort();
      if (JSON.stringify(before) !== JSON.stringify(after)) record('excludedTrimIds', before, after);
    }
    return changes;
  }

  /**
   * Applies the promotion rules server-side:
   * - EXCLUSIVE campaigns never combine with each other; only the best one wins.
   * - STACKABLE campaigns combine on top of the best EXCLUSIVE campaign.
   * - An explicit code that is unknown, inactive, expired or ineligible fails loudly
   *   instead of silently falling back to another campaign.
   */
  async resolveDiscounts(input: { modelId: string; trimId: string; vehiclePriceVnd: bigint; code?: string }): Promise<ResolvedPromotionSet> {
    const now = new Date();
    const candidates = await this.prisma.promotion.findMany({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: now },
        endsAt: { gte: now },
        OR: [{ models: { some: { modelId: input.modelId } } }, { models: { none: {} } }],
      },
      include: { excludedTrims: true },
    });

    const eligible: Candidate[] = candidates
      .filter((promotion) => !promotion.excludedTrims.some((excluded) => excluded.trimId === input.trimId))
      .filter((promotion) => input.vehiclePriceVnd >= promotion.minVehiclePriceVnd)
      .map((promotion) => ({
        promotion: {
          id: promotion.id,
          code: promotion.code,
          name: promotion.name,
          discountType: promotion.discountType,
          stacking: promotion.stacking,
        },
        discountVnd: this.computeDiscount(promotion, input.vehiclePriceVnd),
      }))
      .filter((entry) => entry.discountVnd > 0n)
      .sort((a, b) => (b.discountVnd > a.discountVnd ? 1 : b.discountVnd < a.discountVnd ? -1 : 0));

    if (input.code && !eligible.some((entry) => entry.promotion.code === input.code)) {
      const exists =
        candidates.find((promotion) => promotion.code === input.code) ??
        (await this.prisma.promotion.findUnique({ where: { code: input.code } }));
      if (!exists) throw new BadRequestException(`Unknown promotion code "${input.code}"`);
      if (exists.status !== 'ACTIVE') throw new BadRequestException(`Promotion "${input.code}" is not active`);
      if (exists.startsAt > now || exists.endsAt < now) throw new BadRequestException(`Promotion "${input.code}" is not within its validity window`);
      throw new BadRequestException(`Promotion "${input.code}" does not apply to this vehicle`);
    }

    let selected: Candidate[];
    if (input.code) {
      const requested = eligible.find((entry) => entry.promotion.code === input.code)!;
      if (requested.promotion.stacking === 'STACKABLE') {
        // EXCLUSIVE campaigns never combine with each other — only the best one
        // may stack alongside the explicitly requested STACKABLE code.
        const bestExclusive = eligible.find((entry) => entry.promotion.stacking === 'EXCLUSIVE' && entry.promotion.id !== requested.promotion.id) ?? null;
        const otherStackable = eligible.filter((entry) => entry.promotion.stacking === 'STACKABLE' && entry.promotion.id !== requested.promotion.id);
        selected = [bestExclusive, requested, ...otherStackable].filter((entry): entry is Candidate => entry !== null);
      } else {
        selected = [requested];
      }
    } else {
      const bestExclusive = eligible.find((entry) => entry.promotion.stacking === 'EXCLUSIVE') ?? null;
      const stackable = eligible.filter((entry) => entry.promotion.stacking === 'STACKABLE');
      selected = bestExclusive ? [bestExclusive, ...stackable] : stackable;
    }

    const raw = selected.reduce((sum, entry) => sum + entry.discountVnd, 0n);
    const discountVnd = raw > input.vehiclePriceVnd ? input.vehiclePriceVnd : raw;

    return {
      discountVnd,
      promotions: selected.map((entry) => ({ ...entry.promotion, discountVnd: entry.discountVnd.toString() })),
    };
  }

  private computeDiscount(
    promotion: { discountType: string; discountValue: bigint; maxDiscountVnd: bigint | null },
    vehiclePriceVnd: bigint,
  ): bigint {
    const raw = promotion.discountType === 'PERCENTAGE'
      ? (vehiclePriceVnd * promotion.discountValue) / 10_000n
      : promotion.discountValue;
    if (raw <= 0n) return 0n;
    const capped = promotion.maxDiscountVnd !== null && raw > promotion.maxDiscountVnd ? promotion.maxDiscountVnd : raw;
    return capped > vehiclePriceVnd ? vehiclePriceVnd : capped;
  }
}
