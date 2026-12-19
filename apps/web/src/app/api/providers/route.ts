import { NextResponse, NextRequest } from 'next/server';
import prisma, { debugSql } from '@/lib/prisma';
import {
  createProvidersWithAttestersQuery,
  createProvidersCountQuery,
  createNetworkActiveQuery,
  createNetworkAggregatesQuery,
} from '@/db/queries/providers';
import { createBenchmark } from '@/services/benchmark';
import { logError } from '@/services/error/errorLogger';
import { parseRollupParam } from '@/lib/rollupParam';
import { getActiveRollupAddress } from '@/services/rollupRegistry';
import type { ProviderListItem, ProvidersApiResponse } from '@/types';
import { comparePerformance, PERFORMANCE_SORT } from '@/services/provider/insights/sort';
import type {
  ProviderWithAttestersRow,
  NetworkActiveRow,
  NetworkAggregatesRow,
} from '@/types/queries/providers';
import { parseWindow } from '@/utils/providerInsights';
import {
  insightRollup,
  networkSummary,
  providerFlags,
  providerWindowPerformance,
  recentEpochs,
  windowContext,
} from '@/services/provider/insights/listInsights';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {

  const benchmark = createBenchmark();

  try {
    // Parse query parameters
    const searchParams = request.nextUrl.searchParams;
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '10', 10);
    const search = searchParams.get('search') || undefined;
    const sortBy = searchParams.get('sortBy') || 'timestamp';
    const sortOrder = (searchParams.get('sortOrder') || 'desc') as 'asc' | 'desc';
    const window = parseWindow(searchParams.get('window'));
    const performanceSort = PERFORMANCE_SORT[sortBy];

    const offset = (page - 1) * limit;
    const rollupAddresses = await parseRollupParam(searchParams);
    const activeRollup = await getActiveRollupAddress();
    const isActiveRollup = rollupAddresses.length === 1 && rollupAddresses[0] === activeRollup;
    const rollupOptions = { rollupAddresses, isActiveRollup };

    benchmark.start('fetchProviders');

    const [countResult, providers, aggregateRows] = await Promise.all([
      prisma.$queryRaw<[{ total: string }]>(createProvidersCountQuery(search)),
      prisma.$queryRaw<ProviderWithAttestersRow[]>(
        createProvidersWithAttestersQuery({
          search,
          sortBy: performanceSort ? 'totalAttesters' : sortBy,
          sortOrder,
          // Performance sort: read every provider, sort in code, then page.
          limit: performanceSort ? undefined : limit,
          offset: performanceSort ? undefined : offset,
          ...rollupOptions
        })
      ),
      prisma.$queryRaw<NetworkAggregatesRow[]>(createNetworkAggregatesQuery(rollupOptions)),
    ]);

    const totalCount = parseInt(countResult[0].total, 10);

    benchmark.end('fetchProviders');

    benchmark.start('processData');

    // Process provider data
    let providersWithStats: ProviderListItem[] = providers.map((provider) => ({
      id: provider.id,
      identifier: provider.providerIdentifier,
      name: provider.providerName,
      admin: provider.providerAdmin as `0x${string}`,
      takeRate: provider.providerTakeRate,
      rewardsRecipient: provider.rewardsRecipient as `0x${string}`,
      totalAttesters: Number(provider.total_attesters),
      activeAttesters: Number(provider.active_attesters),
      queuedAttesters: Number(provider.queued_attesters),
      totalStaked: Number(provider.total_staked),
      activeStaked: Number(provider.active_staked),
      metadata: {
        name: provider.metadataName,
        description: provider.metadataDescription,
        website: provider.metadataWebsite,
        logoUrl: provider.metadataLogoUrl,
        email: provider.metadataEmail,
        discord: provider.metadataDiscord,
      },
    }));

    const aggregateRow = aggregateRows[0];
    const aggregates = aggregateRow
      ? {
        totalSequencers: Number(aggregateRow.total_sequencers),
        activeSequencers: Number(aggregateRow.active_sequencers),
        activeStaked: Number(aggregateRow.active_staked),
        totalStaked: Number(aggregateRow.total_staked),
      }
      : undefined;

    benchmark.end('processData');

    // The provider-view fields are optional: if they fail, the list still renders without them.
    benchmark.start('providerInsights');
    let network: ProvidersApiResponse['network'];
    // A performance sort pages the list itself; the fallback below must not page it a second time.
    let paged = false;
    try {
      const ctx = await windowContext(insightRollup(rollupAddresses, activeRollup), window);
      const ids = providersWithStats.map((p) => p.identifier);
      const [networkActive] = await prisma.$queryRaw<NetworkActiveRow[]>(createNetworkActiveQuery(rollupOptions));
      const [performance, networkSummaryResult] = await Promise.all([
        providerWindowPerformance(ctx, ids),
        networkSummary(ctx, Number(networkActive?.active_sequencers ?? 0)),
      ]);
      providersWithStats = providersWithStats.map((p) => ({ ...p, window, performance: performance.get(p.identifier) }));
      if (performanceSort) {
        providersWithStats.sort(comparePerformance(performanceSort, sortOrder === 'asc' ? 1 : -1));
        providersWithStats = providersWithStats.slice(offset, offset + limit);
        paged = true;
      }
      const pageIds = providersWithStats.map((p) => p.identifier);
      const registeredAt = new Map(providers.map((p) => [p.providerIdentifier, p.timestamp == null ? null : Number(p.timestamp)]));
      const [epochs, flags] = await Promise.all([
        recentEpochs(ctx.rollup, pageIds),
        providerFlags(
          ctx,
          providersWithStats.map((p) => ({ identifier: p.identifier, registeredAt: registeredAt.get(p.identifier) ?? null, activeStaked: p.activeStaked })),
          Number(networkActive?.active_staked ?? 0),
        ),
      ]);
      providersWithStats = providersWithStats.map((p) => ({
        ...p,
        recentEpochs: epochs.get(p.identifier),
        flags: flags.get(p.identifier),
      }));
      network = networkSummaryResult;
    } catch (error) {
      logError(error as Error, 'PROVIDER_INSIGHTS_ERROR', { source: 'providers/route.ts:GET' });
      network = undefined;
      providersWithStats = providersWithStats.map(({ window: _w, performance: _p, recentEpochs: _r, flags: _f, ...rest }) => rest);
      // A performance sort read every provider: page the base list instead.
      if (performanceSort && !paged) providersWithStats = providersWithStats.slice(offset, offset + limit);
    }
    benchmark.end('providerInsights');

    const { total, details } = benchmark.getResults();

    const response: ProvidersApiResponse = {
      data: providersWithStats,
      pagination: {
        page,
        limit,
        totalCount,
        totalPages: Math.ceil(totalCount / limit)
      },
      aggregates,
      network,
      benchmark: total,
      benchmarks: details,
      status: 'ok'
    };

    return NextResponse.json(response);
  } catch (error) {
    logError(error as Error, 'PROVIDERS_FETCH_ERROR', {
      source: 'providers/route.ts:GET'
    });
    return NextResponse.json(
      { error: 'Failed to fetch providers' },
      { status: 500 }
    );
  }
}
