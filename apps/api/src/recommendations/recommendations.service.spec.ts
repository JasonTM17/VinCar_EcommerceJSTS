import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { CHAT_EXCLUDED_MODEL_SLUGS } from '../chat/chat.constants';
import { PrismaService } from '../prisma/prisma.service';
import { RagIndexService } from '../rag/rag-index.service';
import { LongCatClient } from './longcat.client';
import { RecommendationsService } from './recommendations.service';

describe('RecommendationsService', () => {
  const findMany = jest.fn();
  const retrieve = jest.fn();
  const prisma = { vehicleModel: { findMany } } as unknown as PrismaService;
  const longCat = { extractPreferences: jest.fn() } as unknown as LongCatClient;
  const ragIndex = { retrieve } as unknown as RagIndexService;
  const service = new RecommendationsService(prisma, longCat, ragIndex);
  const facets = [{ category: 'SUV', powertrain: 'Electric' }];

  it("keeps guided constraints together on one trim without a provider",async()=>{
 const db={vehicleModel:{findMany},featureFlag:{findUnique:async()=>({enabled:true})}} as unknown as PrismaService;
 const guided=new RecommendationsService(db,longCat,ragIndex);
 findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([]);
 await expect(guided.recommend(undefined as never,{minRangeKm:400,maxBudgetVnd:500000000})).resolves.toEqual({recommendations:[]});
 expect(findMany.mock.calls[1][0].where.trims.some).toEqual({basePriceVnd:{lte:500000000n},rangeKm:{gte:400}});
 expect(longCat.extractPreferences).not.toHaveBeenCalled();
 await expect(guided.recommend("SUV",{minSeats:4})).rejects.toThrow(BadRequestException);
 findMany.mockResolvedValueOnce(facets);
 await expect(guided.recommend(undefined as never,{minSeats:-1})).rejects.toThrow(BadRequestException);
 });
  beforeEach(() => {
    findMany.mockReset();
    retrieve.mockReset();
    retrieve.mockResolvedValue([]);
    (longCat.extractPreferences as jest.Mock).mockReset();
  });

  it('applies validated hard constraints to published, visible models and trims', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue(
      '{"maxBudgetVnd":1000000000,"minRangeKm":400,"minSeats":5,"category":"SUV","powertrain":"Electric"}',
    );
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('matched', 'match', 800_000_000n, 500),
    ]);

    const response = await service.recommend('xe gia dinh duoi 1 ty, chay dien, tam 400 km');

    expect(findMany).toHaveBeenNthCalledWith(1, {
      where: {
        status: 'PUBLISHED',
        slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] },
      },
      select: { category: true, powertrain: true },
    });
    const candidateQuery = findMany.mock.calls[1][0];
    expect(candidateQuery.where).toEqual({
      status: 'PUBLISHED',
      slug: { notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] },
      category: 'SUV',
      powertrain: 'Electric',
      seats: { gte: 5 },
      trims: { some: { basePriceVnd: { lte: 1_000_000_000n }, rangeKm: { gte: 400 } } },
    });
    expect(candidateQuery.select.trims.where).toEqual({
      basePriceVnd: { lte: 1_000_000_000n },
      rangeKm: { gte: 400 },
    });
    expect(response.recommendations).toEqual([{
      vehicleId: 'matched',
      slug: 'match',
      name: 'Vehicle match',
      brandName: 'AutoNova',
      category: 'SUV',
      seats: 5,
      powertrain: 'Electric',
      trimId: 'matched-trim',
      trim: { id: 'matched-trim', name: 'Standard', basePriceVnd: '800000000', rangeKm: 500 },
      reasonCodes: [
        'WITHIN_BASE_PRICE_BUDGET',
        'MEETS_MINIMUM_RANGE',
        'MEETS_MINIMUM_SEATS',
        'MATCHES_VEHICLE_TYPE',
        'MATCHES_POWERTRAIN',
      ],
    }]);
  });

  it('chooses one trim per model and ranks within budget deterministically when RAG is empty', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"maxBudgetVnd":1000000000}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('zeta', 'zeta', 800_000_000n, 500),
      vehicle('alpha', 'alpha', 800_000_000n, 600, [
        { id: 'alpha-standard', name: 'Standard', basePriceVnd: 800_000_000n, rangeKm: 500 },
        { id: 'alpha-premium', name: 'Premium', basePriceVnd: 900_000_000n, rangeKm: 700 },
      ]),
      vehicle('beta', 'beta', 700_000_000n, 450),
      vehicle('gamma', 'gamma', 900_000_000n, 800),
    ]);

    const response = await service.recommend('xe duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['beta', 'alpha', 'zeta']);
    expect(response.recommendations).toHaveLength(3);
    expect(new Set(response.recommendations.map((item) => item.vehicleId)).size).toBe(3);
    expect(response.recommendations[1].trim).toEqual({
      id: 'alpha-standard', name: 'Standard', basePriceVnd: '800000000', rangeKm: 500,
    });
    expect(Object.keys(response)).toEqual(['recommendations']);
  });

  it('ranks by greater range without budget, then by price and stable slug', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"minRangeKm":400}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('zeta', 'zeta', 600_000_000n, 500),
      vehicle('alpha', 'alpha', 800_000_000n, 500),
      vehicle('range', 'range', 900_000_000n, 700),
    ]);

    const response = await service.recommend('xe tam xa');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['range', 'zeta', 'alpha']);
  });

  it('selects the lowest-price trim when only model-level filters are requested', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"minSeats":5}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('family', 'family', 900_000_000n, 700, [
        { id: 'family-entry', name: 'Entry', basePriceVnd: 700_000_000n, rangeKm: 400 },
        { id: 'family-premium', name: 'Premium', basePriceVnd: 900_000_000n, rangeKm: 700 },
      ]),
    ]);

    const response = await service.recommend('xe 5 cho');

    expect(findMany.mock.calls[1][0].select.trims.orderBy).toEqual([
      { basePriceVnd: 'asc' }, { rangeKm: 'desc' }, { name: 'asc' },
    ]);
    expect(response.recommendations[0].trim.id).toBe('family-entry');
  });

  it('returns no fabricated results for an empty published catalog', async () => {
    findMany.mockResolvedValueOnce([]);

    await expect(service.recommend('xe gia dinh')).resolves.toEqual({ recommendations: [] });
    expect(longCat.extractPreferences).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('uses local extraction when provider output is malformed', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('not json');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('local', 'local', 800_000_000n, 500),
    ]);

    const response = await service.recommend('xe duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['local']);
  });

  it('uses local extraction when the provider returns an empty object', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('family', 'family', 800_000_000n, 500, undefined, 7),
    ]);

    const response = await service.recommend('xe 7 cho');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['family']);
    expect(response.recommendations[0].reasonCodes).toContain('MEETS_MINIMUM_SEATS');
  });

  it('uses local extraction when the provider is unavailable', async () => {
    (longCat.extractPreferences as jest.Mock).mockRejectedValue(new ServiceUnavailableException());
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('local', 'local', 800_000_000n, 500),
    ]);

    const response = await service.recommend('xe duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['local']);
  });

  it('keeps the legacy 400 when the provider is down and local extraction finds no constraint', async () => {
    (longCat.extractPreferences as jest.Mock).mockRejectedValue(new ServiceUnavailableException());
    findMany.mockResolvedValueOnce(facets);

    await expect(service.recommend('xyzzy')).rejects.toThrow(BadRequestException);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('asks for a clearer need when neither path recognizes a constraint', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{}');
    findMany.mockResolvedValueOnce(facets);

    await expect(service.recommend('xyzzy')).rejects.toThrow(BadRequestException);
    expect(findMany).toHaveBeenCalledTimes(1);
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('maps provider failure with no local constraints to a generic 503', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('not json');
    findMany.mockResolvedValueOnce(facets);

    await expect(service.recommend('xyzzy')).rejects.toThrow(ServiceUnavailableException);
    expect(findMany).toHaveBeenCalledTimes(1);
  });

  it('never returns hidden models even if a data source returns them', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"minSeats":5}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('hidden', 'lv-sedan-s8', 700_000_000n, 500),
      vehicle('visible', 'visible', 800_000_000n, 500),
    ]);

    const response = await service.recommend('xe 5 cho');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['visible']);
    expect(findMany.mock.calls[1][0].where.slug).toEqual({ notIn: [...CHAT_EXCLUDED_MODEL_SLUGS] });
  });

  it('reranks hard-filter survivors by confident vehicle RAG scores', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"maxBudgetVnd":1000000000}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('zeta', 'zeta', 900_000_000n, 500),
      vehicle('alpha', 'alpha', 800_000_000n, 500),
      vehicle('beta', 'beta', 700_000_000n, 450),
    ]);
    retrieve.mockResolvedValue([
      ragChunk('alpha', 0.82),
      ragChunk('zeta', 0.91),
      ragChunk('beta', 0.2),
    ]);

    const response = await service.recommend('xe gia dinh sang trong duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['zeta', 'alpha', 'beta']);
    expect(retrieve).toHaveBeenCalledWith('xe gia dinh sang trong duoi 1 ty', 8, expect.any(AbortSignal));
    expect(Object.keys(response)).toEqual(['recommendations']);
  });

  it('ignores low-score and non-vehicle RAG matches', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"maxBudgetVnd":1000000000}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('zeta', 'zeta', 900_000_000n, 500),
      vehicle('alpha', 'alpha', 800_000_000n, 500),
      vehicle('beta', 'beta', 700_000_000n, 450),
    ]);
    retrieve.mockResolvedValue([
      ragChunk('alpha', 0.05),
      ragChunk('zeta', 0.99, 'cms'),
    ]);

    const response = await service.recommend('xe duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['beta', 'alpha', 'zeta']);
  });

  it('preserves deterministic ordering when RAG retrieval fails', async () => {
    (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"maxBudgetVnd":1000000000}');
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('zeta', 'zeta', 900_000_000n, 500),
      vehicle('alpha', 'alpha', 800_000_000n, 500),
      vehicle('beta', 'beta', 700_000_000n, 450),
    ]);
    retrieve.mockRejectedValue(new Error('index unavailable'));

    const response = await service.recommend('xe duoi 1 ty');

    expect(response.recommendations.map((item) => item.slug)).toEqual(['beta', 'alpha', 'zeta']);
  });

  it('preserves deterministic ordering when RAG retrieval times out', async () => {
    jest.useFakeTimers();
    try {
      (longCat.extractPreferences as jest.Mock).mockResolvedValue('{"maxBudgetVnd":1000000000}');
      findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
        vehicle('zeta', 'zeta', 900_000_000n, 500),
        vehicle('alpha', 'alpha', 800_000_000n, 500),
        vehicle('beta', 'beta', 700_000_000n, 450),
      ]);
      let signal: AbortSignal | undefined;
      retrieve.mockImplementation((_need: string, _topK: number, received: AbortSignal) => {
        signal = received;
        return new Promise(() => {});
      });

      const pending = service.recommend('xe duoi 1 ty');
      await jest.advanceTimersByTimeAsync(2_000);
      const response = await pending;

      expect(response.recommendations.map((item) => item.slug)).toEqual(['beta', 'alpha', 'zeta']);
      expect(signal).toBeDefined();
      expect(signal?.aborted).toBe(true);
    } finally {
      jest.useRealTimers();
    }
  });

  it('rejects overlong text before making database, provider or RAG calls', async () => {
    await expect(service.recommend('x'.repeat(601))).rejects.toThrow(BadRequestException);
    expect(findMany).not.toHaveBeenCalled();
    expect(longCat.extractPreferences).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('guided filters keep all constraints on one trim, skip provider/RAG and return trimId', async () => {
    const db = { vehicleModel: { findMany }, featureFlag: { findUnique: async () => ({ enabled: true }) } } as unknown as PrismaService;
    const guided = new RecommendationsService(db, longCat, ragIndex);
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([
      vehicle('family', 'family', 900_000_000n, 500, [
        { id: 'family-ok', name: 'Long range', basePriceVnd: 700_000_000n, rangeKm: 500 },
      ], 7),
    ]);

    const response = await guided.recommend(undefined as never, {
      maxBudgetVnd: 800_000_000,
      minRangeKm: 450,
      minSeats: 7,
      category: 'SUV',
    });

    expect(findMany.mock.calls[1][0].where).toMatchObject({
      status: 'PUBLISHED',
      category: 'SUV',
      seats: { gte: 7 },
      trims: { some: { basePriceVnd: { lte: 800_000_000n }, rangeKm: { gte: 450 } } },
    });
    expect(findMany.mock.calls[1][0].select.trims.where).toEqual({
      basePriceVnd: { lte: 800_000_000n },
      rangeKm: { gte: 450 },
    });
    expect(response.recommendations[0]).toMatchObject({
      trimId: 'family-ok',
      trim: { id: 'family-ok' },
      reasonCodes: ['WITHIN_BASE_PRICE_BUDGET', 'MEETS_MINIMUM_RANGE', 'MEETS_MINIMUM_SEATS', 'MATCHES_VEHICLE_TYPE'],
    });
    expect(longCat.extractPreferences).not.toHaveBeenCalled();
    expect(retrieve).not.toHaveBeenCalled();
  });

  it('guided filters reject unsupported values, empty objects, a second branch and missing filters', async () => {
    const db = { vehicleModel: { findMany }, featureFlag: { findUnique: async () => ({ enabled: true }) } } as unknown as PrismaService;
    const guided = new RecommendationsService(db, longCat, ragIndex);
    await expect(guided.recommend('SUV', { minSeats: 4 })).rejects.toThrow(BadRequestException);
    findMany.mockResolvedValueOnce(facets);
    await expect(guided.recommend(undefined as never, { category: 'Bus' })).rejects.toThrow(BadRequestException);
    findMany.mockResolvedValueOnce(facets);
    await expect(guided.recommend(undefined as never, {})).rejects.toThrow(BadRequestException);
    findMany.mockResolvedValueOnce(facets).mockResolvedValueOnce([]);
    await expect(guided.recommend(undefined as never, { maxBudgetVnd: 100_000_000_000 })).resolves.toEqual({
      recommendations: [],
    });
  });

  it('guided filters fail closed when guidedFinder is disabled', async () => {
    const db = {
      vehicleModel: { findMany },
      featureFlag: { findUnique: async () => ({ enabled: false }) },
    } as unknown as PrismaService;
    const guided = new RecommendationsService(db, longCat, ragIndex);
    await expect(guided.recommend(undefined as never, { minSeats: 5 })).rejects.toThrow(NotFoundException);
    expect(findMany).not.toHaveBeenCalled();
  });
});

function vehicle(
  id: string,
  slug: string,
  price: bigint,
  rangeKm: number,
  trims = [{ id: `${id}-trim`, name: 'Standard', basePriceVnd: price, rangeKm }],
  seats = 5,
) {
  return {
    id,
    slug,
    name: `Vehicle ${slug}`,
    category: 'SUV',
    seats,
    powertrain: 'Electric',
    brand: { name: 'AutoNova' },
    trims,
  };
}

function ragChunk(sourceKey: string, score: number, sourceType = 'vehicle') {
  return { score, chunk: { sourceType, sourceKey } };
}
