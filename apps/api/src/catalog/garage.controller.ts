import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from '../auth/auth.guard';
import { CurrentUser } from '../auth/current-user.decorator';
import { requireGrowth } from '../analytics/growth-events';
import { PrismaService } from '../prisma/prisma.service';
import { TRIM_OPTION_CATEGORY_INSURANCE } from './trim-option-categories';

type Owner = { sub: string };
const KEY_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const MAX_DRAFTS = 20;
const MAX_WATCHES = 100;

const errors = {
  selection: 'GARAGE_SELECTION_INVALID: Cấu hình không còn phù hợp. Hãy chọn lại xe và tùy chọn.',
  name: 'GARAGE_NAME_INVALID: Tên cấu hình cần từ 1 đến 60 ký tự.',
  limit: 'GARAGE_DRAFT_LIMIT: Gara đã đủ 20 cấu hình. Hãy xóa bớt trước khi lưu thêm.',
  version: 'GARAGE_VERSION_CONFLICT: Cấu hình đã thay đổi ở nơi khác. Hãy tải lại gara rồi thử lại.',
  watchUnavailable: 'PRICE_WATCH_TRIM_UNAVAILABLE: Mẫu xe này hiện không bán hoặc chưa có giá niêm yết.',
  watchLimit: 'PRICE_WATCH_LIMIT: Bạn đã theo dõi tối đa 100 phiên bản.',
} as const;

export type GarageSelection = {
  model: string;
  trimId: string;
  colorId: string | null;
  optionIds: string[];
  batteryMode: 'PURCHASE' | 'RENTAL';
  rentalPlanKey: string | null;
  loan?: { months: number; downPercent: number };
};

function failSelection(): never {
  throw new BadRequestException(errors.selection);
}

function isKey(value: unknown): value is string {
  return typeof value === 'string' && KEY_PATTERN.test(value);
}

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') throw new BadRequestException(errors.name);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 60) throw new BadRequestException(errors.name);
  return trimmed;
}

/** Validates the allowlisted draft shape and drops any extra client fields
 * (prices, tokens, quotes). Only ids and the optional loan assumption persist. */
export function selection(body: unknown): GarageSelection {
  if (!body || typeof body !== 'object' || Array.isArray(body)) failSelection();
  const input = body as Record<string, unknown>;
  if (!isKey(input.model) || !isKey(input.trimId)) failSelection();

  let colorId: string | null = null;
  if (input.colorId !== undefined && input.colorId !== null) {
    if (!isKey(input.colorId)) failSelection();
    colorId = input.colorId;
  }

  if (
    !Array.isArray(input.optionIds) ||
    input.optionIds.length > 24 ||
    !input.optionIds.every(isKey) ||
    new Set(input.optionIds).size !== input.optionIds.length
  ) {
    failSelection();
  }

  const rental = input.batteryMode === 'RENTAL';
  if ((!rental && input.batteryMode !== 'PURCHASE') || (rental && !isKey(input.rentalPlanKey))) {
    failSelection();
  }

  const loan = input.loan;
  if (loan !== undefined) {
    if (!loan || typeof loan !== 'object' || Array.isArray(loan)) failSelection();
    const candidate = loan as Record<string, unknown>;
    if (
      !Number.isInteger(candidate.months) ||
      (candidate.months as number) < 1 ||
      (candidate.months as number) > 120 ||
      !Number.isInteger(candidate.downPercent) ||
      (candidate.downPercent as number) < 0 ||
      (candidate.downPercent as number) > 100
    ) {
      failSelection();
    }
  }

  return {
    model: input.model,
    trimId: input.trimId,
    colorId,
    optionIds: input.optionIds as string[],
    batteryMode: rental ? 'RENTAL' : 'PURCHASE',
    rentalPlanKey: rental ? (input.rentalPlanKey as string) : null,
    ...(loan
      ? {
          loan: {
            months: (loan as Record<string, unknown>).months as number,
            downPercent: (loan as Record<string, unknown>).downPercent as number,
          },
        }
      : {}),
  };
}

type TrimRow = {
  id: string;
  modelId: string;
  basePriceVnd: bigint;
  rangeKm: number;
  model: { slug: string; status: string };
  colors: { id: string }[];
  options: { id: string; category: string }[];
};
const SELECTION_FIELDS = ['model', 'trimId', 'colorId', 'optionIds', 'batteryMode', 'rentalPlanKey'] as const;
type PlanRow = { id: string; code: string | null; minRangeKm: number | null; maxRangeKm: number | null };
export type AvailabilityReason =
  | 'INVALID'
  | 'TRIM_UNAVAILABLE'
  | 'MODEL_UNAVAILABLE'
  | 'COLOR_UNAVAILABLE'
  | 'OPTION_UNAVAILABLE'
  | 'RENTAL_PLAN_UNAVAILABLE';

