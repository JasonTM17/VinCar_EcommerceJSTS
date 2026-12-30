import {requireGrowth} from '../analytics/growth-events';
import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { CHAT_EXCLUDED_MODEL_SLUGS } from '../chat/chat.constants';
import { PrismaService } from '../prisma/prisma.service';
import { RAG_MIN_HYBRID_SCORE } from '../rag/rag.constants';
import { RagIndexService } from '../rag/rag-index.service';
import {
  MAX_NEED_LENGTH,
  NoRecognizedPreferencesError,
  extractPreferencesLocally,
  parseVehiclePreferences,
  type SupportedVehicleFilters,
  type VehiclePreferences,
} from './preferences';
import { LongCatClient } from './longcat.client';

const EXTRACTION_UNAVAILABLE = 'Vehicle recommendations are temporarily unavailable.';
const NO_PREFERENCE_MESSAGE = 'Please include a budget, range, seating, vehicle type, or powertrain preference.';
const RAG_RERANK_TOP_K = 8;
const RAG_RERANK_TIMEOUT_MS = 2_000;

@Injectable()
export class RecommendationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly longCat: LongCatClient,
    private readonly ragIndex: RagIndexService,
  ) {}

  async recommend(need: string,filters?:Record<string,unknown>) {
    if(filters!==undefined){
      if(need!==undefined || !filters || Array.isArray(filters))throw new BadRequestException();
      await requireGrowth(this.prisma,"guidedFinder");
    }
    const normalizedNeed = typeof need === 'string' ? need.trim() : '';
    if (filters===undefined && (!normalizedNeed || normalizedNeed.length > MAX_NEED_LENGTH)) {
      throw new BadRequestException(`Please provide a vehicle need of 1-${MAX_NEED_LENGTH} characters.`);
    }

    const publishedFacets = await this.prisma.vehicleModel.findMany({
      where: {
        status: 'PUBLISHED',
        slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] },
      },
      select: { category: true, powertrain: true },
    });
    if (publishedFacets.length === 0) return { recommendations: [] };

    const supported = {
      categories: [...new Set(publishedFacets.map((vehicle) => vehicle.category))].sort(),
      powertrains: [...new Set(publishedFacets.map((vehicle) => vehicle.powertrain))].sort(),
    };
    let preferences:VehiclePreferences;
    if(filters){
      try{preferences=parseVehiclePreferences(JSON.stringify(filters),supported)}
      catch{throw new BadRequestException("Invalid filters")}
    }else preferences = await this.extractPreferences(normalizedNeed, supported);

    const trimWhere: Prisma.VehicleTrimWhereInput = {
      ...(preferences.maxBudgetVnd === undefined
        ? {}
        : { basePriceVnd: { lte: BigInt(preferences.maxBudgetVnd) } }),
      ...(preferences.minRangeKm === undefined ? {} : { rangeKm: { gte: preferences.minRangeKm } }),
    };
    const modelWhere: Prisma.VehicleModelWhereInput = {
      status: 'PUBLISHED',
      slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] },
      ...(preferences.category === undefined ? {} : { category: preferences.category }),
      ...(preferences.powertrain === undefined ? {} : { powertrain: preferences.powertrain }),
      ...(preferences.minSeats === undefined ? {} : { seats: { gte: preferences.minSeats } }),
      trims: { some: trimWhere },
    };
    const priceFirst = preferences.maxBudgetVnd !== undefined || preferences.minRangeKm === undefined;
    const trimOrderBy: Prisma.VehicleTrimOrderByWithRelationInput[] = priceFirst
      ? [{ basePriceVnd: 'asc' }, { rangeKm: 'desc' }, { name: 'asc' }]
      : [{ rangeKm: 'desc' }, { basePriceVnd: 'asc' }, { name: 'asc' }];

    const vehicles = await this.prisma.vehicleModel.findMany({
      where: modelWhere,
      select: {
        id: true,
        name: true,
        slug: true,
        category: true,
        seats: true,
        powertrain: true,
        brand: { select: { name: true } },
        trims: {
          where: trimWhere,
          orderBy: trimOrderBy,
          select: { id: true, name: true, basePriceVnd: true, rangeKm: true },
        },
      },
      orderBy: { slug: 'asc' },
    });

    const ranked = vehicles
      .filter((vehicle) => !CHAT_EXCLUDED_MODEL_SLUGS.includes(vehicle.slug))
      .flatMap((vehicle) => {
        const trim = vehicle.trims[0];
        return trim ? [{ vehicle, trim }] : [];
      });
    const ragScores = filters?new Map<string,number>():await this.loadRagScores(
      normalizedNeed,
      ranked.map(({ vehicle }) => vehicle.slug),
    );
    ranked.sort((a, b) => {
      const aScore = ragScores.get(a.vehicle.slug);
      const bScore = ragScores.get(b.vehicle.slug);
      if (aScore !== undefined || bScore !== undefined) {
        const difference = (bScore ?? 0) - (aScore ?? 0);
        if (difference !== 0) return difference;
      }
      return compareCandidates(a, b, preferences, priceFirst);
    });

    return {
      recommendations: ranked.slice(0, 3).map(({ vehicle, trim }) => ({
        vehicleId: vehicle.id,
        slug: vehicle.slug,
        name: vehicle.name,
        brandName: vehicle.brand.name,
        category: vehicle.category,
        seats: vehicle.seats,
        powertrain: vehicle.powertrain,
        trimId: trim.id,
        trim: {
          id: trim.id,
          name: trim.name,
          basePriceVnd: trim.basePriceVnd.toString(),
          rangeKm: trim.rangeKm,
        },
        reasonCodes: buildReasonCodes(vehicle, trim, preferences),
      })),
    };
  }

  /** LLM output is untrusted. Any unusable/empty result gets one deterministic
   * local attempt; the legacy 400/503 mapping is preserved when both fail. */
  private async extractPreferences(
    need: string,
    supported: SupportedVehicleFilters,
  ): Promise<VehiclePreferences> {
    let providerError: unknown;
    try {
      const extraction = await this.longCat.extractPreferences(need, supported);
      return parseVehiclePreferences(extraction, supported);
    } catch (error) {
      providerError = error;
    }

    try {
      return extractPreferencesLocally(need, supported);
    } catch (localError) {
      if (
        localError instanceof NoRecognizedPreferencesError &&
        (providerError instanceof NoRecognizedPreferencesError || providerError instanceof ServiceUnavailableException)
      ) {
        throw new BadRequestException(NO_PREFERENCE_MESSAGE);
      }
      throw new ServiceUnavailableException(EXTRACTION_UNAVAILABLE);
    }
  }

  /** Confident vehicle-fact retrieval reranks only candidates that already
   * passed every hard filter. Empty/low-score/failed/aborted retrieval preserves
   * the legacy deterministic order and never changes the response shape. */
  private async loadRagScores(
    need: string,
    slugs: readonly string[],
  ): Promise<ReadonlyMap<string, number>> {
    const scores = new Map<string, number>();
    if (slugs.length === 0) return scores;
    const allowed = new Set(slugs);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const retrieved = await Promise.race([
        this.ragIndex.retrieve(need, RAG_RERANK_TOP_K, controller.signal),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            controller.abort();
            reject(new Error('RAG rerank timeout'));
          }, RAG_RERANK_TIMEOUT_MS);
        }),
      ]);
      for (const entry of retrieved) {
        const { sourceType, sourceKey } = entry.chunk;
        if (sourceType !== 'vehicle' || !allowed.has(sourceKey) || entry.score < RAG_MIN_HYBRID_SCORE) continue;
        scores.set(sourceKey, Math.max(scores.get(sourceKey) ?? 0, entry.score));
      }
    } catch {
      return new Map();
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    return scores;
  }
}

