import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { CreateOnRoadFeeRuleDto, UpdateOnRoadFeeRuleDto } from './admin-onroad-fee.dto';

const MAX_FEE_VND = 1_000_000_000_000n;

type FeeRuleRow = {
  id: string;
  province: string;
  category: string;
  feeType: string;
  amountVnd: bigint;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  createdAt: Date;
};

function serializeRule(row: FeeRuleRow, now: Date) {
  const status = row.effectiveFrom > now ? 'SCHEDULED' : row.effectiveTo !== null && row.effectiveTo <= now ? 'EXPIRED' : 'ACTIVE';
  return {
    id: row.id,
    province: row.province,
    category: row.category,
    feeType: row.feeType,
    amountVnd: row.amountVnd.toString(),
    effectiveFrom: row.effectiveFrom,
    effectiveTo: row.effectiveTo,
    status,
    createdAt: row.createdAt,
  };
}

function overlaps(existing: { effectiveFrom: Date; effectiveTo: Date | null }, start: Date, end: Date | null): boolean {
  const existingEnd = existing.effectiveTo;
  const newEndsAfterExistingStarts = end === null || end > existing.effectiveFrom;
  const existingEndsAfterNewStarts = existingEnd === null || existingEnd > start;
  return newEndsAfterExistingStarts && existingEndsAfterNewStarts;
}

@Injectable()
export class AdminOnRoadFeeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list() {
    const rows = await this.prisma.onRoadFeeRule.findMany({
      orderBy: [{ province: 'asc' }, { category: 'asc' }, { feeType: 'asc' }, { effectiveFrom: 'desc' }],
      take: 500,
    });
    const now = new Date();
    return rows.map((row) => serializeRule(row as FeeRuleRow, now));
  }

  async create(dto: CreateOnRoadFeeRuleDto, actorId?: string) {
    const province = dto.province.trim();
    if (!province) throw new BadRequestException('province must not be blank');
    const category = (dto.category ?? 'ALL').trim().toUpperCase();
    const amountVnd = this.parseAmount(dto.amountVnd);
    const effectiveFrom = new Date(dto.effectiveFrom);
    const effectiveTo = dto.effectiveTo ? new Date(dto.effectiveTo) : null;
    this.assertWindow(effectiveFrom, effectiveTo);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const siblings = await tx.onRoadFeeRule.findMany({
          where: { province, category, feeType: dto.feeType },
          select: { id: true, effectiveFrom: true, effectiveTo: true },
        });
        if (siblings.some((rule) => overlaps(rule, effectiveFrom, effectiveTo))) {
          throw new ConflictException('ONROAD_FEE_RULE_OVERLAP: Khoảng hiệu lực bị trùng với quy tắc hiện có cho cùng tỉnh, loại xe và loại phí.');
        }
        const created = await tx.onRoadFeeRule.create({
          data: {
            province,
            category,
            feeType: dto.feeType,
            amountVnd,
            effectiveFrom,
            effectiveTo,
          },
        });
        await this.audit.record(tx, {
          actorId: actorId ?? null,
          action: 'ONROAD_FEE_RULE_CREATED',
          resource: 'OnRoadFeeRule',
          resourceId: created.id,
          meta: {
            province,
            category,
            feeType: dto.feeType,
            amountVnd: amountVnd.toString(),
            effectiveFrom: effectiveFrom.toISOString(),
            effectiveTo: effectiveTo?.toISOString() ?? null,
          },
        });
        return serializeRule(created as FeeRuleRow, new Date());
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('ONROAD_FEE_RULE_DUPLICATE: Quy tắc phí đã tồn tại.');
      }
      throw error;
    }
  }

  async update(id: string, dto: UpdateOnRoadFeeRuleDto, actorId?: string) {
    if (dto.amountVnd === undefined && dto.effectiveFrom === undefined && dto.effectiveTo === undefined) {
      throw new BadRequestException('Nothing to update');
    }
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.onRoadFeeRule.findUnique({ where: { id } });
      if (!existing) throw new NotFoundException('Fee rule not found');
      const amountVnd = dto.amountVnd === undefined ? existing.amountVnd : this.parseAmount(dto.amountVnd);
      const effectiveFrom = dto.effectiveFrom === undefined ? existing.effectiveFrom : new Date(dto.effectiveFrom);
      const effectiveTo =
        dto.effectiveTo === undefined ? existing.effectiveTo : dto.effectiveTo === null ? null : new Date(dto.effectiveTo);
      this.assertWindow(effectiveFrom, effectiveTo);
      const siblings = await tx.onRoadFeeRule.findMany({
        where: { province: existing.province, category: existing.category, feeType: existing.feeType, id: { not: id } },
        select: { id: true, effectiveFrom: true, effectiveTo: true },
      });
      if (siblings.some((rule) => overlaps(rule, effectiveFrom, effectiveTo))) {
        throw new ConflictException('ONROAD_FEE_RULE_OVERLAP: Khoảng hiệu lực bị trùng với quy tắc hiện có cho cùng tỉnh, loại xe và loại phí.');
      }
      const updated = await tx.onRoadFeeRule.update({
        where: { id },
        data: { amountVnd, effectiveFrom, effectiveTo },
      });
      await this.audit.record(tx, {
        actorId: actorId ?? null,
        action: 'ONROAD_FEE_RULE_UPDATED',
        resource: 'OnRoadFeeRule',
        resourceId: id,
        meta: {
          province: existing.province,
          category: existing.category,
          feeType: existing.feeType,
          amountVnd: { from: existing.amountVnd.toString(), to: amountVnd.toString() },
          effectiveFrom: { from: existing.effectiveFrom.toISOString(), to: effectiveFrom.toISOString() },
          effectiveTo: {
            from: existing.effectiveTo?.toISOString() ?? null,
            to: effectiveTo?.toISOString() ?? null,
          },
        },
      });
      return serializeRule(updated as FeeRuleRow, new Date());
    });
  }

  private parseAmount(value: string): bigint {
    if (!/^\d+$/.test(value)) throw new BadRequestException('amountVnd must be a non-negative integer string');
    const amount = BigInt(value);
    if (amount > MAX_FEE_VND) {
      throw new BadRequestException(`amountVnd must be at most ${MAX_FEE_VND.toString()}`);
    }
    return amount;
  }

  private assertWindow(effectiveFrom: Date, effectiveTo: Date | null) {
    if (Number.isNaN(effectiveFrom.getTime()) || (effectiveTo !== null && Number.isNaN(effectiveTo.getTime()))) {
      throw new BadRequestException('effectiveFrom/effectiveTo must be valid ISO dates');
    }
    if (effectiveTo !== null && effectiveTo <= effectiveFrom) {
      throw new BadRequestException('effectiveTo must be after effectiveFrom');
    }
  }
}