function availabilityReason(
  selections: GarageSelection,
  trims: Map<string, TrimRow>,
  plans: Map<string, PlanRow>,
): AvailabilityReason | null {
  const trim = trims.get(selections.trimId);
  if (!trim || trim.model.slug !== selections.model) return 'TRIM_UNAVAILABLE';
  if (trim.model.status !== 'PUBLISHED') return 'MODEL_UNAVAILABLE';
  if (selections.colorId && !trim.colors.some((color) => color.id === selections.colorId)) return 'COLOR_UNAVAILABLE';
  const selectedOptions = selections.optionIds.map((id) => trim.options.find((option) => option.id === id));
  if (selectedOptions.some((option) => !option)) return 'OPTION_UNAVAILABLE';
  // Mirrors the pricing invariant: one configuration may include at most one
  // distinct INSURANCE option, otherwise the draft looks available but cannot
  // be quoted/checked out.
  const insuranceIds = new Set(
    selectedOptions
      .filter((option) => option?.category === TRIM_OPTION_CATEGORY_INSURANCE)
      .map((option) => option!.id),
  );
  if (insuranceIds.size > 1) return 'OPTION_UNAVAILABLE';
  if (selections.batteryMode === 'RENTAL') {
    const plan = plans.get(selections.rentalPlanKey ?? '');
    if (
      !plan ||
      trim.rangeKm < (plan.minRangeKm ?? 0) ||
      trim.rangeKm > (plan.maxRangeKm ?? Number.POSITIVE_INFINITY)
    ) {
      return 'RENTAL_PLAN_UNAVAILABLE';
    }
  }
  return null;
}

@Controller('me')
@UseGuards(AuthGuard)
export class GarageController {
  constructor(private readonly db: PrismaService) {}

  private async loadAvailability(selections: GarageSelection[]) {
    const trimIds = [...new Set(selections.map((entry) => entry.trimId))];
    const planKeys = [
      ...new Set(
        selections
          .filter((entry) => entry.batteryMode === 'RENTAL' && entry.rentalPlanKey)
          .map((entry) => entry.rentalPlanKey as string),
      ),
    ];
    const [trims, plans] = await Promise.all([
      trimIds.length
        ? this.db.vehicleTrim.findMany({
            where: { id: { in: trimIds } },
            select: {
              id: true,
              modelId: true,
              basePriceVnd: true,
              rangeKm: true,
              model: { select: { slug: true, status: true } },
              colors: { select: { id: true } },
              options: { select: { id: true, category: true } },
            },
          })
        : Promise.resolve([]),
      planKeys.length
        ? this.db.batteryRentalPlan.findMany({
            where: { status: 'ACTIVE', OR: [{ code: { in: planKeys } }, { id: { in: planKeys } }] },
            select: { id: true, code: true, minRangeKm: true, maxRangeKm: true },
          })
        : Promise.resolve([]),
    ]);
    const trimMap = new Map(trims.map((trim) => [trim.id, trim]));
    const planMap = new Map<string, PlanRow>();
    for (const plan of plans) {
      planMap.set(plan.id, plan);
      if (plan.code) planMap.set(plan.code, plan);
    }
    return { trimMap, planMap };
  }

  private async validateOne(selections: GarageSelection) {
    const { trimMap, planMap } = await this.loadAvailability([selections]);
    const reason = availabilityReason(selections, trimMap, planMap);
    return reason === null ? trimMap.get(selections.trimId)! : null;
  }

  @Get('garage/drafts')
  async drafts(@CurrentUser() user: Owner) {
    await requireGrowth(this.db, 'garageDrafts');
    const rows = await this.db.garageDraft.findMany({
      where: { ownerId: user.sub },
      orderBy: { updatedAt: 'desc' },
      take: MAX_DRAFTS,
    });
    const parsed = rows.map((row) => {
      try {
        return { row, selections: selection(row.selections) };
      } catch {
        return { row, selections: null };
      }
    });
    const validSelections = parsed
      .map((entry) => entry.selections)
      .filter((entry): entry is GarageSelection => entry !== null);
    const { trimMap, planMap } = await this.loadAvailability(validSelections);
    return parsed.map(({ row, selections: stored }) => {
      const reason: AvailabilityReason | null = stored ? availabilityReason(stored, trimMap, planMap) : 'INVALID';
      const trim = stored && reason === null ? trimMap.get(stored.trimId) : undefined;
      return {
        id: row.id,
        name: row.name,
        selections: stored ?? row.selections,
        version: row.version,
        updatedAt: row.updatedAt,
        available: reason === null,
        reason,
        basePriceVnd: trim?.basePriceVnd.toString(),
      };
    });
  }