function compareCandidates(
  a: { vehicle: { slug: string }; trim: { name: string; basePriceVnd: bigint; rangeKm: number } },
  b: { vehicle: { slug: string }; trim: { name: string; basePriceVnd: bigint; rangeKm: number } },
  preferences: { maxBudgetVnd?: number; minRangeKm?: number },
  priceFirst: boolean,
): number {
  const primary = priceFirst
    ? compareBigInt(a.trim.basePriceVnd, b.trim.basePriceVnd)
    : b.trim.rangeKm - a.trim.rangeKm;
  if (primary !== 0) return primary;

  const secondary = priceFirst
    ? b.trim.rangeKm - a.trim.rangeKm
    : compareBigInt(a.trim.basePriceVnd, b.trim.basePriceVnd);
  if (secondary !== 0) return secondary;
  const slugOrder = a.vehicle.slug.localeCompare(b.vehicle.slug);
  return slugOrder !== 0 ? slugOrder : a.trim.name.localeCompare(b.trim.name);
}

function compareBigInt(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function buildReasonCodes(
  vehicle: { category: string; seats: number; powertrain: string },
  trim: { basePriceVnd: bigint; rangeKm: number },
  preferences: { maxBudgetVnd?: number; minRangeKm?: number; minSeats?: number; category?: string; powertrain?: string },
): string[] {
  const reasons: string[] = [];
  if (preferences.maxBudgetVnd !== undefined && trim.basePriceVnd <= BigInt(preferences.maxBudgetVnd)) {
    reasons.push('WITHIN_BASE_PRICE_BUDGET');
  }
  if (preferences.minRangeKm !== undefined && trim.rangeKm >= preferences.minRangeKm) {
    reasons.push('MEETS_MINIMUM_RANGE');
  }
  if (preferences.minSeats !== undefined && vehicle.seats >= preferences.minSeats) {
    reasons.push('MEETS_MINIMUM_SEATS');
  }
  if (preferences.category !== undefined && vehicle.category === preferences.category) {
    reasons.push('MATCHES_VEHICLE_TYPE');
  }
  if (preferences.powertrain !== undefined && vehicle.powertrain === preferences.powertrain) {
    reasons.push('MATCHES_POWERTRAIN');
  }
  return reasons;
}