  @Post('garage/drafts')
  async save(@CurrentUser() user: Owner, @Body() body: unknown) {
    await requireGrowth(this.db, 'garageDrafts');
    const input =
      body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (!input) failSelection();
    const selections = selection(input);
    const name = cleanLabel(input.name);
    const trim = await this.validateOne(selections);
    if (!trim) failSelection();
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.sub} FOR UPDATE`;
      if ((await tx.garageDraft.count({ where: { ownerId: user.sub } })) >= MAX_DRAFTS) {
        throw new ConflictException(errors.limit);
      }
      return tx.garageDraft.create({
        data: { ownerId: user.sub, modelId: trim.modelId, trimId: trim.id, name, selections },
        select: { id: true, version: true, updatedAt: true },
      });
    });
  }

  @Patch('garage/drafts/:id')
  async edit(@CurrentUser() user: Owner, @Param('id') id: string, @Body() body: unknown) {
    await requireGrowth(this.db, 'garageDrafts');
    const input =
      body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null;
    if (!input || !Number.isSafeInteger(input.version)) failSelection();
    const version = input.version as number;
    const name = cleanLabel(input.name);
    const changingSelection = SELECTION_FIELDS.some((field) => input[field] !== undefined);
    // Partial selection edits were silently ignored; require the complete
    // selection (anchored by trimId) whenever any selection field is sent.
    if (changingSelection && input.trimId === undefined) failSelection();
    const selections = changingSelection ? selection(input) : undefined;
    const trim = selections ? await this.validateOne(selections) : null;
    if (changingSelection && !trim) failSelection();
    const result = await this.db.garageDraft.updateMany({
      where: { id, ownerId: user.sub, version },
      data: {
        name,
        version: { increment: 1 },
        ...(trim && selections
          ? { selections, modelId: trim.modelId, trimId: trim.id }
          : {}),
      },
    });
    if (!result.count) throw new ConflictException(errors.version);
    return { updated: true, version: version + 1 };
  }

  @Delete('garage/drafts/:id')
  async remove(
    @CurrentUser() user: Owner,
    @Param('id') id: string,
    @Query('version') rawVersion?: string,
  ) {
    await requireGrowth(this.db, 'garageDrafts');
    const version = Number(rawVersion);
    if (!rawVersion || !Number.isSafeInteger(version) || version < 1) failSelection();
    const result = await this.db.garageDraft.deleteMany({ where: { id, ownerId: user.sub, version } });
    if (!result.count) throw new ConflictException(errors.version);
    return result;
  }

  @Get('price-watches')
  async watches(@CurrentUser() user: Owner) {
    await requireGrowth(this.db, 'priceAlerts');
    const rows = await this.db.priceWatch.findMany({
      where: { ownerId: user.sub, enabled: true },
      include: { trim: { include: { model: true } } },
      orderBy: { updatedAt: 'desc' },
      take: MAX_WATCHES,
    });
    return rows.map(({ trimId, trim, baselineVnd, lastObservedVnd }) => ({
      trimId,
      name: trim.model.status === 'PUBLISHED' ? `${trim.model.name} · ${trim.name}` : 'Tạm ngừng bán',
      baselineVnd: baselineVnd.toString(),
      lastObservedVnd: lastObservedVnd.toString(),
    }));
  }

  @Put('price-watches/:trimId')
  async watch(@CurrentUser() user: Owner, @Param('trimId') trimId: string) {
    await requireGrowth(this.db, 'priceAlerts');
    if (!isKey(trimId)) throw new NotFoundException(errors.watchUnavailable);
    const trim = await this.db.vehicleTrim.findFirst({
      where: { id: trimId, model: { status: 'PUBLISHED' } },
      select: { id: true, basePriceVnd: true },
    });
    if (!trim || trim.basePriceVnd <= 0n) throw new NotFoundException(errors.watchUnavailable);

    return this.db.$transaction(async (tx) => {
      // Serialize per-owner watch quota + enable transitions.
      await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.sub} FOR UPDATE`;
      const existing = await tx.priceWatch.findUnique({
        where: { ownerId_trimId: { ownerId: user.sub, trimId } },
        select: { id: true, enabled: true },
      });
      if (existing?.enabled) {
        // PUT is idempotent while already watching: never rebase/suppress a pending alert.
        return { id: existing.id, already: true };
      }
      // Re-enabling a paused/stopped row counts toward the same quota as new
      // watches; checking only on create let a 101st active watch slip in.
      if ((await tx.priceWatch.count({ where: { ownerId: user.sub, enabled: true } })) >= MAX_WATCHES) {
        throw new ConflictException(errors.watchLimit);
      }
      if (existing) {
        await tx.priceWatch.update({
          where: { id: existing.id },
          data: {
            enabled: true,
            baselineVnd: trim.basePriceVnd,
            lastObservedVnd: trim.basePriceVnd,
            version: { increment: 1 },
          },
        });
        return { id: existing.id, already: false };
      }
      const created = await tx.priceWatch.create({
        data: {
          ownerId: user.sub,
          trimId,
          baselineVnd: trim.basePriceVnd,
          lastObservedVnd: trim.basePriceVnd,
        },
        select: { id: true },
      });
      return { id: created.id, already: false };
    });
  }

  @Delete('price-watches/:trimId')
  async stop(@CurrentUser() user: Owner, @Param('trimId') trimId: string) {
    await requireGrowth(this.db, 'priceAlerts');
    return this.db.priceWatch.updateMany({
      where: { ownerId: user.sub, trimId, enabled: true },
      data: { enabled: false, version: { increment: 1 } },
    });
  }
}
